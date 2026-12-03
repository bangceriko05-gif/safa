import { describe, expect, test } from 'bun:test';
import {
  formatCleaningPoints,
  formatPointInputValue,
  parseCleaningCriteriaSnapshot,
  parseCleaningPointInput,
  sumCleaningPoints,
  validateCleaningCriterionInput,
} from './cleaningPoints';
import { computeCleaningPointStats } from './cleaningProfile';

describe('Cleaning point rules', () => {
  test('sums Kamar Mandi 0,5 + Room Utama 0,5 + Tempat Tidur 0,5 into 1,5 points', () => {
    const criteria = [
      { id: '1', name: 'Kamar Mandi', points: parseCleaningPointInput('0,5') ?? 0 },
      { id: '2', name: 'Room Utama', points: parseCleaningPointInput('0.5') ?? 0 },
      { id: '3', name: 'Tempat Tidur', points: parseCleaningPointInput('0,5') ?? 0 },
    ];
    const total = sumCleaningPoints(criteria);
    expect(total).toBe(1.5);
    expect(formatCleaningPoints(total)).toBe('1,5');
  });

  test('avoids floating point drift and formats whole and fractional points', () => {
    expect(sumCleaningPoints([{ points: 0.1 }, { points: 0.2 }])).toBe(0.3);
    expect(formatCleaningPoints(2)).toBe('2');
    expect(formatCleaningPoints(0.5)).toBe('0,5');
    expect(formatCleaningPoints(1248.75)).toBe('1.248,75');
    expect(formatPointInputValue(0.5)).toBe('0,5');
  });

  test('validates criterion name and manual numeric point input', () => {
    expect(validateCleaningCriterionInput('', '0,5').ok).toBe(false);
    expect(validateCleaningCriterionInput('   ', '0,5').ok).toBe(false);
    expect(validateCleaningCriterionInput('a'.repeat(101), '0,5').ok).toBe(false);
    expect(validateCleaningCriterionInput('Kamar Mandi', '').ok).toBe(false);
    expect(validateCleaningCriterionInput('Kamar Mandi', '0').ok).toBe(false);
    expect(validateCleaningCriterionInput('Kamar Mandi', '-0,5').ok).toBe(false);
    expect(validateCleaningCriterionInput('Kamar Mandi', 'abc').ok).toBe(false);
    expect(validateCleaningCriterionInput('Kamar Mandi', '0,125').ok).toBe(false);
    expect(validateCleaningCriterionInput('Kamar Mandi', '100001').ok).toBe(false);
    expect(validateCleaningCriterionInput(' Kamar Mandi ', ' 0,5 ')).toEqual({
      ok: true,
      name: 'Kamar Mandi',
      points: 0.5,
    });
  });

  test('parses criteria snapshots and computes period point totals', () => {
    const snapshot = parseCleaningCriteriaSnapshot([
      { id: 'c1', name: 'Kamar Mandi', points: 0.5 },
      { id: 'c2', name: 'Room Utama', points: '0.5' },
      { id: 'bad', name: '', points: 1 },
      null,
    ]);
    expect(snapshot).toEqual([
      { id: 'c1', name: 'Kamar Mandi', points: 0.5 },
      { id: 'c2', name: 'Room Utama', points: 0.5 },
    ]);

    const today = '2026-12-04'; // Friday (Monday is 2026-11-30)
    const stats = computeCleaningPointStats([
      { date: '2026-12-04', cleaning_points: 1.5 },
      { date: '2026-12-01', cleaning_points: 1.0 },
      { date: '2026-11-30', cleaning_points: 0.5 }, // same week, previous month
      { date: '2026-11-10', cleaning_points: 2.0 },
    ], today);
    expect(stats).toEqual({ today: 1.5, week: 3, month: 2.5, total: 5 });
  });
});