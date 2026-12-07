CREATE OR REPLACE FUNCTION public.delete_managed_user(
  p_target_id uuid,
  p_actor_id uuid,
  p_store_id uuid DEFAULT NULL,
  p_scope text DEFAULT 'all'
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_is_super boolean;
  v_actor_can_admin boolean;
  v_actor_is_leader boolean;
  v_target_only_users boolean;
BEGIN
  IF p_target_id IS NULL OR p_actor_id IS NULL OR p_scope NOT IN ('all', 'outlet') THEN
    RAISE EXCEPTION 'Data penghapusan belum lengkap. Pilih pengguna dan cakupan outlet yang valid.';
  END IF;

  IF p_target_id = p_actor_id OR public.is_super_admin(p_target_id) THEN
    RAISE EXCEPTION 'Akun sendiri atau Super Admin tidak dapat dihapus.';
  END IF;

  v_actor_is_super := public.is_super_admin(p_actor_id);

  IF NOT v_actor_is_super THEN
    SELECT EXISTS (
      SELECT 1 FROM public.user_roles
      WHERE user_id = p_actor_id AND role IN ('admin', 'owner', 'akuntan')
    ) INTO v_actor_can_admin;

    SELECT EXISTS (
      SELECT 1 FROM public.user_roles
      WHERE user_id = p_actor_id AND role = 'leader'
    ) INTO v_actor_is_leader;

    SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p_target_id)
      AND NOT EXISTS (
        SELECT 1 FROM public.user_roles WHERE user_id = p_target_id AND role <> 'user'
      ) INTO v_target_only_users;

    IF NOT v_actor_can_admin AND NOT (v_actor_is_leader AND v_target_only_users) THEN
      RAISE EXCEPTION 'Anda tidak memiliki izin menghapus pengguna ini. Leader hanya dapat menghapus role User.';
    END IF;

    IF p_scope = 'outlet' THEN
      IF p_store_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.user_store_access
        WHERE user_id = p_actor_id AND store_id = p_store_id
      ) THEN
        RAISE EXCEPTION 'Anda tidak memiliki izin mengelola pengguna pada outlet ini.';
      END IF;
    ELSIF NOT EXISTS (SELECT 1 FROM public.user_store_access WHERE user_id = p_target_id)
      OR EXISTS (
        SELECT 1 FROM public.user_store_access target_access
        WHERE target_access.user_id = p_target_id
          AND NOT EXISTS (
            SELECT 1 FROM public.user_store_access actor_access
            WHERE actor_access.user_id = p_actor_id
              AND actor_access.store_id = target_access.store_id
          )
      ) THEN
      RAISE EXCEPTION 'Akun dengan akses outlet di luar pengelolaan Anda hanya dapat dihapus permanen oleh Super Admin.';
    END IF;
  END IF;

  IF p_scope = 'outlet' THEN
    IF p_store_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.user_store_access
      WHERE user_id = p_target_id AND store_id = p_store_id
    ) THEN
      RAISE EXCEPTION 'Pengguna tidak memiliki akses pada outlet yang dipilih.';
    END IF;

    DELETE FROM public.user_store_access
    WHERE user_id = p_target_id AND store_id = p_store_id;

    RETURN 'outlet';
  END IF;

  UPDATE public.bookings
  SET created_by = p_actor_id,
      note = concat_ws(E'\n', note, '[Akun pembuat dihapus: ' || p_target_id::text || ']')
  WHERE created_by = p_target_id;

  UPDATE public.bookings
  SET checked_in_by = CASE WHEN checked_in_by = p_target_id THEN NULL ELSE checked_in_by END,
      checked_out_by = CASE WHEN checked_out_by = p_target_id THEN NULL ELSE checked_out_by END,
      confirmed_by = CASE WHEN confirmed_by = p_target_id THEN NULL ELSE confirmed_by END
  WHERE p_target_id IN (checked_in_by, checked_out_by, confirmed_by);

  UPDATE public.user_permissions
  SET granted_by = p_actor_id
  WHERE granted_by = p_target_id;

  DELETE FROM public.user_temp_passwords WHERE created_by = p_target_id;
  UPDATE public.booking_requests SET processed_by = NULL WHERE processed_by = p_target_id;

  UPDATE public.room_daily_status
  SET updated_by = CASE WHEN updated_by = p_target_id THEN NULL ELSE updated_by END,
      cleaning_started_by = CASE WHEN cleaning_started_by = p_target_id THEN NULL ELSE cleaning_started_by END
  WHERE p_target_id IN (updated_by, cleaning_started_by);

  UPDATE public.room_deposits SET returned_by = NULL WHERE returned_by = p_target_id;
  DELETE FROM public.notification_preferences WHERE user_id = p_target_id;
  DELETE FROM public.activity_logs WHERE user_id = p_target_id;
  DELETE FROM public.accounting_activity_logs WHERE user_id = p_target_id;

  RETURN 'all';
END;
$$;

REVOKE ALL ON FUNCTION public.delete_managed_user(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_managed_user(uuid, uuid, uuid, text) TO service_role;