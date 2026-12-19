DO $$ DECLARE d text; BEGIN
 SELECT pg_get_functiondef('public.cleaning_criteria_action(uuid,text,uuid[],timestamptz)'::regprocedure) INTO d;
 d:=replace(d,'FUNCTION public.cleaning_criteria_action(p_status_id uuid, p_action text, p_criteria_ids uuid[], p_expected_updated_at timestamp with time zone)', 'FUNCTION public.cleaning_criteria_action_internal(p_status_id uuid, p_action text, p_criteria_ids uuid[], p_expected_updated_at timestamp with time zone, p_actor_id uuid, p_cleaner_id uuid)');
 d:=replace(d,'auth.uid()', 'p_actor_id');
 d:=replace(d,$a$IF p_action NOT IN ('submit','approve','reject')$a$, $a$IF p_action IS NULL OR p_action NOT IN ('submit','approve','reject')$a$);
 d:=replace(d,'actor_name text;', 'actor_name text; cleaner_name text;');
 d:=replace(d,'required:=s.cleaning_required_criteria; items:=s.cleaning_work_items;', $a$IF p_action='submit' THEN
 IF p_cleaner_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=p_cleaner_id) OR NOT (public.has_store_access(p_cleaner_id,outlet) OR public.is_super_admin(p_cleaner_id)) THEN RAISE EXCEPTION 'Petugas tidak memiliki akses outlet.'; END IF;
 SELECT COALESCE(NULLIF(btrim(name),''),'Petugas') INTO cleaner_name FROM public.profiles WHERE id=p_cleaner_id;
 END IF;
 required:=s.cleaning_required_criteria; items:=s.cleaning_work_items;$a$);
 d:=replace(d,$a$entry->>'cleaner_id' IS DISTINCT FROM p_actor_id::text$a$, $a$entry->>'cleaner_id' IS DISTINCT FROM p_cleaner_id::text$a$);
 d:=replace(d,$a$'cleaner_id',p_actor_id,'cleaner_name',COALESCE(actor_name,'Petugas')$a$,$a$'cleaner_id',p_cleaner_id,'cleaner_name',COALESCE(cleaner_name,'Petugas')$a$);
 d:=replace(d,'cleaning_started_by=COALESCE(s.cleaning_started_by,p_actor_id)', 'cleaning_started_by=COALESCE(s.cleaning_started_by,p_cleaner_id)');
 d:=replace(d,E'  ELSE\n   IF entry IS NULL',E'  ELSIF p_action IN (\'approve\',\'reject\') THEN\n   IF entry IS NULL');
 d:=replace(d,E'  END IF;\n  SELECT COALESCE(jsonb_agg(e)',E'  ELSE RAISE EXCEPTION \'Tindakan pembersihan tidak valid.\';\n  END IF;\n  SELECT COALESCE(jsonb_agg(e)');
 EXECUTE d;
END $$;
REVOKE ALL ON FUNCTION public.cleaning_criteria_action_internal(uuid,text,uuid[],timestamptz,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.cleaning_criteria_action(p_status_id uuid,p_action text,p_criteria_ids uuid[],p_expected_updated_at timestamptz) RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Silakan login terlebih dahulu.'; END IF;
 RETURN public.cleaning_criteria_action_internal(p_status_id,p_action,p_criteria_ids,p_expected_updated_at,auth.uid(),auth.uid()); END $$;
CREATE OR REPLACE FUNCTION public.complete_housekeeping_with_criteria(p_status_id uuid,p_criteria_ids uuid[] DEFAULT NULL) RETURNS numeric LANGUAGE plpgsql SET search_path=public AS $$ DECLARE s public.room_daily_status%ROWTYPE; BEGIN
 SELECT * INTO s FROM public.room_daily_status WHERE id=p_status_id;
 RETURN public.cleaning_criteria_action(p_status_id,'submit',p_criteria_ids,s.updated_at); END $$;
CREATE OR REPLACE FUNCTION public.confirm_housekeeping(p_status_id uuid) RETURNS numeric LANGUAGE plpgsql SET search_path=public AS $$ DECLARE s public.room_daily_status%ROWTYPE; ids uuid[]; BEGIN
 SELECT * INTO s FROM public.room_daily_status WHERE id=p_status_id;
 IF s.cleaning_work_items<>'[]'::jsonb THEN SELECT array_agg((e->>'id')::uuid) INTO ids FROM jsonb_array_elements(s.cleaning_work_items) e WHERE e->>'state'='pending';
 ELSE SELECT array_agg((e->>'id')::uuid) INTO ids FROM jsonb_array_elements(s.cleaning_criteria) e; END IF;
 RETURN public.cleaning_criteria_action(p_status_id,'approve',ids,s.updated_at); END $$;
CREATE OR REPLACE FUNCTION public.reject_housekeeping_criteria(p_status_id uuid,p_criteria_ids uuid[]) RETURNS void LANGUAGE plpgsql SET search_path=public AS $$ DECLARE s public.room_daily_status%ROWTYPE; BEGIN
 SELECT * INTO s FROM public.room_daily_status WHERE id=p_status_id;
 PERFORM public.cleaning_criteria_action(p_status_id,'reject',p_criteria_ids,s.updated_at); END $$;