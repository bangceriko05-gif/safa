ALTER TABLE public.room_daily_status ADD COLUMN cleaning_ready_requested boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.room_daily_status.cleaning_ready_requested IS 'Dashboard Ready request; pending requests remain visible across operational dates.';
CREATE OR REPLACE FUNCTION public.dashboard_room_ready(p_actor_id uuid,p_reviewer_id uuid,p_room_id uuid,p_cleaner_id uuid,p_criteria_ids uuid[],p_date date,p_action text) RETURNS numeric LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE v_store uuid; v_row public.room_daily_status%ROWTYPE; v_snapshot jsonb; v_points numeric; v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'permission denied'; END IF;
 IF p_action NOT IN ('submit','approve','confirm') OR p_action IS NULL OR p_date IS NULL OR p_date>v_today THEN RAISE EXCEPTION 'Tanggal atau tindakan tidak valid.'; END IF;
 SELECT store_id INTO v_store FROM public.rooms WHERE id=p_room_id;
 IF v_store IS NULL OR p_actor_id IS NULL THEN RAISE EXCEPTION 'Data belum lengkap.'; END IF;
 IF NOT COALESCE(public.is_super_admin(p_actor_id) OR public.has_store_access(p_actor_id,v_store),false) THEN RAISE EXCEPTION 'permission denied'; END IF;
 IF NOT public.is_super_admin(p_actor_id) AND NOT EXISTS(SELECT 1 FROM public.stores WHERE id=v_store AND is_active AND (subscription_end_date IS NULL OR subscription_end_date>v_today)) THEN RAISE EXCEPTION 'Outlet belum aktif.'; END IF;
 IF p_action<>'submit' THEN
  IF p_reviewer_id IS NULL OR NOT COALESCE(public.is_super_admin(p_reviewer_id) OR (public.has_any_role(p_reviewer_id,ARRAY['admin','leader']::public.app_role[]) AND public.has_store_access(p_reviewer_id,v_store)),false) THEN RAISE EXCEPTION 'permission denied'; END IF;
  IF p_action='confirm' AND p_reviewer_id<>p_actor_id THEN RAISE EXCEPTION 'permission denied'; END IF;
  IF NOT public.is_super_admin(p_reviewer_id) AND NOT EXISTS(SELECT 1 FROM public.stores WHERE id=v_store AND is_active AND (subscription_end_date IS NULL OR subscription_end_date>v_today)) THEN RAISE EXCEPTION 'Outlet belum aktif.'; END IF;
 END IF;
 SELECT * INTO v_row FROM public.room_daily_status WHERE room_id=p_room_id AND date=p_date FOR UPDATE;
 IF NOT FOUND OR v_row.status<>'Kotor' THEN RAISE EXCEPTION 'Status kamar sudah berubah.'; END IF;
 IF p_action='confirm' THEN
  IF NOT v_row.cleaning_ready_requested OR v_row.cleaning_submitted_at IS NULL OR v_row.cleaning_confirmed_at IS NOT NULL THEN RAISE EXCEPTION 'Pengajuan sudah berubah.'; END IF;
  p_cleaner_id:=v_row.cleaning_submitted_by; v_snapshot:=v_row.cleaning_criteria;
  SELECT COALESCE(sum((item->>'points')::numeric),0) INTO v_points FROM jsonb_array_elements(v_snapshot) item;
 ELSE
  IF v_row.cleaning_submitted_at IS NOT NULL OR jsonb_array_length(v_row.cleaning_rework_criteria)>0 THEN RAISE EXCEPTION 'Selesaikan pengajuan melalui Profil terlebih dahulu.'; END IF;
  IF v_row.cleaning_started_by IS NOT NULL AND v_row.cleaning_started_by<>p_cleaner_id THEN RAISE EXCEPTION 'Petugas berbeda dengan proses berjalan.'; END IF;
  IF COALESCE(cardinality(p_criteria_ids),0)=0 OR cardinality(p_criteria_ids)>100 OR EXISTS(SELECT 1 FROM unnest(p_criteria_ids) i WHERE NOT EXISTS(SELECT 1 FROM public.cleaning_point_criteria c WHERE c.id=i AND c.store_id=v_store)) THEN RAISE EXCEPTION 'Pilih kriteria pembersihan outlet.'; END IF;
  SELECT jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'points',c.points) ORDER BY c.sort_order,c.id),sum(c.points) INTO v_snapshot,v_points FROM public.cleaning_point_criteria c WHERE c.store_id=v_store AND c.id=ANY(p_criteria_ids);
 END IF;
 IF p_cleaner_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.user_store_access WHERE user_id=p_cleaner_id AND store_id=v_store) OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=p_cleaner_id) THEN RAISE EXCEPTION 'Petugas tidak memiliki akses outlet.'; END IF;
 PERFORM set_config('anka.password_ready','approved',true);
 UPDATE public.room_daily_status SET status=CASE WHEN p_action='submit' THEN 'Kotor' ELSE 'Aktif' END,updated_at=now(),updated_by=p_cleaner_id,cleaning_started_at=COALESCE(cleaning_started_at,now()),cleaning_started_by=p_cleaner_id,cleaning_submitted_at=COALESCE(cleaning_submitted_at,now()),cleaning_submitted_by=p_cleaner_id,cleaning_confirmed_at=CASE WHEN p_action='submit' THEN NULL ELSE now() END,cleaning_confirmed_by=CASE WHEN p_action='submit' THEN NULL ELSE p_reviewer_id END,cleaning_criteria=v_snapshot,cleaning_points=CASE WHEN p_action='submit' THEN 0 ELSE v_points END,cleaning_ready_requested=true WHERE id=v_row.id;
 PERFORM set_config('anka.password_ready','',true);
 RETURN CASE WHEN p_action='submit' THEN 0 ELSE v_points END;
END $$;
REVOKE ALL ON FUNCTION public.dashboard_room_ready(uuid,uuid,uuid,uuid,uuid[],date,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.dashboard_room_ready(uuid,uuid,uuid,uuid,uuid[],date,text) TO service_role;
CREATE OR REPLACE FUNCTION public.approve_room_ready_password(p_actor_id uuid,p_reviewer_id uuid,p_room_id uuid,p_cleaner_id uuid,p_criteria_ids uuid[],p_date date) RETURNS numeric LANGUAGE sql SECURITY INVOKER SET search_path=public AS $$ SELECT public.dashboard_room_ready(p_actor_id,p_reviewer_id,p_room_id,p_cleaner_id,p_criteria_ids,p_date,'approve'); $$;
CREATE OR REPLACE FUNCTION public.guard_dashboard_ready_request() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
BEGIN
 IF auth.role()='service_role' AND current_setting('anka.password_ready',true)='approved' THEN RETURN NEW; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.cleaning_ready_requested THEN RAISE EXCEPTION 'Pengajuan Ready hanya melalui tindakan resmi.'; END IF;
 ELSE
  IF NEW.status='Kotor' AND OLD.status IS DISTINCT FROM 'Kotor' THEN NEW.cleaning_ready_requested:=false;
  ELSIF NEW.cleaning_ready_requested IS DISTINCT FROM OLD.cleaning_ready_requested THEN RAISE EXCEPTION 'Pengajuan Ready hanya melalui tindakan resmi.'; END IF;
  IF OLD.cleaning_ready_requested AND OLD.cleaning_submitted_at IS NOT NULL AND OLD.cleaning_confirmed_at IS NULL AND NEW.status='Aktif' THEN RAISE EXCEPTION 'Konfirmasi Ready hanya melalui akun pemeriksa.'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_dashboard_ready_request BEFORE INSERT OR UPDATE ON public.room_daily_status FOR EACH ROW EXECUTE FUNCTION public.guard_dashboard_ready_request();
