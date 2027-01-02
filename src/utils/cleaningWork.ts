import { parseCleaningCriteriaSnapshot, sumCleaningPoints, type CleaningCriterionSnapshot } from './cleaningPoints';
import type { HousekeepingStatus, CleaningStage } from './housekeeping';

export interface CleaningWorkItem extends CleaningCriterionSnapshot {
  state: 'pending' | 'confirmed' | 'rejected';
  cleaner_id: string;
  cleaner_name: string;
  submitted_at?: string | undefined;
  reviewer_id?: string | undefined;
  reviewer_name?: string | undefined;
  reviewed_at?: string | undefined;
  rejected_count: number;
  rejection_history?: { at: string; reviewer_name: string }[] | undefined;
}
export function parseCleaningWork(raw: unknown): CleaningWorkItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap(entry => {
    const criterion = parseCleaningCriteriaSnapshot([entry])[0];
    if (!criterion || !['pending', 'confirmed', 'rejected'].includes(entry?.state)) return [];
    return [{ ...entry, ...criterion, cleaner_id: entry.cleaner_id || '', cleaner_name: entry.cleaner_name || 'Petugas', rejected_count: Math.max(0, Number(entry.rejected_count) || 0) }];
  });
}
export function roomCleaningWork(task: HousekeepingStatus): CleaningWorkItem[] {
  const work = parseCleaningWork(task.cleaning_work_items);
  if (work.length) return work;
  return parseCleaningCriteriaSnapshot(task.cleaning_criteria).map(item => ({ ...item,
    state: task.cleaning_submitted_at && !task.cleaning_confirmed_at ? 'pending' : 'confirmed',
    cleaner_id: task.cleaning_submitted_by || task.cleaning_started_by || task.updated_by || '', cleaner_name: '', rejected_count: 0,
  }));
}
export function remainingCleaningCriteria(task: HousekeepingStatus, criteria: readonly CleaningCriterionSnapshot[], userId?: string): CleaningCriterionSnapshot[] {
  const saved = parseCleaningCriteriaSnapshot(task.cleaning_required_criteria);
  const required = saved.length ? saved : criteria;
  const work = roomCleaningWork(task);
  const rework = parseCleaningCriteriaSnapshot(task.cleaning_rework_criteria);
  const all = [...required, ...rework.filter(item => !required.some(r => r.id === item.id))];
  return all.filter(item => {
    const existing = work.find(w => w.id === item.id);
    return !existing || existing.state === 'rejected';
  });
}
/** Only selected rejected criteria belonging to another cleaner require confirmation. */
export function cleaningTakeovers(task: HousekeepingStatus, criterionIds: readonly string[], userId: string): CleaningWorkItem[] {
  const work = roomCleaningWork(task);
  const rework = parseCleaningWork(task.cleaning_rework_criteria);
  return [...work, ...rework.filter(item => !work.some(existing => existing.id === item.id))]
    .filter(item => criterionIds.includes(item.id) && item.state === 'rejected' && item.cleaner_id !== userId);
}
export function cleaningVisibleStages(task: HousekeepingStatus & { stage: CleaningStage }, criteria: readonly CleaningCriterionSnapshot[], reviewer: boolean): CleaningStage[] {
  if (task.stage === 'done') return ['done'];
  const result: CleaningStage[] = [];
  if (remainingCleaningCriteria(task, criteria).length || (!criteria.length && !roomCleaningWork(task).length)) result.push('dirty');
  if (roomCleaningWork(task).some(item => item.state === 'pending') || task.stage === 'confirmation') result.push(reviewer ? 'confirmation' : 'process');
  else if (task.stage === 'process') result.push(reviewer ? 'dirty' : 'process');
  return [...new Set(result)];
}
/** Split a completed room across its actual cleaners; never award another cleaner's criteria or points. */
export function splitCleaningCredit<T extends { cleaning_work_items?: unknown; updated_by: string | null; updated_by_name?: string | null | undefined; cleaning_points: unknown; cleaning_criteria: unknown; cleaning_confirmed_by?: string | null | undefined; cleaning_confirmed_name?: string | null | undefined; cleaning_rejected_count?: number | undefined }>(row: T): (T & { cleaning_confirmed_name?: string | null | undefined; cleaning_rejected_count?: number | undefined })[] {
  const work = parseCleaningWork(row.cleaning_work_items);
  if (!work.length) return [row];
  const grouped = new Map<string, CleaningWorkItem[]>();
  for (const item of work.filter(item => item.state === 'confirmed')) {
    const key = item.cleaner_id || `deleted:${item.cleaner_name}`;
    grouped.set(key, [...(grouped.get(key) || []), item]);
  }
  return [...grouped.values()].map(items => ({ ...row, updated_by: items[0]!.cleaner_id || null,
    updated_by_name: items[0]!.cleaner_name, cleaning_points: sumCleaningPoints(items), cleaning_criteria: items,
    cleaning_confirmed_by: null, cleaning_confirmed_name: [...new Set(items.map(i => i.reviewer_name).filter(Boolean))].join(', '),
    cleaning_rejected_count: new Set(items.flatMap(i => i.rejection_history || []).map(event => event.at)).size || Math.max(...items.map(i => i.rejected_count)),
  }));
}

/** Correction lasts through resubmission until the rejected criterion is confirmed. */
export function cleaningCalendarLabel(row: { cleaning_work_items?: unknown; cleaning_rework_criteria?: unknown; cleaning_submitted_at?: unknown; cleaning_confirmed_at?: unknown }): 'Koreksi' | 'Proses' | 'Kotor' {
  const work = parseCleaningWork(row.cleaning_work_items);
  if (work.some(item => item.state !== 'confirmed' && (item.state === 'rejected' || item.rejected_count > 0)) || parseCleaningCriteriaSnapshot(row.cleaning_rework_criteria).length > 0) return 'Koreksi';
  return row.cleaning_submitted_at && !row.cleaning_confirmed_at ? 'Proses' : 'Kotor';
}
