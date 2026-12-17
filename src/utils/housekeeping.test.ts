import { describe, expect, test } from 'bun:test';
import { housekeepingRooms, jakartaDate, canConfirmCleaning, canRejectCleaning, cleaningTabStage, initialCleaningCriteria, type HousekeepingStatus } from './housekeeping';

const row: HousekeepingStatus = { id: 'dirty', room_id: 'room-1', date: '2026-11-23', status: 'Kotor', updated_at: '2026-11-23T01:05:00Z', updated_by: null, cleaning_started_at: null, cleaning_started_by: null };
describe('Housekeeping room lifecycle', () => {
  test('criteria are not selected automatically', () => {
    expect(initialCleaningCriteria()).toEqual([]);
  });
  test('submitted cleaning remains dirty and awaits confirmation, not done', () => {
    const pending = housekeepingRooms([{ ...row, cleaning_started_at: '2026-11-23T01:10:00Z', cleaning_submitted_at: '2026-11-23T02:00:00Z' }], row.date)[0];
    expect(pending?.stage).toBe('confirmation');
    expect(pending?.status).toBe('Kotor');
  });
  for (const role of ['leader', 'admin', 'akuntan']) {
    test(`${role} may confirm cleaning`, () => {
      expect(canConfirmCleaning([role])).toBe(true);
    });
  }
  test('user cannot confirm cleaning', () => {
    expect(canConfirmCleaning(['user'])).toBe(false);
  });
  test('reviewer pending work appears in confirmation', () => {
    expect(cleaningTabStage('confirmation', true)).toBe('confirmation');
    expect(cleaningTabStage('process', true)).toBe('dirty');
  });
  test('user pending work stays in process until confirmed', () => {
    expect(cleaningTabStage('confirmation', false)).toBe('process');
    expect(cleaningTabStage('done', false)).toBe('done');
  });
  test('dirty rooms appear as needing cleaning', () => {
    expect(housekeepingRooms([row], '2026-11-23')[0]?.stage).toBe('dirty');
  });
  test('starting keeps a room dirty but moves it to process', () => {
    expect(housekeepingRooms([{ ...row, cleaning_started_at: '2026-11-23T01:10:00Z' }], '2026-11-23')[0]?.stage).toBe('process');
  });
  test('completed cleaning becomes ready and counts in today progress', () => {
    expect(housekeepingRooms([{ ...row, status: 'Aktif', cleaning_started_at: '2026-11-23T01:10:00Z' }], '2026-11-23')[0]?.stage).toBe('done');
  });
  test('historical dirty cells do not override today Ready on the calendar', () => {
    expect(housekeepingRooms([{ ...row, date: '2026-11-22' }], '2026-11-23')).toHaveLength(0);
  });
  test('315 dirty on November 21 is not dirty on November 24; 317 dirty today remains', () => {
    const tasks = housekeepingRooms([
      { ...row, room_id: '315', date: '2026-11-21' },
      { ...row, room_id: '317', date: '2026-11-24', updated_at: '2026-11-24T02:37:00Z' },
    ], '2026-11-24');
    expect(tasks.map(task => task.room_id)).toEqual(['317']);
    expect(tasks[0]?.stage).toBe('dirty');
  });
  test('latest ready status supersedes older dirty status', () => {
    expect(housekeepingRooms([{ ...row, date: '2026-11-22' }, { ...row, id: 'ready', status: 'Aktif' }], '2026-11-23')).toHaveLength(0);
  });
  test('previous completions and future dirty statuses do not count today', () => {
    expect(housekeepingRooms([{ ...row, status: 'Aktif', cleaning_started_at: '2026-11-22T01:00:00Z', updated_at: '2026-11-22T01:30:00Z' }, { ...row, room_id: 'future', date: '2026-11-24' }], '2026-11-23')).toHaveLength(0);
  });
  test('day boundaries use WIB', () => {
    expect(jakartaDate(new Date('2026-11-22T17:01:00Z'))).toBe('2026-11-23');
  });
});
test('dashboard Ready request on December 13 stays in confirmation on December 14', () => {
  const pending = { ...row, date: '2026-12-13', cleaning_ready_requested: true, cleaning_submitted_at: '2026-12-14T01:00:00Z' };
  const task = housekeepingRooms([pending], '2026-12-14')[0];
  expect(task?.date).toBe('2026-12-13'); expect(task?.stage).toBe('confirmation');
  expect(cleaningTabStage(task?.stage ?? 'done', false)).toBe('process');
  expect(cleaningTabStage(task?.stage ?? 'done', true)).toBe('confirmation');
});
test('a historical Ready request never overrides todays separate room status', () => {
 const rows = [{ ...row, date: '2026-12-13', cleaning_ready_requested: true, cleaning_submitted_at: '2026-12-14T01:00:00Z' }, { ...row, id: 'today', date: '2026-12-14' }];
 expect(housekeepingRooms(rows, '2026-12-14').map(task => task.date)).toEqual(['2026-12-13', '2026-12-14']);
});
test('Super Admin can reject a historical dashboard Ready request, users and read-only profiles cannot', () => {
 const task = { ...row, stage: 'confirmation' as const, cleaning_ready_requested: true };
 expect(canRejectCleaning(task, '2026-12-18', true, true)).toBe(true);
 expect(canRejectCleaning(task, '2026-12-18', false, false)).toBe(false);
 expect(canRejectCleaning(task, '2026-12-18', true, true, true)).toBe(false);
 expect(canRejectCleaning(task, '2026-12-18', true, false)).toBe(false);
});
test('rejected historical dashboard work stays visible for the original cleaner without changing todays row', () => {
 const old = { ...row, cleaning_ready_requested: true, cleaning_rejected_at: '2026-12-18T00:00:00Z', cleaning_started_at: '2026-11-23T00:00:00Z', cleaning_started_by: 'cleaner' };
 const tasks = housekeepingRooms([old, { ...row, id: 'today', date: '2026-12-18' }], '2026-12-18');
 expect(tasks.find(task => task.id === old.id)?.stage).toBe('process');
 expect(tasks.find(task => task.id === old.id)?.date).toBe('2026-11-23');
 expect(tasks.find(task => task.id === 'today')?.stage).toBe('dirty');
});
