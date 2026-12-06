// @ts-ignore Deno resolves npm: types; Vite does not execute this server-only module.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

import { canPermanentlyDeleteUser } from './userDeletionPolicy.ts';

export async function authorizeUserDeletion(client: SupabaseClient, targetId: unknown, actorId: string, storeId?: unknown) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (typeof targetId !== 'string' || !uuid.test(targetId) || (storeId !== undefined && (typeof storeId !== 'string' || !uuid.test(storeId)))) {
    throw new Error('Data belum lengkap. Pilih pengguna dan outlet yang valid.');
  }
  const [actorRoles, targetRoles, actorStores, targetStores, actorSuper, targetSuper] = await Promise.all([
    client.from('user_roles').select('role').eq('user_id', actorId),
    client.from('user_roles').select('role').eq('user_id', targetId),
    client.from('user_store_access').select('store_id').eq('user_id', actorId),
    client.from('user_store_access').select('store_id').eq('user_id', targetId),
    client.rpc('is_super_admin', { _user_id: actorId }),
    client.rpc('is_super_admin', { _user_id: targetId }),
  ]);
  for (const result of [actorRoles, targetRoles, actorStores, targetStores, actorSuper, targetSuper]) {
    if (result.error) throw result.error;
  }
  const targetStoreIds = (targetStores.data ?? []).map(row => row.store_id);
  if (storeId !== undefined && !targetStoreIds.includes(storeId)) throw new Error('permission denied');
  if (!canPermanentlyDeleteUser({
    actorId, targetId, actorRoles: (actorRoles.data ?? []).map(row => row.role),
    targetRoles: (targetRoles.data ?? []).map(row => row.role),
    actorStoreIds: (actorStores.data ?? []).map(row => row.store_id), targetStoreIds,
    isSuperAdmin: actorSuper.data === true, targetIsSuperAdmin: targetSuper.data === true,
  })) throw new Error('Anda tidak memiliki izin. Akun sendiri atau Super Admin tidak dapat dihapus; pengguna harus berada dalam outlet yang Anda kelola. Leader hanya dapat menghapus role User.');
}

/** Preserve outlet transactions; never report success if hard Auth deletion fails. */
export async function permanentlyDeleteUser(client: SupabaseClient, targetId: string, actorId: string) {
  const check = (result: { error: unknown }) => { if (result.error) throw result.error; };
  // created_by is required despite its SET NULL foreign key. Retain the booking
  // and its original creator UUID in the note instead of destroying revenue.
  const bookings = await client.from('bookings').select('id,note').eq('created_by', targetId);
  check(bookings);
  for (const booking of bookings.data ?? []) {
    check(await client.from('bookings').update({
      created_by: actorId,
      note: [booking.note, `[Akun pembuat dihapus: ${targetId}]`].filter(Boolean).join('\n'),
    }).eq('id', booking.id).eq('created_by', targetId));
  }
  for (const column of ['checked_in_by', 'checked_out_by', 'confirmed_by']) {
    check(await client.from('bookings').update({ [column]: null }).eq(column, targetId));
  }
  check(await client.from('user_permissions').update({ granted_by: actorId }).eq('granted_by', targetId));
  check(await client.from('user_temp_passwords').delete().eq('created_by', targetId));
  for (const [table, column] of [
    ['booking_requests', 'processed_by'], ['room_daily_status', 'updated_by'],
    ['room_daily_status', 'cleaning_started_by'], ['room_deposits', 'returned_by'],
  ]) check(await client.from(table).update({ [column]: null }).eq(column, targetId));

  // Hard-delete Auth, which cascades profiles, identities, sessions, roles,
  // outlet memberships, permissions and the user's temporary passwords.
  check(await client.auth.admin.deleteUser(targetId, false));
  for (const table of ['notification_preferences', 'activity_logs', 'accounting_activity_logs']) {
    check(await client.from(table).delete().eq('user_id', targetId));
  }
  // Explicit readback: no success response while an Auth account/profile remains.
  const auth = await client.auth.admin.getUserById(targetId);
  if (auth.data?.user || (auth.error && auth.error.status !== 404 && auth.error.code !== 'user_not_found')) {
    throw new Error('Auth deletion verification failed');
  }
  const profile = await client.from('profiles').select('id').eq('id', targetId).maybeSingle();
  check(profile);
  if (profile.data) throw new Error('Profile deletion verification failed');
}
