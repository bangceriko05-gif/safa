import { describe, expect, test } from 'bun:test';
import { canDeleteUserFromOutlet, canPermanentlyDeleteUser } from '../../supabase/functions/_shared/userDeletionPolicy';
import { deleteManagedUser } from '../../supabase/functions/_shared/userDeletion';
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

describe('Single-outlet deletion authorization', () => {
  test('Admin can remove a multi-outlet user from only the managed outlet', () => {
    expect(canDeleteUserFromOutlet({ ...base, targetStoreIds: ['safa', 'oak'], storeId: 'safa' })).toBe(true);
  });
  test('Admin cannot remove access from an unmanaged outlet', () => {
    expect(canDeleteUserFromOutlet({ ...base, targetStoreIds: ['safa', 'oak'], storeId: 'oak' })).toBe(false);
  });
  test('Leader can remove only a User from the managed outlet', () => {
    expect(canDeleteUserFromOutlet({ ...base, actorRoles: ['leader'], storeId: 'safa' })).toBe(true);
    expect(canDeleteUserFromOutlet({ ...base, actorRoles: ['leader'], targetRoles: ['admin'], storeId: 'safa' })).toBe(false);
  });
  test('Single-outlet deletion never allows self or Super Admin deletion', () => {
    expect(canDeleteUserFromOutlet({ ...base, targetId: 'admin', storeId: 'safa', isSuperAdmin: true })).toBe(false);
    expect(canDeleteUserFromOutlet({ ...base, targetIsSuperAdmin: true, storeId: 'safa', isSuperAdmin: true })).toBe(false);
  });
});

function fakeClient(options: { scope?: string | undefined; authError?: unknown; profileRemains?: boolean | undefined; rpcError?: unknown } = {}) {
  const rpcCalls: unknown[][] = [];
  const authCalls: unknown[][] = [];
  const client = {
    rpc: async (...args: unknown[]) => {
      rpcCalls.push(args);
      return { data: options.scope ?? 'all', error: options.rpcError ?? null };
    },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: options.profileRemains ? { id: 'user' } : null, error: null }) }) }),
    }),
    auth: { admin: {
      deleteUser: async (...args: unknown[]) => { authCalls.push(args); return { error: options.authError ?? null }; },
      getUserById: async () => ({ data: { user: null }, error: { status: 404 } }),
    } },
  } as unknown as SupabaseClient;
  return { client, rpcCalls, authCalls };
}

describe('Fast scoped deletion', () => {
  const targetId = '11111111-1111-4111-8111-111111111111';
  const storeId = '22222222-2222-4222-8222-222222222222';
  test('All-outlet scope uses one cleanup request then hard-deletes Auth', async () => {
    const fake = fakeClient();
    await expect(deleteManagedUser(fake.client, targetId, 'admin')).resolves.toBe('all');
    expect(fake.rpcCalls).toEqual([['delete_managed_user', { p_target_id: targetId, p_actor_id: 'admin', p_store_id: null, p_scope: 'all' }]]);
    expect(fake.authCalls).toEqual([[targetId, false]]);
  });
  test('Server can use the direct hard-delete endpoint without the library preflight', async () => {
    const fake = fakeClient();
    const directDeletes: string[] = [];
    await deleteManagedUser(fake.client, targetId, 'admin', undefined, 'all', async id => { directDeletes.push(id); });
    expect(directDeletes).toEqual([targetId]);
    expect(fake.authCalls).toEqual([]);
  });
  test('Outlet scope preserves Auth and passes only the selected outlet', async () => {
    const fake = fakeClient({ scope: 'outlet' });
    await expect(deleteManagedUser(fake.client, targetId, 'admin', storeId, 'outlet')).resolves.toBe('outlet');
    expect(fake.rpcCalls[0]?.[1]).toMatchObject({ p_store_id: storeId, p_scope: 'outlet' });
    expect(fake.authCalls).toEqual([]);
  });
  test('Outlet scope requires a valid outlet and deletion scope', async () => {
    const fake = fakeClient({ scope: 'outlet' });
    await expect(deleteManagedUser(fake.client, targetId, 'admin', undefined, 'outlet')).rejects.toThrow('Data belum lengkap');
    await expect(deleteManagedUser(fake.client, targetId, 'admin', storeId, 'invalid')).rejects.toThrow('Data belum lengkap');
    expect(fake.rpcCalls).toEqual([]);
  });
  test('Auth deletion failure never returns success', async () => {
    const fake = fakeClient({ authError: new Error('Auth deletion failed') });
    await expect(deleteManagedUser(fake.client, targetId, 'admin')).rejects.toThrow('Auth deletion failed');
  });
  test('Remaining profile prevents a successful result', async () => {
    const fake = fakeClient({ profileRemains: true });
    await expect(deleteManagedUser(fake.client, targetId, 'admin')).rejects.toThrow('Profile deletion verification failed');
  });
});
