ALTER TABLE public.room_daily_status
  ADD COLUMN IF NOT EXISTS cleaning_rejected_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cleaning_confirmed_name text;

CREATE OR REPLACE FUNCTION public.track_cleaning_review()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_name text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.cleaning_rejected_count := 0;
  ELSIF NEW.status = 'Kotor' AND OLD.status IS DISTINCT FROM 'Kotor' THEN
    -- A new cleaning starts: earlier inspections no longer belong to it.
    NEW.cleaning_rejected_count := 0;
    NEW.cleaning_confirmed_name := NULL;
  ELSIF NEW.cleaning_rejected_at IS NOT NULL AND NEW.cleaning_rejected_at IS DISTINCT FROM OLD.cleaning_rejected_at THEN
    NEW.cleaning_rejected_count := OLD.cleaning_rejected_count + 1;
    NEW.cleaning_confirmed_name := OLD.cleaning_confirmed_name;
  ELSE
    NEW.cleaning_rejected_count := OLD.cleaning_rejected_count;
    IF NEW.cleaning_confirmed_by IS NOT DISTINCT FROM OLD.cleaning_confirmed_by OR NEW.cleaning_confirmed_by IS NULL THEN
      -- Kept when the confirming account is deleted.
      NEW.cleaning_confirmed_name := OLD.cleaning_confirmed_name;
    END IF;
  END IF;

  IF NEW.cleaning_confirmed_by IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.cleaning_confirmed_by IS DISTINCT FROM OLD.cleaning_confirmed_by OR NEW.cleaning_confirmed_name IS NULL) THEN
    SELECT NULLIF(btrim(name), '') INTO v_name FROM public.profiles WHERE id = NEW.cleaning_confirmed_by;
    NEW.cleaning_confirmed_name := v_name;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.track_cleaning_review() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS track_cleaning_review ON public.room_daily_status;
CREATE TRIGGER track_cleaning_review BEFORE INSERT OR UPDATE ON public.room_daily_status
  FOR EACH ROW EXECUTE FUNCTION public.track_cleaning_review();

ALTER TABLE public.room_daily_status DISABLE TRIGGER USER;
UPDATE public.room_daily_status s SET cleaning_confirmed_name = NULLIF(btrim(p.name), '')
  FROM public.profiles p WHERE p.id = s.cleaning_confirmed_by AND s.cleaning_confirmed_name IS NULL;
ALTER TABLE public.room_daily_status ENABLE TRIGGER USER;