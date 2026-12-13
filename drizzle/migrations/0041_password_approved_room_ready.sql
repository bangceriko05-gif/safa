CREATE OR REPLACE FUNCTION public.guard_cleaning_confirmation() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE v_reviewer boolean; v_points numeric; v_snapshot jsonb;
BEGIN
 IF auth.role()='service_role' AND current_setting('anka.password_ready',true)='approved' THEN RETURN NEW; END IF;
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
 ELSIF OLD.status='Kotor' AND NEW.status='Aktif' THEN RAISE EXCEPTION 'Ajukan pembersihan untuk konfirmasi terlebih dahulu.';
 ELSIF NEW.cleaning_confirmed_at IS DISTINCT FROM OLD.cleaning_confirmed_at OR NEW.cleaning_confirmed_by IS DISTINCT FROM OLD.cleaning_confirmed_by THEN
   IF NOT (NEW.status='Kotor' AND OLD.status IS DISTINCT FROM 'Kotor') THEN RAISE EXCEPTION 'Konfirmasi hanya melalui pemeriksaan pembersihan.'; END IF;
 END IF;
 IF NEW.cleaning_rework_criteria IS DISTINCT FROM OLD.cleaning_rework_criteria AND NOT (OLD.status IS DISTINCT FROM 'Kotor' AND NEW.status='Kotor') AND NOT (OLD.cleaning_submitted_at IS NULL AND NEW.cleaning_submitted_at IS NOT NULL) THEN RAISE EXCEPTION 'Kriteria ulang hanya dapat diubah melalui pemeriksaan.'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.approve_room_ready_password(p_actor_id uuid,p_reviewer_id uuid,p_room_id uuid,p_cleaner_id uuid,p_criteria_ids uuid[],p_date date) RETURNS numeric LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE v_store uuid; v_row public.room_daily_status%ROWTYPE; v_snapshot jsonb; v_points numeric; v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'permission denied'; END IF;
 IF p_date IS DISTINCT FROM v_today THEN RAISE EXCEPTION 'Ready hanya untuk tanggal hari ini WIB.'; END IF;
 SELECT store_id INTO v_store FROM public.rooms WHERE id=p_room_id;
 IF v_store IS NULL OR p_actor_id IS NULL OR p_reviewer_id IS NULL OR p_cleaner_id IS NULL THEN RAISE EXCEPTION 'Data belum lengkap.'; END IF;
 IF NOT COALESCE(public.is_super_admin(p_actor_id) OR public.has_store_access(p_actor_id,v_store),false) THEN RAISE EXCEPTION 'permission denied'; END IF;
 IF NOT COALESCE(public.is_super_admin(p_reviewer_id) OR (public.has_any_role(p_reviewer_id,ARRAY['admin','leader']::public.app_role[]) AND public.has_store_access(p_reviewer_id,v_store)),false) THEN RAISE EXCEPTION 'permission denied'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.user_store_access WHERE user_id=p_cleaner_id AND store_id=v_store) OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=p_cleaner_id) THEN RAISE EXCEPTION 'Petugas tidak memiliki akses outlet.'; END IF;
 IF NOT public.is_super_admin(p_actor_id) AND NOT EXISTS(SELECT 1 FROM public.stores WHERE id=v_store AND is_active AND (subscription_end_date IS NULL OR subscription_end_date>v_today)) THEN RAISE EXCEPTION 'Outlet belum aktif.'; END IF;
 IF NOT public.is_super_admin(p_reviewer_id) AND NOT EXISTS(SELECT 1 FROM public.stores WHERE id=v_store AND is_active AND (subscription_end_date IS NULL OR subscription_end_date>v_today)) THEN RAISE EXCEPTION 'Outlet belum aktif.'; END IF;
 IF COALESCE(cardinality(p_criteria_ids),0)=0 OR cardinality(p_criteria_ids)>100 OR EXISTS(SELECT 1 FROM unnest(p_criteria_ids) i WHERE NOT EXISTS(SELECT 1 FROM public.cleaning_point_criteria c WHERE c.id=i AND c.store_id=v_store)) THEN RAISE EXCEPTION 'Pilih kriteria pembersihan outlet.'; END IF;
 SELECT * INTO v_row FROM public.room_daily_status WHERE room_id=p_room_id AND date=v_today FOR UPDATE;
 IF NOT FOUND OR v_row.status<>'Kotor' THEN RAISE EXCEPTION 'Status kamar sudah berubah. Muat ulang daftar.'; END IF;
 IF v_row.cleaning_started_by IS NOT NULL AND v_row.cleaning_started_by<>p_cleaner_id THEN RAISE EXCEPTION 'Petugas berbeda dengan pembersihan yang sedang berjalan.'; END IF;
 IF v_row.cleaning_submitted_at IS NOT NULL OR jsonb_array_length(v_row.cleaning_rework_criteria)>0 THEN RAISE EXCEPTION 'Selesaikan pengajuan melalui Profil terlebih dahulu.'; END IF;
 SELECT jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'points',c.points) ORDER BY c.sort_order,c.id),sum(c.points) INTO v_snapshot,v_points FROM public.cleaning_point_criteria c WHERE c.store_id=v_store AND c.id=ANY(p_criteria_ids);
 PERFORM set_config('anka.password_ready','approved',true);
 UPDATE public.room_daily_status SET status='Aktif',updated_at=now(),updated_by=p_cleaner_id,cleaning_started_at=COALESCE(cleaning_started_at,now()),cleaning_started_by=p_cleaner_id,cleaning_submitted_at=now(),cleaning_submitted_by=p_cleaner_id,cleaning_confirmed_at=now(),cleaning_confirmed_by=p_reviewer_id,cleaning_criteria=v_snapshot,cleaning_points=v_points WHERE id=v_row.id;
 PERFORM set_config('anka.password_ready','',true);
 RETURN v_points;
END $$;
REVOKE ALL ON FUNCTION public.approve_room_ready_password(uuid,uuid,uuid,uuid,uuid[],date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.approve_room_ready_password(uuid,uuid,uuid,uuid,uuid[],date) TO service_role;
