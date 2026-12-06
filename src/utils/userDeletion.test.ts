import { describe, expect, test } from 'bun:test';
import { canPermanentlyDeleteUser } from '../../supabase/functions/_shared/userDeletionPolicy';
import { permanentlyDeleteUser } from '../../supabase/functions/_shared/userDeletion';
import type { SupabaseClient } from '@supabase/supabase-js';

const base = { actorId: 'admin', targetId: 'user', actorRoles: ['admin'], targetRoles: ['user'], isSuperAdmin: false, targetIsSuperAdmin: false, actorStoreIds: ['safa'], targetStoreIds: ['safa'] };
describe('Permanent user deletion authorization', () => {
  test('Admin deletes a user in their own outlet', () => expect(canPermanentlyDeleteUser(base)).toBe(true));
  test('User cannot delete other users', () => expect(canPermanentlyDeleteUser({ ...base, actorRoles: ['user'] })).toBe(false));
  test('Leader deletes only User', () => {
    expect(canPermanentlyDeleteUser({ ...base, actorRoles: ['leader'] })).toBe(true);
    for (const role of ['admin', 'leader', 'owner', 'akuntan']) expect(canPermanentlyDeleteUser({ ...base, actorRoles: ['leader'], targetRoles: [role] })).toBe(false);
  });
  test('Self deletion is forbidden including Super Admin', () => expect(canPermanentlyDeleteUser({ ...base, targetId: 'admin', isSuperAdmin: true })).toBe(false));
  test('Super Admin account cannot be deleted', () => expect(canPermanentlyDeleteUser({ ...base, targetIsSuperAdmin: true, isSuperAdmin: true })).toBe(false));
  test('Admin cannot permanently delete cross-outlet accounts', () => expect(canPermanentlyDeleteUser({ ...base, targetStoreIds: ['safa', 'oak'] })).toBe(false));
  test('Only Super Admin can delete orphan accounts', () => {
    expect(canPermanentlyDeleteUser({ ...base, targetStoreIds: [] })).toBe(false);
    expect(canPermanentlyDeleteUser({ ...base, targetStoreIds: [], isSuperAdmin: true })).toBe(true);
  });
});
function fakeClient(authError: unknown = null, profileRemains = false) {
  const deletedTables: string[] = [];
  const authCalls: unknown[][] = [];
  const chain = (table: string) => {
    const result = { data: table === 'profiles' && profileRemains ? { id: 'user' } : null, error: null };
    return {
      select: () => ({ eq: () => ({ ...result, then: (resolve: (value: unknown) => void) => resolve({ data: [], error: null }), maybeSingle: async () => result }) }),
      update: () => ({ eq: async () => result }),
      delete: () => { deletedTables.push(table); return { eq: async () => result }; },
    };
  };
  const client = { from: chain, auth: { admin: {
    deleteUser: async (...args: unknown[]) => { authCalls.push(args); return { error: authError }; },
    getUserById: async () => ({ data: { user: null }, error: { status: 404 } }),
  } } } as unknown as SupabaseClient;
  return { client, deletedTables, authCalls };
}
describe('Hard deletion readback', () => {
  test('Deletes Auth permanently and preserves outlet transaction tables', async () => {
    const fake = fakeClient();
    await permanentlyDeleteUser(fake.client, 'user', 'admin');
    expect(fake.authCalls).toEqual([['user', false]]);
    expect(fake.deletedTables).toContain('notification_preferences');
    for (const table of ['bookings', 'booking_orders', 'room_deposits', 'expenses', 'incomes']) expect(fake.deletedTables).not.toContain(table);
  });
  test('Auth deletion failure never returns success', async () => {
    const fake = fakeClient(new Error('Auth deletion failed'));
    await expect(permanentlyDeleteUser(fake.client, 'user', 'admin')).rejects.toThrow('Auth deletion failed');
  });
  test('Remaining profile prevents a successful result', async () => {
    const fake = fakeClient(null, true);
    await expect(permanentlyDeleteUser(fake.client, 'user', 'admin')).rejects.toThrow('Profile deletion verification failed');
  });
});
