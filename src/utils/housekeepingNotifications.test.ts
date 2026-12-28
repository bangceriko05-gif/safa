import { describe, expect, test } from 'bun:test';
import { housekeepingSoundForChange, housekeepingSoundsForRefresh, isHousekeepingSoundEnabled, validateNotificationSound, DEFAULT_HOUSEKEEPING_SOUND_PREFERENCES } from './housekeepingNotifications';
import type { HousekeepingStatus } from './housekeeping';

const dirty: HousekeepingStatus = {
  id: 'status-1', room_id: 'room-1', date: '2026-12-10', status: 'Kotor', updated_at: '2026-12-10T01:00:00Z', updated_by: null,
  cleaning_started_at: null, cleaning_started_by: null, cleaning_submitted_at: null, cleaning_submitted_by: null,
};

describe('Housekeeping sound events', () => {
  test('a newly dirty room selects the dirty-room sound', () => {
    expect(housekeepingSoundForChange([], dirty, dirty.date, false)).toBe('dirty');
  });
  test('an unchanged dirty-room update does not repeat the sound', () => {
    expect(housekeepingSoundForChange([dirty], { ...dirty, updated_at: '2026-12-10T01:01:00Z' }, dirty.date, false)).toBeNull();
  });
  test('starting cleaning does not produce another dirty-room sound', () => {
    expect(housekeepingSoundForChange([dirty], { ...dirty, cleaning_started_at: '2026-12-10T01:02:00Z' }, dirty.date, false)).toBeNull();
  });
  test('a new submission selects confirmation for a reviewer', () => {
    const processing = { ...dirty, cleaning_started_at: '2026-12-10T01:02:00Z' };
    const submitted = { ...processing, cleaning_submitted_at: '2026-12-10T01:10:00Z' };
    expect(housekeepingSoundForChange([processing], submitted, dirty.date, true)).toBe('confirmation');
  });
  test('a delayed confirmation event still plays after the action refetch wins the race', () => {
    const submitted = { ...dirty, cleaning_started_at: '2026-12-10T01:02:00Z', cleaning_submitted_at: '2026-12-10T01:10:00Z' };
    expect(housekeepingSoundForChange([submitted], submitted, dirty.date, true)).toBe('confirmation');
  });
  test('a new submission is silent for a regular user', () => {
    const processing = { ...dirty, cleaning_started_at: '2026-12-10T01:02:00Z' };
    const submitted = { ...processing, cleaning_submitted_at: '2026-12-10T01:10:00Z' };
    expect(housekeepingSoundForChange([processing], submitted, dirty.date, false)).toBeNull();
  });
  test('historical and ready-room changes are silent', () => {
    expect(housekeepingSoundForChange([], dirty, '2026-12-11', true)).toBeNull();
    expect(housekeepingSoundForChange([], { ...dirty, status: 'Aktif' }, dirty.date, true)).toBeNull();
  });
  test('each notification has an independent on/off preference', () => {
    const preferences = { ...DEFAULT_HOUSEKEEPING_SOUND_PREFERENCES, dirty_room_sound_enabled: false, cleaning_confirmation_sound_enabled: true };
    expect(isHousekeepingSoundEnabled(preferences, 'dirty')).toBe(false);
    expect(isHousekeepingSoundEnabled(preferences, 'confirmation')).toBe(true);
  });
});

describe('Notification audio validation', () => {
  test('accepts an MP3 up to 5 MB', () => {
    expect(validateNotificationSound({ name: 'kamar.mp3', size: 5 * 1024 * 1024, type: 'audio/mpeg' })).toBeNull();
  });
  test('rejects audio above 5 MB', () => {
    expect(validateNotificationSound({ name: 'kamar.mp3', size: 5 * 1024 * 1024 + 1, type: 'audio/mpeg' })).toContain('maksimal 5 MB');
  });
  test('rejects non-audio files', () => {
    expect(validateNotificationSound({ name: 'kamar.pdf', size: 1000, type: 'application/pdf' })).toContain('Format audio');
  });
});

test('past-date dashboard Ready submission notifies reviewers', () => {
 const request = { ...dirty, cleaning_ready_requested: true, cleaning_submitted_at: '2026-12-14T01:00:00Z' };
 expect(housekeepingSoundForChange([], request, '2026-12-14', true)).toBe('confirmation');
 expect(housekeepingSoundForChange([], request, '2026-12-14', false)).toBeNull();
});

describe('Sounds for changes found by a refresh', () => {
  const clean = { ...dirty, status: 'Aktif' };
  test('a room that became dirty while the app was in the background sounds once', () => {
    const next = { ...dirty, updated_at: '2026-12-10T02:00:00Z' };
    expect(housekeepingSoundsForRefresh([clean], [next], dirty.date, false).map(item => item.kind)).toEqual(['dirty']);
    expect(housekeepingSoundsForRefresh([], [next], dirty.date, false).map(item => item.kind)).toEqual(['dirty']);
  });
  test('rooms unchanged since the previous read stay silent', () => {
    const submitted = { ...dirty, cleaning_started_at: '2026-12-10T01:02:00Z', cleaning_submitted_at: '2026-12-10T01:10:00Z' };
    expect(housekeepingSoundsForRefresh([dirty, { ...submitted, id: 'status-2', room_id: 'room-2' }], [dirty, { ...submitted, id: 'status-2', room_id: 'room-2' }], dirty.date, true)).toEqual([]);
  });
  test('a missed submission sounds for a reviewer only', () => {
    const submitted = { ...dirty, updated_at: '2026-12-10T01:10:00Z', cleaning_submitted_at: '2026-12-10T01:10:00Z' };
    expect(housekeepingSoundsForRefresh([dirty], [submitted], dirty.date, true).map(item => item.kind)).toEqual(['confirmation']);
    expect(housekeepingSoundsForRefresh([dirty], [submitted], dirty.date, false)).toEqual([]);
  });
});
