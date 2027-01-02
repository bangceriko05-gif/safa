import { expect, test } from 'bun:test';
import { housekeepingRooms, cleaningTabStage } from './housekeeping';
import { allReworkSelected, cleaningWorkCriteria, sumCleaningPoints } from './cleaningPoints';

const criteria = [
  { id: 'bathroom', store_id: 'outlet', name: 'Kamar mandi', points: 0.5, sort_order: 0 },
  { id: 'room', store_id: 'outlet', name: 'Make up room', points: 1, sort_order: 1 },
];

test('only the dirty criterion selected by the inspector needs rework', () => {
  expect(cleaningWorkCriteria(criteria, [criteria[0]]).map(item => item.name)).toEqual(['Kamar mandi']);
});

test('all requested rework must be manually selected before resubmission', () => {
  expect(allReworkSelected([criteria[0]], [])).toBe(false);
  expect(allReworkSelected([criteria[0]], ['room'])).toBe(false);
  expect(allReworkSelected([criteria[0]], ['bathroom'])).toBe(true);
});

test('already clean criteria retain their original points after selected rework', () => {
  expect(sumCleaningPoints([criteria[1]!, ...cleaningWorkCriteria(criteria, [criteria[0]])])).toBe(1.5);
});

test('Belum Bersih remains Kotor and returns to the original cleaners process with the inspector recorded', () => {
  const [room] = housekeepingRooms([{
    id: 'returned', room_id: '102', date: '2026-12-11', status: 'Kotor',
    updated_at: '2026-12-11T01:30:00Z', updated_by: 'inspector',
    cleaning_started_at: '2026-12-11T01:15:00Z', cleaning_started_by: 'abi',
    cleaning_submitted_at: null, cleaning_submitted_by: null,
    cleaning_rejected_at: '2026-12-11T01:30:00Z', cleaning_rejected_by: 'inspector', cleaning_rejected_name: 'Fauzan',
  }], '2026-12-11');
  expect(room?.status).toBe('Kotor');
  expect(room?.stage).toBe('process');
  expect(cleaningTabStage(room?.stage ?? 'done', false)).toBe('process');
  expect(room?.cleaning_started_by).toBe('abi');
  expect(room?.cleaning_rejected_name).toBe('Fauzan');
});