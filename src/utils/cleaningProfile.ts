import { roundCleaningPoints, type CleaningCriterionSnapshot } from './cleaningPoints';

export interface CleaningHistoryRow {
  id: string;
  room_id: string;
  room_name: string;
  date: string;
  updated_at: string;
  cleaning_started_at: string | null;
  cleaning_points?: number | undefined;
  cleaning_criteria?: CleaningCriterionSnapshot[] | undefined;
}

export type CleaningHistoryRange = 'today' | '7d' | '30d' | 'month' | 'all';

export interface CleaningStats {
  today: number;
  week: number;
  month: number;
  total: number;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'] as const;

function parseDateParts(dateStr: string): [number, number, number] {
  const [year = 1970, month = 1, day = 1] = dateStr.split('-').map(Number);
  return [year, month, day];
}

function toIsoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function jakartaDaysAgo(today: string, days: number): string {
  const [year, month, day] = parseDateParts(today);
  const dt = new Date(Date.UTC(year, month - 1, day));
  dt.setUTCDate(dt.getUTCDate() - days);
  return toIsoDate(dt);
}

export function jakartaWeekStart(today: string): string {
  const [year, month, day] = parseDateParts(today);
  const dt = new Date(Date.UTC(year, month - 1, day));
  const mondayOffset = (dt.getUTCDay() + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - mondayOffset);
  return toIsoDate(dt);
}

export function computeCleaningStats(rows: readonly Pick<CleaningHistoryRow, 'date'>[], today: string): CleaningStats {
  const weekStart = jakartaWeekStart(today);
  const monthStart = `${today.slice(0, 8)}01`;
  let todayCount = 0;
  let weekCount = 0;
  let monthCount = 0;
  for (const row of rows) {
    if (row.date === today) todayCount += 1;
    if (row.date >= weekStart && row.date <= today) weekCount += 1;
    if (row.date >= monthStart && row.date <= today) monthCount += 1;
  }
  return { today: todayCount, week: weekCount, month: monthCount, total: rows.length };
}

export function computeCleaningPointStats(
  rows: readonly Pick<CleaningHistoryRow, 'date' | 'cleaning_points'>[],
  today: string,
): CleaningStats {
  const weekStart = jakartaWeekStart(today);
  const monthStart = `${today.slice(0, 8)}01`;
  let todayPoints = 0;
  let weekPoints = 0;
  let monthPoints = 0;
  let totalPoints = 0;
  for (const row of rows) {
    const pts = Number(row.cleaning_points ?? 0);
    if (!Number.isFinite(pts) || pts <= 0) continue;
    totalPoints += pts;
    if (row.date === today) todayPoints += pts;
    if (row.date >= weekStart && row.date <= today) weekPoints += pts;
    if (row.date >= monthStart && row.date <= today) monthPoints += pts;
  }
  return {
    today: roundCleaningPoints(todayPoints),
    week: roundCleaningPoints(weekPoints),
    month: roundCleaningPoints(monthPoints),
    total: roundCleaningPoints(totalPoints),
  };
}

export function filterCleaningHistory(rows: readonly CleaningHistoryRow[], range: CleaningHistoryRange, today: string): CleaningHistoryRow[] {
  const minDate = range === 'today' ? today
    : range === '7d' ? jakartaDaysAgo(today, 6)
    : range === '30d' ? jakartaDaysAgo(today, 29)
    : range === 'month' ? `${today.slice(0, 8)}01`
    : null;
  return rows
    .filter(row => !minDate || (row.date >= minDate && row.date <= today))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}

export function formatCleaningDate(dateStr: string): string {
  const [year, month, day] = parseDateParts(dateStr);
  const label = SHORT_MONTHS[month - 1] ?? 'Jan';
  return `${String(day).padStart(2, '0')} ${label} ${year}`;
}

export function formatCleaningTime(iso: string | null): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  const formatted = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(parsed);
  return formatted.replace('.', ':');
}

export function formatCleaningCount(count: number): string {
  return new Intl.NumberFormat('id-ID').format(count);
}

export function profileInitials(name: string, email: string): string {
  const source = name.trim() || email.split('@')[0]?.trim() || 'PG';
  const letters = source.replace(/[^a-zA-Z0-9]/g, '');
  return (letters || source).slice(0, 2).toUpperCase();
}

export function profileFirstName(name: string, email: string): string {
  const trimmed = name.trim();
  if (trimmed) return trimmed.split(/\s+/)[0] ?? trimmed;
  const prefix = email.split('@')[0]?.trim();
  return prefix || 'Tim';
}

export function formatRoomLabel(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return 'Kamar';
  return /^kamar\b/i.test(trimmed) ? trimmed : `Kamar ${trimmed}`;
}