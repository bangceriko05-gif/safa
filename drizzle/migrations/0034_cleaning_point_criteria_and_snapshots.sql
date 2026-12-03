CREATE TABLE public.cleaning_point_criteria (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  name text NOT NULL,
  points numeric(10,2) NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cleaning_point_criteria_name_check CHECK (length(btrim(name)) > 0 AND length(btrim(name)) <= 100),
  CONSTRAINT cleaning_point_criteria_points_check CHECK (points > 0 AND points <= 100000)
);

CREATE INDEX cleaning_point_criteria_store_idx
  ON public.cleaning_point_criteria (store_id, sort_order, created_at);

CREATE TRIGGER update_cleaning_point_criteria_updated_at
  BEFORE UPDATE ON public.cleaning_point_criteria
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

GRANT SELECT, INSERT, UPDATE, DELETE ON public.cleaning_point_criteria TO authenticated;
GRANT ALL ON public.cleaning_point_criteria TO service_role;

ALTER TABLE public.cleaning_point_criteria ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Store users can view cleaning point criteria"
  ON public.cleaning_point_criteria
  FOR SELECT
  TO authenticated
  USING (
    store_id = ANY (COALESCE((SELECT public.accessible_store_ids((SELECT auth.uid()))), '{}'::uuid[]))
  );

CREATE POLICY "Admins and leaders can insert cleaning point criteria"
  ON public.cleaning_point_criteria
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT public.is_super_admin((SELECT auth.uid())))
    OR (
      (SELECT public.has_any_role((SELECT auth.uid()), ARRAY['admin'::public.app_role, 'leader'::public.app_role]))
      AND store_id = ANY (COALESCE((SELECT public.accessible_store_ids((SELECT auth.uid()))), '{}'::uuid[]))
    )
  );

CREATE POLICY "Admins and leaders can update cleaning point criteria"
  ON public.cleaning_point_criteria
  FOR UPDATE
  TO authenticated
  USING (
    (SELECT public.is_super_admin((SELECT auth.uid())))
    OR (
      (SELECT public.has_any_role((SELECT auth.uid()), ARRAY['admin'::public.app_role, 'leader'::public.app_role]))
      AND store_id = ANY (COALESCE((SELECT public.accessible_store_ids((SELECT auth.uid()))), '{}'::uuid[]))
    )
  )
  WITH CHECK (
    (SELECT public.is_super_admin((SELECT auth.uid())))
    OR (
      (SELECT public.has_any_role((SELECT auth.uid()), ARRAY['admin'::public.app_role, 'leader'::public.app_role]))
      AND store_id = ANY (COALESCE((SELECT public.accessible_store_ids((SELECT auth.uid()))), '{}'::uuid[]))
    )
  );

CREATE POLICY "Admins and leaders can delete cleaning point criteria"
  ON public.cleaning_point_criteria
  FOR DELETE
  TO authenticated
  USING (
    (SELECT public.is_super_admin((SELECT auth.uid())))
    OR (
      (SELECT public.has_any_role((SELECT auth.uid()), ARRAY['admin'::public.app_role, 'leader'::public.app_role]))
      AND store_id = ANY (COALESCE((SELECT public.accessible_store_ids((SELECT auth.uid()))), '{}'::uuid[]))
    )
  );

ALTER TABLE public.room_daily_status
  ADD COLUMN IF NOT EXISTS cleaning_points numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cleaning_criteria jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE OR REPLACE FUNCTION public.reset_room_cleaning_progress()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'Kotor' AND OLD.status IS DISTINCT FROM 'Kotor' THEN
    NEW.cleaning_started_at := NULL;
    NEW.cleaning_started_by := NULL;
    NEW.cleaning_points := 0;
    NEW.cleaning_criteria := '[]'::jsonb;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_housekeeping_with_criteria(
  p_status_id uuid,
  p_criteria_ids uuid[] DEFAULT NULL
)
RETURNS numeric
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_row public.room_daily_status%ROWTYPE;
  v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  v_store_id uuid;
  v_points numeric(10,2) := 0;
  v_criteria jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_row
  FROM public.room_daily_status
  WHERE id = p_status_id
  FOR UPDATE;

  IF NOT FOUND OR v_row.status <> 'Kotor' OR v_row.date <> v_today THEN
    RAISE EXCEPTION 'Room no longer dirty today';
  END IF;

  IF v_row.cleaning_started_at IS NULL THEN
    RAISE EXCEPTION 'Cleaning not started';
  END IF;

  SELECT store_id INTO v_store_id
  FROM public.rooms
  WHERE id = v_row.room_id;

  IF v_store_id IS NOT NULL THEN
    IF p_criteria_ids IS NULL THEN
      SELECT
        COALESCE(ROUND(SUM(c.points), 2), 0),
        COALESCE(
          jsonb_agg(
            jsonb_build_object('id', c.id, 'name', c.name, 'points', c.points)
            ORDER BY c.sort_order, c.created_at, c.id
          ),
          '[]'::jsonb
        )
      INTO v_points, v_criteria
      FROM public.cleaning_point_criteria c
      WHERE c.store_id = v_store_id;
    ELSE
      SELECT
        COALESCE(ROUND(SUM(c.points), 2), 0),
        COALESCE(
          jsonb_agg(
            jsonb_build_object('id', c.id, 'name', c.name, 'points', c.points)
            ORDER BY c.sort_order, c.created_at, c.id
          ),
          '[]'::jsonb
        )
      INTO v_points, v_criteria
      FROM public.cleaning_point_criteria c
      WHERE c.store_id = v_store_id
        AND c.id = ANY (p_criteria_ids);
    END IF;
  END IF;

  UPDATE public.room_daily_status
  SET
    status = 'Aktif',
    updated_at = now(),
    updated_by = auth.uid(),
    cleaning_points = v_points,
    cleaning_criteria = v_criteria
  WHERE id = p_status_id;

  RETURN v_points;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_housekeeping_with_criteria(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_housekeeping_with_criteria(uuid, uuid[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.housekeeping_action(p_status_id uuid, p_action text)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'public'
AS $$
DECLARE
  v_row public.room_daily_status%ROWTYPE;
  v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_action = 'start' THEN
    SELECT * INTO v_row
    FROM public.room_daily_status
    WHERE id = p_status_id
    FOR UPDATE;

    IF NOT FOUND OR v_row.status <> 'Kotor' OR v_row.date <> v_today THEN
      RAISE EXCEPTION 'Room no longer dirty today';
    END IF;

    IF v_row.cleaning_started_at IS NOT NULL THEN
      RAISE EXCEPTION 'Cleaning already started';
    END IF;

    UPDATE public.room_daily_status
    SET cleaning_started_at = now(), cleaning_started_by = auth.uid()
    WHERE id = p_status_id;
  ELSIF p_action = 'complete' THEN
    PERFORM public.complete_housekeeping_with_criteria(p_status_id, NULL);
  ELSE
    RAISE EXCEPTION 'Invalid cleaning action';
  END IF;
END;
$$;