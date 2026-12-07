// @ts-ignore Deno resolves npm: types; Vite does not execute this server-only module.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

export type UserDeletionScope = 'all' | 'outlet';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Authorize and clean up in one database round trip. Auth is hard-deleted only
 * for the all-outlet scope; outlet scope preserves the account and other stores.
 */
export async function deleteManagedUser(
  client: SupabaseClient,
  targetId: unknown,
  actorId: string,
  storeId?: unknown,
  scope: unknown = 'all',
  hardDeleteAuthUser?: (targetId: string) => Promise<void>,
): Promise<UserDeletionScope> {
  if (
    typeof targetId !== 'string' || !uuid.test(targetId)
    || (scope !== 'all' && scope !== 'outlet')
    || (scope === 'outlet' && (typeof storeId !== 'string' || !uuid.test(storeId)))
  ) {
    throw new Error('Data belum lengkap. Pilih pengguna, outlet, dan cakupan penghapusan yang valid.');
  }

  const prepared = await client.rpc('delete_managed_user', {
    p_target_id: targetId,
    p_actor_id: actorId,
    p_store_id: scope === 'outlet' ? storeId : null,
    p_scope: scope,
  });
  if (prepared.error) throw prepared.error;
  if (prepared.data !== scope) throw new Error('Cakupan penghapusan tidak sesuai. Silakan coba lagi.');

  if (scope === 'outlet') return 'outlet';

  // Hard-delete Auth, which cascades profiles, identities, sessions, roles,
  // outlet memberships, permissions and the user's temporary passwords.
  if (hardDeleteAuthUser) {
    await hardDeleteAuthUser(targetId);
  } else {
    const authDeletion = await client.auth.admin.deleteUser(targetId, false);
    if (authDeletion.error) throw authDeletion.error;
  }

  // The Auth Admin API only resolves after a hard delete. Its cascaded profile
  // readback confirms backend removal without a second, slower Auth round trip.
  const profile = await client.from('profiles').select('id').eq('id', targetId).maybeSingle();
  if (profile.error) throw profile.error;
  if (profile.data) throw new Error('Profile deletion verification failed');

  return 'all';
}
