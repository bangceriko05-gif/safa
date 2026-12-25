DO $$ DECLARE d text; old_clause text := $old$IF entry->>'state'='rejected' AND entry->>'cleaner_id' IS DISTINCT FROM p_cleaner_id::text THEN RAISE EXCEPTION 'Kriteria ulang harus diajukan petugas semula.'; END IF;$old$; BEGIN
 SELECT pg_get_functiondef('public.cleaning_criteria_action_internal(uuid,text,uuid[],timestamptz,uuid,uuid)'::regprocedure) INTO d;
 IF position(old_clause IN d)=0 THEN RAISE EXCEPTION 'Expected cleaner guard not found'; END IF;
 d:=replace(d,old_clause,$new$IF entry->>'state'='rejected' AND entry->>'cleaner_id' IS DISTINCT FROM p_cleaner_id::text THEN
 IF current_setting('anka.cleaner_takeover',true) IS DISTINCT FROM p_status_id::text THEN RAISE EXCEPTION 'Konfirmasi bahwa Anda yang membersihkan kriteria ini terlebih dahulu.'; END IF;
 entry:=entry || jsonb_build_object('assignment_history',COALESCE(entry->'assignment_history','[]'::jsonb) || jsonb_build_array(jsonb_build_object('at',clock_timestamp(),'previous_cleaner_id',entry->>'cleaner_id','previous_cleaner_name',entry->>'cleaner_name','cleaner_id',p_cleaner_id,'cleaner_name',cleaner_name,'changed_by',p_actor_id,'reason','Petugas mengonfirmasi pembersihan ulang')));
 END IF;$new$);
 EXECUTE d;
END $$;
CREATE OR REPLACE FUNCTION public.submit_cleaning_criteria(p_status_id uuid,p_criteria_ids uuid[],p_expected_updated_at timestamptz,p_confirm_replacement boolean DEFAULT false) RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE previous_flag text; earned numeric;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Silakan login terlebih dahulu.'; END IF;
 previous_flag:=current_setting('anka.cleaner_takeover',true);
 PERFORM set_config('anka.cleaner_takeover',CASE WHEN p_confirm_replacement IS TRUE THEN p_status_id::text ELSE '' END,true);
 earned:=public.cleaning_criteria_action_internal(p_status_id,'submit',p_criteria_ids,p_expected_updated_at,auth.uid(),auth.uid());
 PERFORM set_config('anka.cleaner_takeover',COALESCE(previous_flag,''),true);
 RETURN earned;
END $$;
REVOKE ALL ON FUNCTION public.submit_cleaning_criteria(uuid,uuid[],timestamptz,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.submit_cleaning_criteria(uuid,uuid[],timestamptz,boolean) TO authenticated;
COMMENT ON FUNCTION public.submit_cleaning_criteria(uuid,uuid[],timestamptz,boolean) IS 'Outlet-authorized resubmission; explicit confirmation required to take over rejected work. Existing rejection and assignment history preserved.';