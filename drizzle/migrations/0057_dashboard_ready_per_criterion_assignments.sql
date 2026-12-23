CREATE OR REPLACE FUNCTION public.dashboard_room_ready_assignments(p_actor_id uuid,p_reviewer_id uuid,p_room_id uuid,p_assignments jsonb,p_date date,p_action text) RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE assignment record; earned numeric:=0;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'permission denied'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('submit','approve') OR p_assignments IS NULL OR jsonb_typeof(p_assignments)<>'array' THEN RAISE EXCEPTION 'Pilih petugas setiap kriteria.'; END IF;
 IF jsonb_array_length(p_assignments)=0 OR jsonb_array_length(p_assignments)>100 THEN RAISE EXCEPTION 'Pilih satu sampai 100 kriteria.'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_assignments) e WHERE e->>'criterionId' IS NULL OR e->>'cleanerId' IS NULL) OR (SELECT count(DISTINCT (e->>'criterionId')::uuid) FROM jsonb_array_elements(p_assignments) e)<>jsonb_array_length(p_assignments) THEN RAISE EXCEPTION 'Kriteria tidak boleh berulang dan petugas wajib dipilih.'; END IF;
 -- Hold one room/date lock for every assignment; any validation failure rolls back the whole request.
 PERFORM 1 FROM public.room_daily_status WHERE room_id=p_room_id AND date=p_date FOR UPDATE;
 FOR assignment IN SELECT (e->>'cleanerId')::uuid AS cleaner_id,array_agg((e->>'criterionId')::uuid) AS criteria_ids FROM jsonb_array_elements(p_assignments) e GROUP BY (e->>'cleanerId')::uuid LOOP
  earned:=earned+COALESCE(public.dashboard_room_ready(p_actor_id,p_reviewer_id,p_room_id,assignment.cleaner_id,assignment.criteria_ids,p_date,p_action),0);
 END LOOP;
 RETURN earned;
END $$;
REVOKE ALL ON FUNCTION public.dashboard_room_ready_assignments(uuid,uuid,uuid,jsonb,date,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.dashboard_room_ready_assignments(uuid,uuid,uuid,jsonb,date,text) TO service_role;