import { supabase } from '@/integrations/supabase/client';
import { DEFAULT_HOUSEKEEPING_SOUND_URLS, type HousekeepingSoundKind, type HousekeepingSoundPreferences } from '@/utils/housekeepingNotifications';

const activeAudio = new Map<HousekeepingSoundKind, HTMLAudioElement>();

async function soundUrl(kind: HousekeepingSoundKind, preferences: HousekeepingSoundPreferences): Promise<string> {
  const path = kind === 'dirty' ? preferences.dirty_room_sound_path : preferences.cleaning_confirmation_sound_path;
  if (!path) return DEFAULT_HOUSEKEEPING_SOUND_URLS[kind];
  const { data, error } = await supabase.storage.from('notification-sounds').createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) throw error ?? new Error('Signed audio URL unavailable');
  return data.signedUrl;
}

export async function playHousekeepingSound(
  kind: HousekeepingSoundKind,
  preferences: HousekeepingSoundPreferences,
  previewFile?: File,
): Promise<void> {
  const temporaryUrl = previewFile ? URL.createObjectURL(previewFile) : null;
  const url = temporaryUrl ?? await soundUrl(kind, preferences);
  activeAudio.get(kind)?.pause();
  const audio = new Audio(url);
  audio.preload = 'auto';
  activeAudio.set(kind, audio);
  if (temporaryUrl) audio.addEventListener('ended', () => URL.revokeObjectURL(temporaryUrl), { once: true });
  try {
    await audio.play();
  } catch (error) {
    if (temporaryUrl) URL.revokeObjectURL(temporaryUrl);
    throw error;
  }
}
