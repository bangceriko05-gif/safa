ALTER TABLE public.room_daily_status
  ADD COLUMN IF NOT EXISTS updated_by_name text,
  ADD COLUMN IF NOT EXISTS changed_by_name text;

COMMENT ON COLUMN public.room_daily_status.updated_by_name IS 'Name of the cleaner in updated_by, kept after that account is deleted';
COMMENT ON COLUMN public.room_daily_status.changed_by_name IS 'Name of the signed-in user who last changed the status';

CREATE OR REPLACE FUNCTION public.stamp_room_status_actor()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_name text;
BEGIN
  -- A signed-in user re-saving an already Ready room (booking cancelled) must not erase or replace the cleaner.
  IF TG_OP = 'UPDATE' AND v_uid IS NOT NULL AND OLD.status = 'Aktif' AND NEW.status = 'Aktif'
     AND OLD.updated_by IS NOT NULL AND NEW.updated_by IS DISTINCT FROM OLD.updated_by THEN
    NEW.updated_by := OLD.updated_by;
    NEW.updated_at := OLD.updated_at;
  END IF;

  IF NEW.updated_by IS NOT NULL THEN
    IF TG_OP = 'INSERT' OR NEW.updated_by IS DISTINCT FROM OLD.updated_by OR NEW.updated_by_name IS NULL THEN
      SELECT NULLIF(btrim(name), '') INTO v_name FROM public.profiles WHERE id = NEW.updated_by;
      NEW.updated_by_name := COALESCE(v_name, NEW.updated_by_name);
    END IF;
  ELSIF v_uid IS NOT NULL THEN
    -- Written by a user without a cleaner (cancellation release): no cleaner name.
    NEW.updated_by_name := NULL;
  END IF;
  -- A server-side removal of updated_by (account deletion) keeps the saved name.

  IF v_uid IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status OR NEW.updated_by IS DISTINCT FROM OLD.updated_by OR NEW.changed_by_name IS NULL) THEN
    SELECT NULLIF(btrim(name), '') INTO v_name FROM public.profiles WHERE id = v_uid;
    NEW.changed_by_name := COALESCE(v_name, NEW.changed_by_name);
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.stamp_room_status_actor() FROM public, anon, authenticated;

ALTER TABLE public.room_daily_status DISABLE TRIGGER USER;

UPDATE public.room_daily_status
SET updated_by = cleaning_started_by
WHERE updated_by IS NULL AND status = 'Aktif' AND cleaning_confirmed_at IS NOT NULL
  AND cleaning_started_by IS NOT NULL AND cleaning_points > 0;

UPDATE public.room_daily_status s
SET updated_by_name = NULLIF(btrim(p.name), '')
FROM public.profiles p
WHERE p.id = s.updated_by AND s.updated_by_name IS NULL;

ALTER TABLE public.room_daily_status ENABLE TRIGGER USER;

DROP TRIGGER IF EXISTS stamp_room_status_actor ON public.room_daily_status;
CREATE TRIGGER stamp_room_status_actor
BEFORE INSERT OR UPDATE ON public.room_daily_status
FOR EACH ROW EXECUTE FUNCTION public.stamp_room_status_actor();