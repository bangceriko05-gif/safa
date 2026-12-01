import { describe, expect, test } from 'bun:test';
import {
  computeCleaningStats,
  filterCleaningHistory,
  formatCleaningCount,
  formatCleaningDate,
  formatCleaningTime,
  formatRoomLabel,
  jakartaDaysAgo,
  jakartaWeekStart,
  profileFirstName,
  profileInitials,
  type CleaningHistoryRow,
} from './cleaningProfile';

const makeRow = (id: string, date: string, updated_at: string, cleaning_started_at: string | null = null): CleaningHistoryRow => ({
  id,
  room_id: `room-${id}`,
  room_name: id,
  date,
  updated_at,
  cleaning_started_at,
});

describe('Cleaning profile statistics and history', () => {
  test('computes Hari Ini, Minggu Ini (from Monday WIB), Bulan Ini, and Total Keseluruhan', () => {
    const today = '2026-12-01'; // Tuesday
    const rows = [
      makeRow('301', '2026-12-01', '2026-12-01T06:18:00Z'), // today + this week + this month
      makeRow('302', '2026-12-01', '2026-12-01T06:36:00Z'), // today + this week + this month
      makeRow('305', '2026-11-30', '2026-11-30T08:00:00Z'), // Monday (this week, previous month)
      makeRow('310', '2026-11-29', '2026-11-29T08:00:00Z'), // Sunday (previous week)
      makeRow('311', '2026-10-15', '2026-10-15T08:00:00Z'), // older than 30 days
    ];
    expect(jakartaWeekStart(today)).toBe('2026-11-30');
    expect(computeCleaningStats(rows, today)).toEqual({ today: 2, week: 3, month: 2, total: 5 });
  });

  test('filters cleaning history by selected period and sorts newest first', () => {
    const today = '2026-12-01';
    const rows = [
      makeRow('old', '2026-10-20', '2026-10-20T05:00:00Z'),
      makeRow('within-30', '2026-11-02', '2026-11-02T05:00:00Z'),
      makeRow('within-7', '2026-11-26', '2026-11-26T05:00:00Z'),
      makeRow('today-early', '2026-12-01', '2026-12-01T06:18:00Z'),
      makeRow('today-late', '2026-12-01', '2026-12-01T07:34:00Z'),
    ];
    expect(jakartaDaysAgo(today, 29)).toBe('2026-11-02');
    expect(filterCleaningHistory(rows, 'today', today).map(r => r.id)).toEqual(['today-late', 'today-early']);
    expect(filterCleaningHistory(rows, '7d', today).map(r => r.id)).toEqual(['today-late', 'today-early', 'within-7']);
    expect(filterCleaningHistory(rows, '30d', today).map(r => r.id)).toEqual(['today-late', 'today-early', 'within-7', 'within-30']);
    expect(filterCleaningHistory(rows, 'all', today).map(r => r.id)).toEqual(['today-late', 'today-early', 'within-7', 'within-30', 'old']);
  });

  test('formats WIB date, start/end times, counts, initials, first name, and room label', () => {
    expect(formatCleaningDate('2026-12-01')).toBe('01 Des 2026');
    expect(formatCleaningTime('2026-12-01T06:05:00Z')).toBe('13:05');
    expect(formatCleaningTime(null)).toBe('—');
    expect(formatCleaningCount(1248)).toBe('1.248');
    expect(profileInitials('Raka Pratama', 'raka@anka.id')).toBe('RA');
    expect(profileFirstName('Raka Pratama', 'raka@anka.id')).toBe('Raka');
    expect(formatRoomLabel('301')).toBe('Kamar 301');
    expect(formatRoomLabel('Kamar 301')).toBe('Kamar 301');
  });
});