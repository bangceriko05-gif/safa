export interface HousekeepingStatus {
  id: string;
  room_id: string;
  date: string;
  status: string;
  updated_at: string;
  updated_by: string | null;
  cleaning_started_at: string | null;
  cleaning_started_by: string | null;
  cleaning_submitted_at?: string | null | undefined;
  cleaning_submitted_by?: string | null | undefined;
  cleaning_confirmed_at?: string | null | undefined;
  cleaning_confirmed_by?: string | null | undefined;
  cleaning_confirmed_name?: string | null | undefined;
  cleaning_ready_requested?: boolean | undefined;
  cleaning_criteria?: unknown;
  cleaning_work_items?: unknown;
  cleaning_required_criteria?: unknown;
  cleaning_rework_criteria?: unknown;
  cleaning_rejected_at?: string | null | undefined;
  cleaning_rejected_by?: string | null | undefined;
  cleaning_rejected_name?: string | null | undefined;
}

export type CleaningStage = 'dirty' | 'process' | 'confirmation' | 'done';

export function canConfirmCleaning(roles: readonly string[], superAdmin = false): boolean {
  return superAdmin || roles.some(role => ['admin', 'leader', 'akuntan', 'owner'].includes(role));
}

export function cleaningTabStage(stage: CleaningStage, reviewer: boolean): CleaningStage {
  if (reviewer && stage === 'process') return 'dirty';
  if (!reviewer && stage === 'confirmation') return 'process';
  return stage;
}

export const initialCleaningCriteria = (): string[] => [];

export function canRejectCleaning(task: HousekeepingStatus & { stage: CleaningStage }, today: string, reviewer: boolean, readyReviewer: boolean, readOnly = false): boolean {
  return !readOnly && task.stage === 'confirmation' && (task.cleaning_ready_requested ? readyReviewer : reviewer && task.date === today);
}

export function jakartaDate(value = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(value);
}

export function housekeepingRooms(rows: HousekeepingStatus[], today: string) {
  const latest = new Map<string, HousekeepingStatus>();
  for (const row of rows) {
    // Match the calendar and room summary: dirtiness belongs to its saved day.
    // A historical dirty cell must not override today's Ready/default state.
    if (row.date !== today && !(row.cleaning_ready_requested && row.status === 'Kotor' && (row.cleaning_submitted_at || row.cleaning_rejected_at || Array.isArray(row.cleaning_work_items) && row.cleaning_work_items.length) && !row.cleaning_confirmed_at)) continue;
    const key = `${row.room_id}:${row.date}`;
    const previous = latest.get(key);
    if (!previous || row.date > previous.date || (row.date === previous.date && row.updated_at > previous.updated_at)) latest.set(key, row);
  }
  return [...latest.values()].flatMap(row => {
    let stage: CleaningStage;
    if (row.status === 'Kotor') stage = row.cleaning_submitted_at ? 'confirmation' : row.cleaning_started_at ? 'process' : 'dirty';
    else if (row.status === 'Aktif' && row.cleaning_started_at && jakartaDate(new Date(row.updated_at)) === today) stage = 'done';
    else return [];
    return [{ ...row, stage }];
  }).sort((a, b) => a.updated_at.localeCompare(b.updated_at));
}