import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { playHousekeepingSound } from '@/lib/housekeepingSoundPlayer';
import type { HousekeepingStatus } from '@/utils/housekeeping';
import {
  housekeepingSoundForChange,
  housekeepingSoundsForRefresh,
  isHousekeepingSoundEnabled,
  type HousekeepingSoundKind,
  type HousekeepingSoundPreferences,
} from '@/utils/housekeepingNotifications';

// Shared by every screen in this tab so one room change never sounds twice.
const playedKeys = new Set<string>();
let autoplayWarned = false;

function alertSound(row: HousekeepingStatus, kind: HousekeepingSoundKind, preferences: HousekeepingSoundPreferences) {
  if (!isHousekeepingSoundEnabled(preferences, kind)) return;
  const key = `${row.id}:${row.updated_at}:${kind}`;
  if (playedKeys.has(key)) return;
  playedKeys.add(key);
  if (playedKeys.size > 200) playedKeys.delete(playedKeys.values().next().value ?? '');
  void playHousekeepingSound(kind, preferences).catch(error => {
    console.error('Housekeeping notification sound failed', error);
    if (!autoplayWarned) {
      autoplayWarned = true;
      toast.error('Browser menahan suara otomatis. Buka pengaturan notifikasi lalu klik Coba Suara untuk mengaktifkannya.');
    }
  });
}

type Options = {
  /** Current room statuses; undefined while loading or when sounds are off for this view. */
  rows: HousekeepingStatus[] | undefined;
  /** Changes whenever the rows belong to another outlet, user or day; the first read of a scope is silent. */
  scope: string;
  today: string;
  reviewer: boolean;
  preferences: HousekeepingSoundPreferences;
};

/**
 * Plays the dirty-room and confirmation sounds for live changes and for changes found by a
 * later refresh (missed while the app was in the background). Returns the realtime handler.
 */
export function useHousekeepingSoundAlerts({ rows, scope, today, reviewer, preferences }: Options) {
  const latest = useRef({ rows, today, reviewer, preferences });
  latest.current = { rows, today, reviewer, preferences };
  const baseline = useRef<{ scope: string; rows: HousekeepingStatus[] } | null>(null);

  useEffect(() => {
    if (!rows) return;
    const previous = baseline.current;
    baseline.current = { scope, rows };
    if (!previous || previous.scope !== scope) return;
    for (const { row, kind } of housekeepingSoundsForRefresh(previous.rows, rows, today, reviewer)) alertSound(row, kind, preferences);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, scope]);

  return ({ next }: { next: HousekeepingStatus }) => {
    const current = latest.current;
    if (!current.rows) return;
    const kind = housekeepingSoundForChange(current.rows, next, current.today, current.reviewer);
    if (kind) alertSound(next, kind, current.preferences);
  };
}
