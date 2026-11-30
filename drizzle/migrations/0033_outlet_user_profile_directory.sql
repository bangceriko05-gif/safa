CREATE OR REPLACE FUNCTION public.get_outlet_user_profiles(p_store_id uuid)
RETURNS TABLE(id uuid, name text, email text, role_labels text[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_super boolean;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Profile access denied' USING ERRCODE = '42501'; END IF;
  v_super := public.is_super_admin(v_user);
  IF NOT v_super AND NOT public.has_any_role(v_user, ARRAY['admin','leader']::public.app_role[]) THEN
    RAISE EXCEPTION 'Profile access denied' USING ERRCODE = '42501';
  END IF;
  IF NOT v_super AND NOT public.has_store_access(v_user, p_store_id) THEN
    RAISE EXCEPTION 'Outlet access denied' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT p.id, p.name::text, p.email::text,
      CASE WHEN public.is_super_admin(p.id) THEN ARRAY['super_admin']::text[]
      ELSE COALESCE((SELECT array_agg(r.role::text ORDER BY r.role::text) FROM public.user_roles r WHERE r.user_id = p.id), ARRAY[]::text[]) END
    FROM public.profiles p
    WHERE EXISTS (SELECT 1 FROM public.user_store_access a WHERE a.user_id = p.id AND a.store_id = p_store_id)
    ORDER BY p.name NULLS LAST, p.id;
END;
$$;
REVOKE ALL ON FUNCTION public.get_outlet_user_profiles(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_outlet_user_profiles(uuid) TO authenticated, service_role;