import { expect, test } from 'bun:test';
import { cleaningTakeovers, cleaningCalendarLabel, cleaningVisibleStages, remainingCleaningCriteria, splitCleaningCredit } from './cleaningWork';
import { housekeepingRooms, type HousekeepingStatus } from './housekeeping';
const criteria = [{ id: 'a', name: 'Kamar mandi', points: 0.5 }, { id: 'b', name: 'Make up room', points: 0.5 }];
const a = { ...criteria[0], state: 'pending', cleaner_id: 'bayu', cleaner_name: 'Bayu', rejected_count: 0 };
const task = { id: '1', room_id: '104', date: '2026-12-19', status: 'Kotor', updated_at: '2026-12-19T01:00:00Z', updated_by: 'bayu', cleaning_started_at: null, cleaning_started_by: null, cleaning_work_items: [a], cleaning_required_criteria: criteria, stage: 'confirmation' as const };
test('partial submission appears in both remaining and confirmation, with only unchecked criteria remaining', () => {
 expect(cleaningVisibleStages(task, criteria, true)).toEqual(['dirty', 'confirmation']);
 expect(remainingCleaningCriteria(task, criteria).map(c => c.id)).toEqual(['b']);
 expect(cleaningVisibleStages(task, criteria, false)).toEqual(['dirty', 'process']);
});
test('two different cleaners pending have no unchecked work but still await confirmation', () => {
 const both = { ...task, cleaning_work_items: [a, { ...criteria[1], state: 'pending', cleaner_id: 'abi' }] };
 expect(remainingCleaningCriteria(both, criteria)).toEqual([]);
 expect(cleaningVisibleStages(both, criteria, true)).toEqual(['confirmation']);
});
test('a rejected criterion can be cleaned by another outlet user with takeover confirmation', () => {
 const rejected = { ...task, cleaning_work_items: [{ ...a, state: 'rejected', rejected_count: 2 }] };
 expect(remainingCleaningCriteria(rejected, criteria, 'bayu').map(c => c.id)).toEqual(['a', 'b']);
 expect(remainingCleaningCriteria(rejected, criteria, 'abi').map(c => c.id)).toEqual(['a', 'b']);
 expect(cleaningTakeovers(rejected, ['a'], 'abi').map(c => c.cleaner_name)).toEqual(['Bayu']);
 expect(cleaningTakeovers(rejected, ['a'], 'bayu')).toEqual([]);
 expect(cleaningTakeovers(rejected, ['b'], 'abi')).toEqual([]);
 expect(cleaningTakeovers(task, ['a'], 'abi')).toEqual([]);
});
test('confirmed points belong to each actual cleaner, not the final room updater', () => {
 const credits = splitCleaningCredit({ updated_by: 'abi', cleaning_points: 1, cleaning_criteria: criteria, cleaning_work_items: [
  { ...a, state: 'confirmed', reviewer_name: 'Leader', rejected_count: 2 },
  { ...criteria[1], state: 'confirmed', cleaner_id: 'abi', cleaner_name: 'Abi', reviewer_name: 'Admin', rejected_count: 0 },
 ] });
 expect(credits.map(c => [c.updated_by, c.cleaning_points, c.cleaning_confirmed_name, c.cleaning_rejected_count])).toEqual([
  ['bayu', 0.5, 'Leader', 2], ['abi', 0.5, 'Admin', 0],
 ]);
});
test('one cleaner cleaning multiple criteria is counted once per room, and pending work earns no points', () => {
 const credits = splitCleaningCredit({ updated_by: 'bayu', cleaning_points: 1, cleaning_criteria: criteria, cleaning_work_items: [
  { ...a, state: 'confirmed' }, { ...criteria[1], state: 'confirmed', cleaner_id: 'bayu', cleaner_name: 'Bayu' },
 ] });
 expect(credits).toHaveLength(1); expect(credits[0]!.cleaning_points).toBe(1);
 expect(splitCleaningCredit({ updated_by: 'bayu', cleaning_points: 0, cleaning_criteria: [], cleaning_work_items: [a] })).toEqual([]);
});
test('legacy pending submission also keeps unchecked criteria available', () => {
 const legacy: HousekeepingStatus & { stage: 'confirmation' } = { ...task, cleaning_work_items: [], cleaning_required_criteria: [], cleaning_criteria: [criteria[0]], cleaning_submitted_at: task.updated_at, cleaning_submitted_by: 'bayu' };
 expect(cleaningVisibleStages(legacy, criteria, true)).toEqual(['dirty', 'confirmation']);
 expect(remainingCleaningCriteria(legacy, criteria).map(c => c.id)).toEqual(['b']);
});
test('saved required criteria stay stable after current settings change', () => {
 expect(remainingCleaningCriteria(task, [{ id: 'new', name: 'New', points: 4 }]).map(c => c.id)).toEqual(['b']);
});

test('historical dashboard partial approval remains available for unchecked criteria on its original date', () => {
 const old = { ...task, date: '2026-12-12', cleaning_ready_requested: true, cleaning_submitted_at: null, cleaning_work_items: [{ ...a, state: 'confirmed' }] };
 const rows = housekeepingRooms([old], '2026-12-19');
 expect(rows).toHaveLength(1); expect(rows[0]!.date).toBe('2026-12-12');
 expect(remainingCleaningCriteria(rows[0]!, criteria).map(c => c.id)).toEqual(['b']);
});

test('rejected criteria display Koreksi and return only the rejected work to dirty', () => {
 const row = { ...task, cleaning_work_items: [{ ...a, state: 'rejected', rejected_count: 1 }, { ...criteria[1], state: 'confirmed', cleaner_id: 'abi' }] };
 expect(cleaningCalendarLabel(row)).toBe('Koreksi');
 expect(remainingCleaningCriteria(row, criteria).map(c => c.id)).toEqual(['a']);
 expect(cleaningVisibleStages(row, criteria, true)).toContain('dirty');
});
test('Koreksi persists after resubmission, then ends when the criterion is confirmed', () => {
 expect(cleaningCalendarLabel({ cleaning_work_items: [{ ...a, rejected_count: 1 }], cleaning_submitted_at: 'now' })).toBe('Koreksi');
 expect(cleaningCalendarLabel({ cleaning_work_items: [{ ...a, state: 'confirmed', rejected_count: 1 }] })).toBe('Kotor');
 expect(cleaningCalendarLabel({ cleaning_work_items: [a], cleaning_submitted_at: 'now' })).toBe('Proses');
});
test('reassigned rejected work is available to its new cleaner without losing rejection count', () => {
 const row = { ...task, cleaning_work_items: [{ ...a, state: 'rejected', cleaner_id: 'abi', cleaner_name: 'Abi', rejected_count: 2 }] };
 expect(remainingCleaningCriteria(row, criteria, 'abi').map(c => c.id)).toEqual(['a', 'b']);
 expect(remainingCleaningCriteria(row, criteria, 'bayu').map(c => c.id)).toEqual(['a', 'b']);
 expect(cleaningTakeovers(row, ['a'], 'bayu').map(c => c.cleaner_name)).toEqual(['Abi']);
 expect(cleaningCalendarLabel(row)).toBe('Koreksi');
});
