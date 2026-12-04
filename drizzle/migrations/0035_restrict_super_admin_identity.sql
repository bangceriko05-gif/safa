CREATE OR REPLACE FUNCTION public.is_super_admin(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT _user_id = '9ef9400f-e784-4a25-aa6a-0d351054485e'::uuid
    AND EXISTS (SELECT 1 FROM public.user_store_access WHERE user_id = _user_id AND role = 'super_admin');
$function$;
COMMENT ON FUNCTION public.is_super_admin(uuid) IS 'Super Admin requires the designated principal and a protected store-access role; other administrative roles cannot bypass subscription access.';