ALTER TABLE public.room_daily_status ADD COLUMN cleaning_rejected_at timestamptz, ADD COLUMN cleaning_rejected_by uuid, ADD COLUMN cleaning_rejected_name text;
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
   NEW.cleaning_criteria := '[]'::jsonb; NEW.cleaning_points := 0; NEW.updated_at := now(); NEW.updated_by := auth.uid();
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
   NEW.cleaning_criteria := v_snapshot; NEW.cleaning_points := 0; NEW.status := 'Kotor';
   NEW.cleaning_started_at := OLD.cleaning_started_at; NEW.cleaning_started_by := OLD.cleaning_started_by;
   NEW.cleaning_submitted_at := now(); NEW.cleaning_submitted_by := auth.uid();
   NEW.cleaning_confirmed_at := NULL; NEW.cleaning_confirmed_by := NULL;
 ELSIF OLD.status='Kotor' AND OLD.cleaning_started_at IS NOT NULL AND NEW.status='Aktif' THEN RAISE EXCEPTION 'Ajukan pembersihan untuk konfirmasi terlebih dahulu.';
 ELSIF NEW.cleaning_confirmed_at IS DISTINCT FROM OLD.cleaning_confirmed_at OR NEW.cleaning_confirmed_by IS DISTINCT FROM OLD.cleaning_confirmed_by THEN
   IF NOT (NEW.status='Kotor' AND OLD.status IS DISTINCT FROM 'Kotor') THEN RAISE EXCEPTION 'Konfirmasi hanya melalui pemeriksaan pembersihan.'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION public.reject_housekeeping(p_status_id uuid) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE v_row public.room_daily_status%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL OR NOT COALESCE(public.is_super_admin(auth.uid()) OR public.has_any_role(auth.uid(),ARRAY['admin','leader','akuntan','owner']::public.app_role[]),false) THEN RAISE EXCEPTION 'Pengembalian pembersihan hanya untuk penanggung jawab.'; END IF;
 SELECT * INTO v_row FROM public.room_daily_status WHERE id=p_status_id FOR UPDATE;
 IF NOT FOUND OR v_row.status<>'Kotor' OR v_row.cleaning_submitted_at IS NULL OR v_row.cleaning_confirmed_at IS NOT NULL OR v_row.date<>(now() AT TIME ZONE 'Asia/Jakarta')::date THEN RAISE EXCEPTION 'Pengajuan pembersihan sudah berubah.'; END IF;
 UPDATE public.room_daily_status SET cleaning_rejected_at=clock_timestamp(),cleaning_rejected_by=auth.uid() WHERE id=p_status_id;
END $$;
REVOKE ALL ON FUNCTION public.reject_housekeeping(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.reject_housekeeping(uuid) TO authenticated,service_role;