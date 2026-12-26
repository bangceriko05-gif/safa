CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE TABLE public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth_key text NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_subscriptions_user_id_idx ON public.push_subscriptions (user_id);
GRANT SELECT, DELETE ON public.push_subscriptions TO authenticated;
GRANT ALL ON public.push_subscriptions TO service_role;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read own push subscriptions" ON public.push_subscriptions
  FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
CREATE POLICY "Users delete own push subscriptions" ON public.push_subscriptions
  FOR DELETE TO authenticated USING (user_id = (select auth.uid()));

CREATE OR REPLACE FUNCTION public.is_allowed_push_endpoint(p_endpoint text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT p_endpoint IS NOT NULL AND length(p_endpoint) <= 2048 AND p_endpoint ~* '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/[^[:space:]]+$';
$$;

CREATE OR REPLACE FUNCTION public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sesi Anda sudah berakhir.'; END IF;
  IF NOT public.is_allowed_push_endpoint(p_endpoint)
     OR p_p256dh IS NULL OR length(p_p256dh) NOT BETWEEN 40 AND 200 OR p_p256dh !~ '^[A-Za-z0-9_-]+=*$'
     OR p_auth IS NULL OR length(p_auth) NOT BETWEEN 8 AND 100 OR p_auth !~ '^[A-Za-z0-9_-]+=*$' THEN
    RAISE EXCEPTION 'Perangkat ini belum didukung untuk notifikasi.';
  END IF;
  INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth_key, user_agent)
  VALUES (v_user, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  ON CONFLICT (endpoint) DO UPDATE
    SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth_key = EXCLUDED.auth_key,
        user_agent = EXCLUDED.user_agent, updated_at = now();
  DELETE FROM public.push_subscriptions
  WHERE user_id = v_user AND id NOT IN (
    SELECT id FROM public.push_subscriptions WHERE user_id = v_user ORDER BY updated_at DESC, id LIMIT 10);
END $$;
REVOKE ALL ON FUNCTION public.save_push_subscription(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_push_subscription(text, text, text, text) TO authenticated, service_role;

CREATE TABLE public.push_dispatch_config (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  token text NOT NULL DEFAULT encode(extensions.gen_random_bytes(32), 'hex'),
  function_url text NOT NULL
);
GRANT ALL ON public.push_dispatch_config TO service_role;
ALTER TABLE public.push_dispatch_config ENABLE ROW LEVEL SECURITY;
INSERT INTO public.push_dispatch_config (function_url)
VALUES ('https://tfsifdppgzypxjdzfkjn.supabase.co/functions/v1/push-notify');

CREATE OR REPLACE FUNCTION public.notify_housekeeping_push()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_kind text;
  v_cfg record;
  v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  v_new_pending int := 0; v_old_pending int := 0;
  v_new_rejected int := 0; v_old_rejected int := 0;
  v_new_confirmed int := 0; v_old_confirmed int := 0;
BEGIN
  BEGIN
    IF NEW.status <> 'Kotor' THEN RETURN NEW; END IF;
    IF NEW.date <> v_today AND NOT COALESCE(NEW.cleaning_ready_requested, false) THEN RETURN NEW; END IF;

    SELECT count(*) FILTER (WHERE e->>'state' = 'pending'), count(*) FILTER (WHERE e->>'state' = 'rejected'), count(*) FILTER (WHERE e->>'state' = 'confirmed')
      INTO v_new_pending, v_new_rejected, v_new_confirmed
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(NEW.cleaning_work_items) = 'array' THEN NEW.cleaning_work_items ELSE '[]'::jsonb END) e;
    IF TG_OP = 'UPDATE' THEN
      SELECT count(*) FILTER (WHERE e->>'state' = 'pending'), count(*) FILTER (WHERE e->>'state' = 'rejected'), count(*) FILTER (WHERE e->>'state' = 'confirmed')
        INTO v_old_pending, v_old_rejected, v_old_confirmed
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(OLD.cleaning_work_items) = 'array' THEN OLD.cleaning_work_items ELSE '[]'::jsonb END) e;
    END IF;

    IF TG_OP = 'INSERT' THEN
      IF NEW.cleaning_submitted_at IS NOT NULL OR v_new_pending > 0 THEN v_kind := 'confirmation';
      ELSIF NEW.cleaning_started_at IS NULL THEN v_kind := 'dirty';
      END IF;
    ELSIF (NEW.cleaning_submitted_at IS NOT NULL AND OLD.cleaning_submitted_at IS DISTINCT FROM NEW.cleaning_submitted_at)
       OR v_new_pending > v_old_pending THEN
      v_kind := 'confirmation';
    ELSIF v_new_rejected > v_old_rejected THEN
      v_kind := 'dirty';
    ELSIF NEW.cleaning_submitted_at IS NULL AND NEW.cleaning_started_at IS NULL AND v_new_pending = 0
       AND v_new_confirmed <= v_old_confirmed
       AND (OLD.status <> 'Kotor' OR OLD.cleaning_started_at IS NOT NULL OR OLD.cleaning_submitted_at IS NOT NULL) THEN
      v_kind := 'dirty';
    END IF;
    IF v_kind IS NULL THEN RETURN NEW; END IF;

    SELECT token, function_url INTO v_cfg FROM public.push_dispatch_config WHERE id;
    IF NOT FOUND THEN RETURN NEW; END IF;
    PERFORM net.http_post(
      url := v_cfg.function_url,
      body := jsonb_build_object('status_id', NEW.id, 'kind', v_kind, 'actor_id', auth.uid()),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-token', v_cfg.token),
      timeout_milliseconds := 10000
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'housekeeping push skipped: %', SQLERRM;
  END;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.notify_housekeeping_push() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER zzz_notify_housekeeping_push
AFTER INSERT OR UPDATE ON public.room_daily_status
FOR EACH ROW EXECUTE FUNCTION public.notify_housekeeping_push();