DO $migration$
DECLARE d text; old_clause text := 'OR OLD.date <> (now() AT TIME ZONE ''Asia/Jakarta'')::date'; new_clause text := 'OR (OLD.date <> (now() AT TIME ZONE ''Asia/Jakarta'')::date AND NOT OLD.cleaning_ready_requested)';
BEGIN
 SELECT pg_get_functiondef('public.guard_cleaning_confirmation()'::regprocedure) INTO d;
 IF position(old_clause IN d)=0 THEN RAISE EXCEPTION 'Expected cleaning date guard not found'; END IF;
 d:=replace(d,old_clause,new_clause);
 d:=replace(d,'Hanya penanggung jawab dapat mengembalikan pengajuan pembersihan hari ini.','Hanya pemeriksa berwenang dapat mengembalikan pengajuan pembersihan.');
 EXECUTE d;
 SELECT pg_get_functiondef('public.reject_housekeeping_criteria(uuid,uuid[])'::regprocedure) INTO d;
 IF position('OR v_row.date<>(now() AT TIME ZONE ''Asia/Jakarta'')::date' IN d)=0 THEN RAISE EXCEPTION 'Expected rejection date guard not found'; END IF;
 d:=replace(d,'OR v_row.date<>(now() AT TIME ZONE ''Asia/Jakarta'')::date','OR (v_row.date<>(now() AT TIME ZONE ''Asia/Jakarta'')::date AND NOT v_row.cleaning_ready_requested)');
 EXECUTE d;
 SELECT pg_get_functiondef('public.complete_housekeeping_with_criteria(uuid,uuid[])'::regprocedure) INTO d;
 IF position('OR v_row.date<>(now() AT TIME ZONE ''Asia/Jakarta'')::date' IN d)=0 THEN RAISE EXCEPTION 'Expected completion date guard not found'; END IF;
 d:=replace(d,'OR v_row.date<>(now() AT TIME ZONE ''Asia/Jakarta'')::date','OR (v_row.date<>(now() AT TIME ZONE ''Asia/Jakarta'')::date AND NOT v_row.cleaning_ready_requested)');
 EXECUTE d;
END $migration$;