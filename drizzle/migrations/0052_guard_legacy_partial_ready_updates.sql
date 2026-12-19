DO $$ DECLARE d text; BEGIN SELECT pg_get_functiondef('public.guard_cleaning_work_items()'::regprocedure) INTO d;
 d:=replace(d,E'BEGIN\n', E'BEGIN\n IF TG_OP=\'UPDATE\' AND OLD.status=\'Kotor\' AND NEW.status=\'Aktif\' AND OLD.cleaning_submitted_at IS NOT NULL AND NEW.cleaning_work_items=\'[]\'::jsonb THEN RAISE EXCEPTION \'Konfirmasi kriteria melalui tindakan pembersihan resmi.\'; END IF;\n');
 EXECUTE d;
END $$;