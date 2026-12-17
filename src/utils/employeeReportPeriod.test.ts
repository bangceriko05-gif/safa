import { expect, test } from 'bun:test';
import { availableReportMonths, currentReportMonth, employeeReportPeriod } from './employeeReportPeriod';

const march = new Date('2026-03-15T00:00:00Z');
test('Maret 2026 hanya menyediakan Januari Februari Maret', () => {
  expect(availableReportMonths(2026, march)).toEqual([1, 2, 3]);
});
test('tahun 2025 menyediakan seluruh dua belas bulan', () => {
  expect(availableReportMonths(2025, march)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  expect(availableReportMonths(2027, march)).toEqual([]);
});
test('periode memakai satu bulan penuh termasuk Februari kabisat', () => {
  expect(employeeReportPeriod(2024, 2, march)).toMatchObject({ startDateStr: '2024-02-01', endDateStr: '2024-02-29', label: 'Februari 2024' });
  expect(employeeReportPeriod(2025, 2, march).endDateStr).toBe('2025-02-28');
});
test('bulan masa depan dikembalikan ke bulan berjalan dan waktu mengikuti WIB', () => {
  expect(employeeReportPeriod(2026, 12, march).month).toBe(3);
  expect(currentReportMonth(new Date('2026-02-28T17:01:00Z'))).toEqual({ year: 2026, month: 3 });
});