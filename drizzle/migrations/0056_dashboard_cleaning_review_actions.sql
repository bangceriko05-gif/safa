CREATE OR REPLACE FUNCTION public.dashboard_cleaning_review(p_actor_id uuid,p_reviewer_id uuid,p_room_id uuid,p_date date,p_action text,p_criterion_id uuid,p_cleaner_id uuid,p_expected_updated_at timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.room_daily_status%ROWTYPE; outlet uuid; today date:=(now() AT TIME ZONE 'Asia/Jakarta')::date; flag text; items jsonb; cleaner_name text; reviewer_name text;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'permission denied'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('reject','reassign') OR p_date IS NULL OR p_date>today THEN RAISE EXCEPTION 'Tindakan tidak valid.'; END IF;
 SELECT store_id INTO outlet FROM public.rooms WHERE id=p_room_id;
 IF outlet IS NULL OR p_actor_id IS NULL OR NOT COALESCE(public.is_super_admin(p_actor_id) OR public.has_store_access(p_actor_id,outlet),false) THEN RAISE EXCEPTION 'permission denied'; END IF;
 IF p_reviewer_id IS NULL OR NOT COALESCE(public.is_super_admin(p_reviewer_id) OR (public.has_any_role(p_reviewer_id,ARRAY['admin','leader']::public.app_role[]) AND public.has_store_access(p_reviewer_id,outlet)),false) THEN RAISE EXCEPTION 'permission denied'; END IF;
 IF p_action='reassign' AND p_actor_id IS DISTINCT FROM p_reviewer_id THEN RAISE EXCEPTION 'Penggantian petugas hanya oleh akun pemeriksa.'; END IF;
 IF (NOT public.is_super_admin(p_actor_id) OR NOT public.is_super_admin(p_reviewer_id)) AND NOT EXISTS(SELECT 1 FROM public.stores WHERE id=outlet AND is_active AND (subscription_end_date IS NULL OR subscription_end_date>today)) THEN RAISE EXCEPTION 'Outlet belum aktif.'; END IF;
 SELECT * INTO s FROM public.room_daily_status WHERE room_id=p_room_id AND date=p_date FOR UPDATE;
 IF NOT FOUND OR s.status<>'Kotor' OR p_expected_updated_at IS NULL OR s.updated_at IS DISTINCT FROM p_expected_updated_at THEN RAISE EXCEPTION 'Data pembersihan berubah. Tutup dan buka kembali.'; END IF;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(s.cleaning_work_items) e WHERE e->>'id'=p_criterion_id::text AND e->>'state' IN ('pending','rejected')) THEN RAISE EXCEPTION 'Kriteria sudah berubah.'; END IF;
 flag:=current_setting('anka.criteria_status',true); PERFORM set_config('anka.criteria_status',s.id::text,true);
 IF s.date<>today AND NOT s.cleaning_ready_requested THEN UPDATE public.room_daily_status SET cleaning_ready_requested=true WHERE id=s.id; SELECT * INTO s FROM public.room_daily_status WHERE id=s.id; END IF;
 IF p_action='reject' THEN
  PERFORM public.cleaning_criteria_action_internal(s.id,'reject',ARRAY[p_criterion_id],s.updated_at,p_reviewer_id,NULL);
 ELSE
  IF p_cleaner_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.user_store_access WHERE user_id=p_cleaner_id AND store_id=outlet) THEN RAISE EXCEPTION 'Petugas tidak memiliki akses outlet.'; END IF;
  SELECT COALESCE(NULLIF(btrim(name),''),'Petugas') INTO cleaner_name FROM public.profiles WHERE id=p_cleaner_id;
  IF cleaner_name IS NULL THEN RAISE EXCEPTION 'Petugas tidak ditemukan.'; END IF;
  SELECT COALESCE(NULLIF(btrim(name),''),'Pemeriksa') INTO reviewer_name FROM public.profiles WHERE id=p_reviewer_id;
  SELECT jsonb_agg(CASE WHEN e->>'id'=p_criterion_id::text THEN e || jsonb_build_object('cleaner_id',p_cleaner_id,'cleaner_name',cleaner_name,'assignment_history',COALESCE(e->'assignment_history','[]'::jsonb)||jsonb_build_array(jsonb_build_object('previous_cleaner_id',e->>'cleaner_id','previous_cleaner_name',e->>'cleaner_name','reviewer_id',p_reviewer_id,'reviewer_name',reviewer_name,'at',clock_timestamp()))) ELSE e END) INTO items FROM jsonb_array_elements(s.cleaning_work_items) e;
  UPDATE public.room_daily_status SET cleaning_work_items=items,cleaning_rework_criteria=COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(items) e WHERE e->>'state'='rejected'),'[]'::jsonb),cleaning_submitted_by=(SELECT (e->>'cleaner_id')::uuid FROM jsonb_array_elements(items) e WHERE e->>'state'='pending' LIMIT 1),updated_by=p_actor_id,updated_at=clock_timestamp() WHERE id=s.id;
 END IF;
 PERFORM set_config('anka.criteria_status',COALESCE(flag,''),true);
END $$;
REVOKE ALL ON FUNCTION public.dashboard_cleaning_review(uuid,uuid,uuid,date,text,uuid,uuid,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.dashboard_cleaning_review(uuid,uuid,uuid,date,text,uuid,uuid,timestamptz) TO service_role;