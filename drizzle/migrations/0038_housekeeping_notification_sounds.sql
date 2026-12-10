ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS dirty_room_sound_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS cleaning_confirmation_sound_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS dirty_room_sound_path text,
  ADD COLUMN IF NOT EXISTS cleaning_confirmation_sound_path text,
  ADD COLUMN IF NOT EXISTS dirty_room_sound_name text,
  ADD COLUMN IF NOT EXISTS cleaning_confirmation_sound_name text;

ALTER TABLE public.notification_preferences
  ADD CONSTRAINT notification_preferences_dirty_sound_name_length CHECK (dirty_room_sound_name IS NULL OR char_length(dirty_room_sound_name) <= 255),
  ADD CONSTRAINT notification_preferences_confirmation_sound_name_length CHECK (cleaning_confirmation_sound_name IS NULL OR char_length(cleaning_confirmation_sound_name) <= 255);

CREATE POLICY "Users read own notification sounds"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'notification-sounds' AND (storage.foldername(name))[1] = (select auth.uid())::text);

CREATE POLICY "Users upload own notification sounds"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'notification-sounds' AND (storage.foldername(name))[1] = (select auth.uid())::text);

CREATE POLICY "Users replace own notification sounds"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'notification-sounds' AND (storage.foldername(name))[1] = (select auth.uid())::text)
WITH CHECK (bucket_id = 'notification-sounds' AND (storage.foldername(name))[1] = (select auth.uid())::text);

CREATE POLICY "Users delete own notification sounds"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'notification-sounds' AND (storage.foldername(name))[1] = (select auth.uid())::text);