DO $$ DECLARE d text; BEGIN
 SELECT pg_get_functiondef('public.cleaning_criteria_action(uuid,text,uuid[],timestamptz)'::regprocedure) INTO d;
 d:=replace(d,'previous_flag text;', 'previous_flag text; review_time timestamptz:=clock_timestamp();');
 d:=replace(d,$a$jsonb_build_object('id',id,'name',name,'points',points) ORDER BY sort_order,id)$a$,$a$jsonb_build_object('id',c.id,'name',c.name,'points',c.points) ORDER BY c.sort_order,c.id)$a$);
 d:=replace(d,'FROM public.cleaning_point_criteria WHERE store_id=outlet;', 'FROM public.cleaning_point_criteria c WHERE c.store_id=outlet;');
 d:=replace(d,$a$'reviewed_at',clock_timestamp()$a$, $a$'reviewed_at',review_time$a$);
 d:=replace(d,$a$IF p_action='approve' THEN earned:=earned+(entry->>'points')::numeric; END IF;$a$, $a$IF p_action='approve' THEN earned:=earned+(entry->>'points')::numeric; ELSE entry:=entry || jsonb_build_object('rejection_history',COALESCE(entry->'rejection_history','[]'::jsonb) || jsonb_build_array(jsonb_build_object('at',review_time,'reviewer_name',COALESCE(actor_name,'Pemeriksa')))); END IF;$a$);
 d:=replace(d,E' END IF;\n IF EXISTS(SELECT 1 FROM unnest(p_criteria_ids)', $a$ END IF;
 IF jsonb_array_length(s.cleaning_required_criteria)=0 AND jsonb_array_length(s.cleaning_rework_criteria)>0 THEN
 SELECT required || COALESCE(jsonb_agg(e),'[]'::jsonb) INTO required FROM jsonb_array_elements(s.cleaning_rework_criteria) e WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(required) r WHERE r->>'id'=e->>'id');
 SELECT items || COALESCE(jsonb_agg(e || jsonb_build_object('state','rejected','cleaner_id',s.cleaning_started_by,'cleaner_name',COALESCE(p.name,'Petugas'),'rejected_count',s.cleaning_rejected_count)),'[]'::jsonb) INTO items FROM jsonb_array_elements(s.cleaning_rework_criteria) e LEFT JOIN public.profiles p ON p.id=s.cleaning_started_by WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(items) i WHERE i->>'id'=e->>'id');
 END IF;
 IF EXISTS(SELECT 1 FROM unnest(p_criteria_ids)$a$);
 EXECUTE d;
 SELECT pg_get_functiondef('public.guard_cleaning_work_items()'::regprocedure) INTO d;
 EXECUTE replace(d,'Les kriteria hanya','Kriteria hanya');
END $$;