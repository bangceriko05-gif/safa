ALTER TABLE public.room_daily_status ADD COLUMN cleaning_rework_criteria jsonb NOT NULL DEFAULT '[]'::jsonb;
CREATE OR REPLACE FUNCTION public.guard_cleaning_confirmation() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE v_reviewer boolean; v_points numeric; v_snapshot jsonb;
BEGIN
 v_reviewer := public.is_super_admin(auth.uid()) OR public.has_any_role(auth.uid(), ARRAY['admin','leader','akuntan','owner']::public.app_role[]);
 IF NEW.cleaning_rejected_at IS DISTINCT FROM OLD.cleaning_rejected_at OR NEW.cleaning_rejected_by IS DISTINCT FROM OLD.cleaning_rejected_by OR NEW.cleaning_rejected_name IS DISTINCT FROM OLD.cleaning_rejected_name THEN
   IF NOT COALESCE(v_reviewer,false) OR auth.uid() IS NULL OR OLD.status <> 'Kotor' OR OLD.cleaning_submitted_at IS NULL OR OLD.cleaning_confirmed_at IS NOT NULL OR OLD.date <> (now() AT TIME ZONE 'Asia/Jakarta')::date THEN
     RAISE EXCEPTION 'Hanya penanggung jawab dapat mengembalikan pengajuan pembersihan hari ini.';
   END IF;
   NEW.cleaning_rejected_at := now(); NEW.cleaning_rejected_by := auth.uid();
   SELECT COALESCE(NULLIF(btrim(name),''),'Penanggung jawab') INTO NEW.cleaning_rejected_name FROM public.profiles WHERE id=auth.uid();
   NEW.status := 'Kotor'; NEW.cleaning_started_at := OLD.cleaning_started_at; NEW.cleaning_started_by := OLD.cleaning_started_by;
   NEW.cleaning_submitted_at := NULL; NEW.cleaning_submitted_by := NULL;
   NEW.cleaning_confirmed_at := NULL; NEW.cleaning_confirmed_by := NULL;
   IF jsonb_typeof(NEW.cleaning_rework_criteria) <> 'array' OR jsonb_array_length(NEW.cleaning_rework_criteria)=0 OR EXISTS (
     SELECT 1 FROM jsonb_array_elements(NEW.cleaning_rework_criteria) chosen WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(OLD.cleaning_criteria) original WHERE original->>'id'=chosen->>'id')
   ) THEN RAISE EXCEPTION 'Pilih kriteria yang masih kotor dari pengajuan pembersihan.'; END IF;
   SELECT COALESCE(jsonb_agg(item),'[]'::jsonb) INTO NEW.cleaning_rework_criteria FROM jsonb_array_elements(OLD.cleaning_criteria) item WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.cleaning_rework_criteria) chosen WHERE chosen->>'id'=item->>'id');
   SELECT COALESCE(jsonb_agg(item),'[]'::jsonb) INTO NEW.cleaning_criteria FROM jsonb_array_elements(OLD.cleaning_criteria) item WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.cleaning_rework_criteria) chosen WHERE chosen->>'id'=item->>'id'); NEW.cleaning_points := 0; NEW.updated_at := now(); NEW.updated_by := auth.uid();
   RETURN NEW;
 END IF;
 IF OLD.cleaning_submitted_at IS NOT NULL AND OLD.cleaning_confirmed_at IS NULL THEN
   IF NEW.status = 'Aktif' AND v_reviewer THEN
     NEW.cleaning_confirmed_at := now(); NEW.cleaning_confirmed_by := auth.uid();
     NEW.updated_by := OLD.cleaning_submitted_by; NEW.updated_at := now();
     NEW.cleaning_submitted_at := OLD.cleaning_submitted_at; NEW.cleaning_submitted_by := OLD.cleaning_submitted_by;
     NEW.cleaning_started_at := OLD.cleaning_started_at; NEW.cleaning_started_by := OLD.cleaning_started_by;
     NEW.cleaning_criteria := OLD.cleaning_criteria;
     SELECT COALESCE(sum((item->>'points')::numeric),0) INTO v_points FROM jsonb_array_elements(OLD.cleaning_criteria) item;
     NEW.cleaning_points := v_points;
   ELSE RAISE EXCEPTION 'Pembersihan menunggu konfirmasi penanggung jawab.'; END IF;
 ELSIF OLD.cleaning_submitted_at IS NULL AND NEW.cleaning_submitted_at IS NOT NULL THEN
   IF OLD.status <> 'Kotor' OR OLD.cleaning_started_at IS NULL OR OLD.cleaning_started_by IS DISTINCT FROM auth.uid() OR OLD.date <> (now() AT TIME ZONE 'Asia/Jakarta')::date THEN RAISE EXCEPTION 'Hanya petugas yang memulai dapat mengajukan pembersihan hari ini.'; END IF;
   SELECT COALESCE(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'points',c.points) ORDER BY c.sort_order,c.id),'[]'::jsonb) INTO v_snapshot
   FROM public.cleaning_point_criteria c JOIN public.rooms r ON r.store_id=c.store_id AND r.id=OLD.room_id
   WHERE c.id IN (SELECT (item->>'id')::uuid FROM jsonb_array_elements(NEW.cleaning_criteria) item);
   IF jsonb_array_length(OLD.cleaning_rework_criteria)>0 THEN
     IF EXISTS (SELECT 1 FROM jsonb_array_elements(OLD.cleaning_rework_criteria) needed WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.cleaning_criteria) chosen WHERE chosen->>'id'=needed->>'id')) OR EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.cleaning_criteria) chosen WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(OLD.cleaning_rework_criteria) needed WHERE needed->>'id'=chosen->>'id')) THEN RAISE EXCEPTION 'Centang semua kriteria yang perlu dibersihkan ulang.'; END IF;
     v_snapshot := OLD.cleaning_criteria || OLD.cleaning_rework_criteria;
   END IF;
   NEW.cleaning_rework_criteria := '[]'::jsonb;
   NEW.cleaning_criteria := v_snapshot; NEW.cleaning_points := 0; NEW.status := 'Kotor';
   NEW.cleaning_started_at := OLD.cleaning_started_at; NEW.cleaning_started_by := OLD.cleaning_started_by;
   NEW.cleaning_submitted_at := now(); NEW.cleaning_submitted_by := auth.uid();
   NEW.cleaning_confirmed_at := NULL; NEW.cleaning_confirmed_by := NULL;
 ELSIF OLD.status='Kotor' AND OLD.cleaning_started_at IS NOT NULL AND NEW.status='Aktif' THEN RAISE EXCEPTION 'Ajukan pembersihan untuk konfirmasi terlebih dahulu.';
 ELSIF NEW.cleaning_confirmed_at IS DISTINCT FROM OLD.cleaning_confirmed_at OR NEW.cleaning_confirmed_by IS DISTINCT FROM OLD.cleaning_confirmed_by THEN
   IF NOT (NEW.status='Kotor' AND OLD.status IS DISTINCT FROM 'Kotor') THEN RAISE EXCEPTION 'Konfirmasi hanya melalui pemeriksaan pembersihan.'; END IF;
 END IF;
 IF NEW.cleaning_rework_criteria IS DISTINCT FROM OLD.cleaning_rework_criteria AND NOT (OLD.status IS DISTINCT FROM 'Kotor' AND NEW.status='Kotor') AND NOT (OLD.cleaning_submitted_at IS NULL AND NEW.cleaning_submitted_at IS NOT NULL) THEN RAISE EXCEPTION 'Kriteria ulang hanya dapat diubah melalui pemeriksaan.'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.complete_housekeeping_with_criteria(p_status_id uuid,p_criteria_ids uuid[] DEFAULT NULL) RETURNS numeric LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE v_row public.room_daily_status%ROWTYPE; v_criteria jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Silakan login terlebih dahulu.'; END IF;
 SELECT * INTO v_row FROM public.room_daily_status WHERE id=p_status_id FOR UPDATE;
 IF NOT FOUND OR v_row.status<>'Kotor' OR v_row.date<>(now() AT TIME ZONE 'Asia/Jakarta')::date OR v_row.cleaning_submitted_at IS NOT NULL THEN RAISE EXCEPTION 'Pembersihan tidak tersedia untuk diajukan.'; END IF;
 IF v_row.cleaning_started_at IS NULL OR v_row.cleaning_started_by IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Hanya petugas yang memulai dapat mengajukan pembersihan.'; END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'points',c.points) ORDER BY c.sort_order,c.id),'[]'::jsonb) INTO v_criteria
 FROM public.cleaning_point_criteria c JOIN public.rooms r ON r.store_id=c.store_id AND r.id=v_row.room_id WHERE c.id=ANY(COALESCE(p_criteria_ids,'{}'::uuid[]));
 IF jsonb_array_length(v_row.cleaning_rework_criteria)>0 THEN SELECT COALESCE(jsonb_agg(item),'[]'::jsonb) INTO v_criteria FROM jsonb_array_elements(v_row.cleaning_rework_criteria) item WHERE (item->>'id')::uuid=ANY(COALESCE(p_criteria_ids,'{}'::uuid[])); IF EXISTS (SELECT 1 FROM unnest(COALESCE(p_criteria_ids,'{}'::uuid[])) chosen WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_row.cleaning_rework_criteria) item WHERE (item->>'id')::uuid=chosen)) THEN RAISE EXCEPTION 'Hanya kriteria yang masih kotor perlu dibersihkan ulang.'; END IF; END IF;
 UPDATE public.room_daily_status SET cleaning_submitted_at=now(),cleaning_submitted_by=auth.uid(),cleaning_criteria=v_criteria,cleaning_points=0,updated_at=now() WHERE id=p_status_id;
 RETURN 0;
END $$;
CREATE OR REPLACE FUNCTION public.reset_room_cleaning_progress() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
 IF NEW.status='Kotor' AND OLD.status IS DISTINCT FROM 'Kotor' THEN
 NEW.cleaning_rework_criteria:='[]'::jsonb; NEW.cleaning_rejected_at:=NULL; NEW.cleaning_rejected_by:=NULL; NEW.cleaning_rejected_name:=NULL;
 NEW.cleaning_started_at:=NULL; NEW.cleaning_started_by:=NULL; NEW.cleaning_points:=0; NEW.cleaning_criteria:='[]'::jsonb;
 NEW.cleaning_submitted_at:=NULL; NEW.cleaning_submitted_by:=NULL; NEW.cleaning_confirmed_at:=NULL; NEW.cleaning_confirmed_by:=NULL;
 END IF; RETURN NEW; END $$;
CREATE OR REPLACE FUNCTION public.reject_housekeeping_criteria(p_status_id uuid,p_criteria_ids uuid[]) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE v_row public.room_daily_status%ROWTYPE; v_selected jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT COALESCE(public.is_super_admin(auth.uid()) OR public.has_any_role(auth.uid(),ARRAY['admin','leader','akuntan','owner']::public.app_role[]),false) THEN RAISE EXCEPTION 'Pengembalian pembersihan hanya untuk penanggung jawab.'; END IF;
 SELECT * INTO v_row FROM public.room_daily_status WHERE id=p_status_id FOR UPDATE;
 IF NOT FOUND OR v_row.status<>'Kotor' OR v_row.cleaning_submitted_at IS NULL OR v_row.cleaning_confirmed_at IS NOT NULL OR v_row.date<>(now() AT TIME ZONE 'Asia/Jakarta')::date THEN RAISE EXCEPTION 'Pengajuan pembersihan sudah berubah.'; END IF;
 IF COALESCE(cardinality(p_criteria_ids),0)=0 OR EXISTS (SELECT 1 FROM unnest(p_criteria_ids) chosen WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_row.cleaning_criteria) item WHERE (item->>'id')::uuid=chosen)) THEN RAISE EXCEPTION 'Pilih kriteria yang masih kotor.'; END IF;
 SELECT jsonb_agg(item) INTO v_selected FROM jsonb_array_elements(v_row.cleaning_criteria) item WHERE (item->>'id')::uuid=ANY(p_criteria_ids);
 UPDATE public.room_daily_status SET cleaning_rejected_at=clock_timestamp(),cleaning_rejected_by=auth.uid(),cleaning_rework_criteria=v_selected WHERE id=p_status_id;
END $$;
REVOKE ALL ON FUNCTION public.reject_housekeeping_criteria(uuid,uuid[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.reject_housekeeping_criteria(uuid,uuid[]) TO authenticated,service_role;
