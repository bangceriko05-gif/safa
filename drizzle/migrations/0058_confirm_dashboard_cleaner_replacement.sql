CREATE OR REPLACE FUNCTION public.dashboard_confirm_assignments(p_actor_id uuid,p_reviewer_id uuid,p_room_id uuid,p_date date,p_assignments jsonb,p_expected_updated_at timestamptz) RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.room_daily_status%ROWTYPE; a record; flag text; outlet uuid;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'permission denied'; END IF;
 SELECT store_id INTO outlet FROM public.rooms WHERE id=p_room_id;
 IF p_actor_id IS NULL OR NOT COALESCE(public.is_super_admin(p_actor_id) OR public.has_store_access(p_actor_id,outlet),false) THEN RAISE EXCEPTION 'permission denied'; END IF;
 IF p_reviewer_id IS NULL OR NOT COALESCE(public.is_super_admin(p_reviewer_id) OR (public.has_any_role(p_reviewer_id,ARRAY['admin','leader']::public.app_role[]) AND public.has_store_access(p_reviewer_id,outlet)),false) THEN RAISE EXCEPTION 'permission denied'; END IF;
 IF p_date IS NULL OR p_date>(now() AT TIME ZONE 'Asia/Jakarta')::date THEN RAISE EXCEPTION 'Tanggal tidak valid.'; END IF;
 SELECT * INTO s FROM public.room_daily_status WHERE room_id=p_room_id AND date=p_date FOR UPDATE;
 IF NOT FOUND OR s.status<>'Kotor' OR s.cleaning_submitted_at IS NULL OR p_expected_updated_at IS NULL OR s.updated_at IS DISTINCT FROM p_expected_updated_at THEN RAISE EXCEPTION 'Data pembersihan berubah. Tutup dan buka kembali.'; END IF;
 IF p_assignments IS NULL OR jsonb_typeof(p_assignments)<>'array' OR jsonb_array_length(p_assignments)>100 THEN RAISE EXCEPTION 'Pilihan petugas tidak valid.'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_assignments) e WHERE e->>'criterionId' IS NULL OR e->>'cleanerId' IS NULL) OR (SELECT count(DISTINCT e->>'criterionId') FROM jsonb_array_elements(p_assignments) e)<>jsonb_array_length(p_assignments) THEN RAISE EXCEPTION 'Kriteria tidak boleh berulang.'; END IF;
 IF jsonb_array_length(s.cleaning_work_items)=0 AND jsonb_array_length(s.cleaning_criteria)>0 THEN
  flag:=current_setting('anka.criteria_status',true); PERFORM set_config('anka.criteria_status',s.id::text,true);
  UPDATE public.room_daily_status SET cleaning_work_items=(SELECT jsonb_agg(e || jsonb_build_object('state','pending','cleaner_id',COALESCE(s.cleaning_submitted_by,s.cleaning_started_by),'cleaner_name',COALESCE(p.name,'Petugas'),'submitted_at',s.cleaning_submitted_at,'rejected_count',s.cleaning_rejected_count)) FROM jsonb_array_elements(s.cleaning_criteria) e LEFT JOIN public.profiles p ON p.id=COALESCE(s.cleaning_submitted_by,s.cleaning_started_by)) WHERE id=s.id;
  PERFORM set_config('anka.criteria_status',COALESCE(flag,''),true);
 END IF;
 FOR a IN SELECT (e->>'criterionId')::uuid AS criterion_id,(e->>'cleanerId')::uuid AS cleaner_id FROM jsonb_array_elements(p_assignments) e LOOP
  SELECT * INTO s FROM public.room_daily_status WHERE room_id=p_room_id AND date=p_date;
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(s.cleaning_work_items) e WHERE e->>'id'=a.criterion_id::text AND e->>'state'='pending') THEN RAISE EXCEPTION 'Kriteria sudah berubah.'; END IF;
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(s.cleaning_work_items) e WHERE e->>'id'=a.criterion_id::text AND e->>'cleaner_id'=a.cleaner_id::text) THEN
   -- The service verified the reviewer password before delegating this atomic operation.
   PERFORM public.dashboard_cleaning_review(p_reviewer_id,p_reviewer_id,p_room_id,p_date,'reassign',a.criterion_id,a.cleaner_id,s.updated_at);
  END IF;
 END LOOP;
 RETURN public.dashboard_room_ready(p_actor_id,p_reviewer_id,p_room_id,NULL,ARRAY[]::uuid[],p_date,'confirm');
END $$;
REVOKE ALL ON FUNCTION public.dashboard_confirm_assignments(uuid,uuid,uuid,date,jsonb,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.dashboard_confirm_assignments(uuid,uuid,uuid,date,jsonb,timestamptz) TO service_role;