ALTER TABLE public.room_daily_status ADD COLUMN cleaning_work_items jsonb NOT NULL DEFAULT '[]'::jsonb, ADD COLUMN cleaning_required_criteria jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Only the authorized definer action may bypass legacy whole-room guards.
DO $$ DECLARE n text; d text; BEGIN
 FOREACH n IN ARRAY ARRAY['guard_cleaning_confirmation','guard_dashboard_ready_request'] LOOP
  SELECT pg_get_functiondef(oid) INTO d FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname=n;
  d:=replace(d, E'BEGIN\n', E'BEGIN\n IF current_user = (SELECT rolname FROM pg_roles WHERE oid=(SELECT proowner FROM pg_proc WHERE oid=\'public.cleaning_criteria_action(uuid,text,uuid[],timestamptz)\'::regprocedure)) AND current_setting(\'anka.criteria_status\',true)=NEW.id::text THEN RETURN NEW; END IF;\n');
  -- Resolve the function only at runtime, after it has been created below.
  EXECUTE d;
 END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.cleaning_criteria_action(p_status_id uuid, p_action text, p_criteria_ids uuid[], p_expected_updated_at timestamptz)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.room_daily_status%ROWTYPE; outlet uuid; items jsonb; required jsonb; selected jsonb; result jsonb; entry jsonb; actor_name text; reviewer boolean; all_done boolean; points numeric; earned numeric:=0; owner_id uuid; previous_flag text;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Silakan login terlebih dahulu.'; END IF;
 SELECT * INTO s FROM public.room_daily_status WHERE id=p_status_id FOR UPDATE;
 SELECT store_id INTO outlet FROM public.rooms WHERE id=s.room_id;
 IF NOT FOUND OR outlet IS NULL OR NOT (public.has_store_access(auth.uid(),outlet) OR public.is_super_admin(auth.uid())) THEN RAISE EXCEPTION 'Anda tidak memiliki akses ke kamar ini.'; END IF;
 IF s.status<>'Kotor' OR (s.date<>(now() AT TIME ZONE 'Asia/Jakarta')::date AND NOT s.cleaning_ready_requested) THEN RAISE EXCEPTION 'Kamar tidak tersedia untuk pembersihan.'; END IF;
 IF p_expected_updated_at IS NULL OR s.updated_at IS DISTINCT FROM p_expected_updated_at THEN RAISE EXCEPTION 'Daftar kriteria berubah. Muat ulang dan coba kembali.'; END IF;
 IF p_action NOT IN ('submit','approve','reject') OR COALESCE(cardinality(p_criteria_ids),0)=0 OR cardinality(p_criteria_ids)<>(SELECT count(DISTINCT x) FROM unnest(p_criteria_ids) x) THEN RAISE EXCEPTION 'Pilih kriteria yang akan diproses.'; END IF;
 reviewer:=public.is_super_admin(auth.uid()) OR public.has_any_role(auth.uid(),ARRAY['admin','leader','owner','akuntan']::public.app_role[]);
 IF p_action<>'submit' AND NOT COALESCE(reviewer,false) THEN RAISE EXCEPTION 'Hanya pemeriksa berwenang dapat memeriksa kriteria.'; END IF;
 IF s.cleaning_ready_requested AND p_action<>'submit' AND NOT (public.is_super_admin(auth.uid()) OR public.has_any_role(auth.uid(),ARRAY['admin','leader','owner']::public.app_role[])) THEN RAISE EXCEPTION 'Pengajuan Ready memerlukan pemeriksa berwenang.'; END IF;
 SELECT COALESCE(NULLIF(btrim(name),''),'Petugas') INTO actor_name FROM public.profiles WHERE id=auth.uid();
 required:=s.cleaning_required_criteria; items:=s.cleaning_work_items;
 IF jsonb_array_length(required)=0 THEN
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'name',name,'points',points) ORDER BY sort_order,id),'[]'::jsonb) INTO required FROM public.cleaning_point_criteria WHERE store_id=outlet;
  -- Import existing pending work without overwriting its original cleaner.
  IF jsonb_array_length(items)=0 AND jsonb_array_length(s.cleaning_criteria)>0 THEN
   SELECT COALESCE(jsonb_agg(e || jsonb_build_object('state',CASE WHEN s.cleaning_submitted_at IS NOT NULL THEN 'pending' ELSE 'confirmed' END,'cleaner_id',COALESCE(s.cleaning_submitted_by,s.cleaning_started_by),'cleaner_name',COALESCE(p.name,'Petugas'),'submitted_at',COALESCE(s.cleaning_submitted_at,s.cleaning_started_at),'rejected_count',s.cleaning_rejected_count)),'[]'::jsonb) INTO items FROM jsonb_array_elements(s.cleaning_criteria) e LEFT JOIN public.profiles p ON p.id=COALESCE(s.cleaning_submitted_by,s.cleaning_started_by);
   SELECT required || COALESCE(jsonb_agg(e),'[]'::jsonb) INTO required FROM jsonb_array_elements(s.cleaning_criteria) e WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(required) r WHERE r->>'id'=e->>'id');
  END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM unnest(p_criteria_ids) x WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(required) e WHERE e->>'id'=x::text)) THEN RAISE EXCEPTION 'Kriteria tidak tersedia di kamar ini.'; END IF;
 result:=items;
 FOREACH owner_id IN ARRAY p_criteria_ids LOOP
  SELECT e INTO entry FROM jsonb_array_elements(result) e WHERE e->>'id'=owner_id::text;
  IF p_action='submit' THEN
   IF entry->>'state' IN ('pending','confirmed') THEN RAISE EXCEPTION 'Kriteria sudah diajukan atau disetujui.'; END IF;
   IF entry->>'state'='rejected' AND entry->>'cleaner_id' IS DISTINCT FROM auth.uid()::text THEN RAISE EXCEPTION 'Kriteria ulang harus diajukan petugas semula.'; END IF;
   SELECT e INTO selected FROM jsonb_array_elements(required) e WHERE e->>'id'=owner_id::text;
   entry:=selected || COALESCE(entry,'{}'::jsonb) || jsonb_build_object('state','pending','cleaner_id',auth.uid(),'cleaner_name',COALESCE(actor_name,'Petugas'),'submitted_at',clock_timestamp(),'rejected_count',COALESCE((entry->>'rejected_count')::integer,0));
  ELSE
   IF entry IS NULL OR entry->>'state'<>'pending' THEN RAISE EXCEPTION 'Pengajuan kriteria sudah berubah.'; END IF;
   entry:=entry || jsonb_build_object('state',CASE WHEN p_action='approve' THEN 'confirmed' ELSE 'rejected' END,'reviewer_id',auth.uid(),'reviewer_name',COALESCE(actor_name,'Pemeriksa'),'reviewed_at',clock_timestamp(),'rejected_count',COALESCE((entry->>'rejected_count')::integer,0)+CASE WHEN p_action='reject' THEN 1 ELSE 0 END);
   IF p_action='approve' THEN earned:=earned+(entry->>'points')::numeric; END IF;
  END IF;
  SELECT COALESCE(jsonb_agg(e),'[]'::jsonb) INTO result FROM jsonb_array_elements(result) e WHERE e->>'id'<>owner_id::text;
  result:=result || jsonb_build_array(entry);
 END LOOP;
 all_done:=jsonb_array_length(required)>0 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(required) r WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(result) e WHERE e->>'id'=r->>'id' AND e->>'state'='confirmed'));
 SELECT COALESCE(jsonb_agg(e),'[]'::jsonb),COALESCE(sum((e->>'points')::numeric),0) INTO selected,points FROM jsonb_array_elements(result) e WHERE e->>'state'='confirmed';
 previous_flag:=current_setting('anka.criteria_status',true);
 PERFORM set_config('anka.criteria_status',p_status_id::text,true);
 UPDATE public.room_daily_status SET cleaning_work_items=result,cleaning_required_criteria=required,cleaning_criteria=selected,cleaning_points=points,
  status=CASE WHEN all_done THEN 'Aktif' ELSE 'Kotor' END,
  cleaning_started_at=COALESCE(s.cleaning_started_at,now()),cleaning_started_by=COALESCE(s.cleaning_started_by,auth.uid()),
  cleaning_submitted_at=(SELECT min((e->>'submitted_at')::timestamptz) FROM jsonb_array_elements(result) e WHERE e->>'state'='pending'),
  cleaning_submitted_by=(SELECT (e->>'cleaner_id')::uuid FROM jsonb_array_elements(result) e WHERE e->>'state'='pending' LIMIT 1),
  cleaning_confirmed_at=CASE WHEN all_done THEN now() ELSE NULL END,cleaning_confirmed_by=CASE WHEN all_done THEN auth.uid() ELSE NULL END,
  cleaning_rework_criteria=COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(result) e WHERE e->>'state'='rejected'),'[]'::jsonb),
  updated_at=clock_timestamp(),updated_by=CASE WHEN all_done THEN (result->0->>'cleaner_id')::uuid ELSE auth.uid() END WHERE id=p_status_id;
 PERFORM set_config('anka.criteria_status',COALESCE(previous_flag,''),true);
 RETURN earned;
END $$;
REVOKE ALL ON FUNCTION public.cleaning_criteria_action(uuid,text,uuid[],timestamptz) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.cleaning_criteria_action(uuid,text,uuid[],timestamptz) TO authenticated;

CREATE OR REPLACE FUNCTION public.guard_cleaning_work_items() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
 IF TG_OP='UPDATE' AND NEW.status='Kotor' AND OLD.status IS DISTINCT FROM 'Kotor' THEN NEW.cleaning_work_items:='[]'::jsonb;NEW.cleaning_required_criteria:='[]'::jsonb;RETURN NEW;END IF;
 IF (TG_OP='INSERT' AND (NEW.cleaning_work_items<>'[]'::jsonb OR NEW.cleaning_required_criteria<>'[]'::jsonb)) OR (TG_OP='UPDATE' AND (NEW.cleaning_work_items IS DISTINCT FROM OLD.cleaning_work_items OR NEW.cleaning_required_criteria IS DISTINCT FROM OLD.cleaning_required_criteria OR (OLD.cleaning_work_items<>'[]'::jsonb AND (NEW.status IS DISTINCT FROM OLD.status OR NEW.cleaning_criteria IS DISTINCT FROM OLD.cleaning_criteria OR NEW.cleaning_points IS DISTINCT FROM OLD.cleaning_points OR NEW.cleaning_submitted_at IS DISTINCT FROM OLD.cleaning_submitted_at)))) THEN
  IF current_user <> (SELECT rolname FROM pg_roles WHERE oid=(SELECT proowner FROM pg_proc WHERE oid='public.cleaning_criteria_action(uuid,text,uuid[],timestamptz)'::regprocedure)) OR current_setting('anka.criteria_status',true) IS DISTINCT FROM NEW.id::text THEN RAISE EXCEPTION 'Les kriteria hanya dapat diubah melalui tindakan pembersihan resmi.'; END IF;
 END IF;RETURN NEW;END $$;
CREATE TRIGGER zz_guard_cleaning_work_items BEFORE INSERT OR UPDATE ON public.room_daily_status FOR EACH ROW EXECUTE FUNCTION public.guard_cleaning_work_items();
REVOKE EXECUTE ON FUNCTION public.guard_cleaning_work_items() FROM PUBLIC,anon,authenticated;