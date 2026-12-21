CREATE OR REPLACE FUNCTION public.dashboard_room_ready(p_actor_id uuid, p_reviewer_id uuid, p_room_id uuid, p_cleaner_id uuid, p_criteria_ids uuid[], p_date date, p_action text)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE outlet uuid; s public.room_daily_status%ROWTYPE; today date:=(now() AT TIME ZONE 'Asia/Jakarta')::date; ids uuid[]; earned numeric:=0; flag text;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'permission denied'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('submit','approve','confirm') OR p_date IS NULL OR p_date>today THEN RAISE EXCEPTION 'Tanggal atau tindakan tidak valid.'; END IF;
 SELECT store_id INTO outlet FROM public.rooms WHERE id=p_room_id;
 IF outlet IS NULL OR p_actor_id IS NULL OR NOT COALESCE(public.is_super_admin(p_actor_id) OR public.has_store_access(p_actor_id,outlet),false) THEN RAISE EXCEPTION 'permission denied'; END IF;
 IF NOT public.is_super_admin(p_actor_id) AND NOT EXISTS(SELECT 1 FROM public.stores WHERE id=outlet AND is_active AND (subscription_end_date IS NULL OR subscription_end_date>today)) THEN RAISE EXCEPTION 'Outlet belum aktif.'; END IF;
 IF p_action<>'submit' THEN
  -- The reviewer is either the signed-in actor or a reviewer whose password the service verified; both must be authorized for this outlet.
  IF p_reviewer_id IS NULL OR NOT COALESCE(public.is_super_admin(p_reviewer_id) OR (public.has_any_role(p_reviewer_id,ARRAY['admin','leader']::public.app_role[]) AND public.has_store_access(p_reviewer_id,outlet)),false) THEN RAISE EXCEPTION 'permission denied'; END IF;
  IF NOT public.is_super_admin(p_reviewer_id) AND NOT EXISTS(SELECT 1 FROM public.stores WHERE id=outlet AND is_active AND (subscription_end_date IS NULL OR subscription_end_date>today)) THEN RAISE EXCEPTION 'Outlet belum aktif.'; END IF;
 END IF;
 SELECT * INTO s FROM public.room_daily_status WHERE room_id=p_room_id AND date=p_date FOR UPDATE;
 IF NOT FOUND OR s.status<>'Kotor' THEN RAISE EXCEPTION 'Status kamar sudah berubah.'; END IF;
 IF p_action='confirm' THEN
  -- Confirms work awaiting review, whether it was submitted from the dashboard or by the cleaner in Housekeeping.
  IF s.cleaning_submitted_at IS NULL THEN RAISE EXCEPTION 'Pengajuan sudah berubah.'; END IF;
  IF NOT s.cleaning_ready_requested AND s.date<>today THEN
   flag:=current_setting('anka.criteria_status',true); PERFORM set_config('anka.criteria_status',s.id::text,true);
   UPDATE public.room_daily_status SET cleaning_ready_requested=true WHERE id=s.id;
   PERFORM set_config('anka.criteria_status',COALESCE(flag,''),true);
   SELECT * INTO s FROM public.room_daily_status WHERE id=s.id;
  END IF;
  IF s.cleaning_work_items<>'[]'::jsonb THEN SELECT array_agg((e->>'id')::uuid) INTO ids FROM jsonb_array_elements(s.cleaning_work_items) e WHERE e->>'state'='pending';
  ELSE SELECT array_agg((e->>'id')::uuid) INTO ids FROM jsonb_array_elements(s.cleaning_criteria) e; END IF;
 ELSE
  IF COALESCE(cardinality(p_criteria_ids),0)=0 OR cardinality(p_criteria_ids)>100 OR p_cleaner_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.user_store_access WHERE user_id=p_cleaner_id AND store_id=outlet) THEN RAISE EXCEPTION 'Pilih petugas dan kriteria outlet.'; END IF;
  flag:=current_setting('anka.criteria_status',true); PERFORM set_config('anka.criteria_status',s.id::text,true);
  UPDATE public.room_daily_status SET cleaning_ready_requested=true WHERE id=s.id;
  PERFORM set_config('anka.criteria_status',COALESCE(flag,''),true);
  SELECT * INTO s FROM public.room_daily_status WHERE id=s.id;
  PERFORM public.cleaning_criteria_action_internal(s.id,'submit',p_criteria_ids,s.updated_at,p_actor_id,p_cleaner_id);
  SELECT * INTO s FROM public.room_daily_status WHERE id=s.id; ids:=p_criteria_ids;
 END IF;
 IF p_action<>'submit' THEN earned:=public.cleaning_criteria_action_internal(s.id,'approve',ids,s.updated_at,p_reviewer_id,COALESCE(p_cleaner_id,p_actor_id)); END IF;
 RETURN earned;
END $function$;