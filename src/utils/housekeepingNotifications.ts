import dirtyRoomAudio from '@/assets/ada-kamar-kotor.mp3.asset.json';
import confirmationAudio from '@/assets/konfirmasi-make-up-room.mp3.asset.json';
import type { HousekeepingStatus } from '@/utils/housekeeping';

export type HousekeepingSoundKind = 'dirty' | 'confirmation';

export interface HousekeepingSoundPreferences {
  dirty_room_sound_enabled: boolean;
  cleaning_confirmation_sound_enabled: boolean;
  dirty_room_sound_path: string | null;
  cleaning_confirmation_sound_path: string | null;
  dirty_room_sound_name: string | null;
  cleaning_confirmation_sound_name: string | null;
}

export const DEFAULT_HOUSEKEEPING_SOUND_PREFERENCES: HousekeepingSoundPreferences = {
  dirty_room_sound_enabled: true,
  cleaning_confirmation_sound_enabled: true,
  dirty_room_sound_path: null,
  cleaning_confirmation_sound_path: null,
  dirty_room_sound_name: null,
  cleaning_confirmation_sound_name: null,
};

export const DEFAULT_HOUSEKEEPING_SOUND_URLS: Record<HousekeepingSoundKind, string> = {
  dirty: dirtyRoomAudio.url,
  confirmation: confirmationAudio.url,
};

export const DEFAULT_HOUSEKEEPING_SOUND_NAMES: Record<HousekeepingSoundKind, string> = {
  dirty: 'Ada kamar kotor (bawaan)',
  confirmation: 'Konfirmasi make up room (bawaan)',
};

export function isHousekeepingSoundEnabled(preferences: HousekeepingSoundPreferences, kind: HousekeepingSoundKind): boolean {
  return kind === 'dirty' ? preferences.dirty_room_sound_enabled : preferences.cleaning_confirmation_sound_enabled;
}

/** Only actual realtime transitions call this; initial reads and focus catch-ups never produce a sound. */
export function housekeepingSoundForChange(
  previousRows: readonly HousekeepingStatus[],
  next: HousekeepingStatus,
  today: string,
  reviewer: boolean,
): HousekeepingSoundKind | null {
  if ((next.date !== today && !next.cleaning_ready_requested) || next.status !== 'Kotor') return null;
  const previous = previousRows.find(row => row.room_id === next.room_id);

  if (next.cleaning_submitted_at) {
    // The action's own refetch can win the race with realtime. The caller deduplicates
    // by status id + updated_at, so a delayed event still plays exactly once.
    if (reviewer) return 'confirmation';
    return null;
  }

  if (next.cleaning_started_at) return null;
  const becameDirty = !previous || previous.status !== 'Kotor' || Boolean(previous.cleaning_started_at) || Boolean(previous.cleaning_submitted_at);
  return becameDirty ? 'dirty' : null;
}

export const NOTIFICATION_SOUND_MAX_BYTES = 5 * 1024 * 1024;
const ACCEPTED_SOUND_TYPES = new Set(['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/mp4', 'audio/x-m4a', 'audio/aac']);
const ACCEPTED_SOUND_EXTENSIONS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'aac']);

export function notificationSoundExtension(filename: string): string {
  return filename.toLowerCase().split('.').pop() ?? '';
}

export function validateNotificationSound(file: { name: string; size: number; type: string }): string | null {
  if (!file.size) return 'File audio kosong. Pilih rekaman lain.';
  if (file.size > NOTIFICATION_SOUND_MAX_BYTES) return 'Ukuran audio maksimal 5 MB. Pilih file yang lebih kecil.';
  const extension = notificationSoundExtension(file.name);
  if (!ACCEPTED_SOUND_EXTENSIONS.has(extension) || (file.type && !ACCEPTED_SOUND_TYPES.has(file.type))) {
    return 'Format audio belum didukung. Gunakan MP3, WAV, OGG, M4A, atau AAC.';
  }
  return null;
}

/**
 * Sounds for changes found by a refresh (for example after the app returns to the screen and
 * realtime events were missed). Only rows that are new or changed since the previous read count.
 */
export function housekeepingSoundsForRefresh(
  previousRows: readonly HousekeepingStatus[],
  nextRows: readonly HousekeepingStatus[],
  today: string,
  reviewer: boolean,
): { row: HousekeepingStatus; kind: HousekeepingSoundKind }[] {
  const seen = new Map(previousRows.map(row => [row.id, row.updated_at]));
  return nextRows.flatMap(row => {
    if (seen.get(row.id) === row.updated_at) return [];
    const kind = housekeepingSoundForChange(previousRows, row, today, reviewer);
    return kind ? [{ row, kind }] : [];
  });
}
