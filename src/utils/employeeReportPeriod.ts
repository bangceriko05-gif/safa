export const REPORT_MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

export function currentReportMonth(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit' }).formatToParts(now);
  return { year: Number(parts.find(p => p.type === 'year')?.value), month: Number(parts.find(p => p.type === 'month')?.value) };
}

export function availableReportMonths(year: number, now = new Date()): number[] {
  const current = currentReportMonth(now);
  if (!Number.isInteger(year) || year < 1 || year > current.year) return [];
  return Array.from({ length: year === current.year ? current.month : 12 }, (_, i) => i + 1);
}

export function employeeReportPeriod(year: number, month: number, now = new Date()) {
  const current = currentReportMonth(now);
  const validYear = availableReportMonths(year, now).length ? year : current.year;
  const months = availableReportMonths(validYear, now);
  const validMonth = months.includes(month) ? month : months[months.length - 1];
  const prefix = `${String(validYear).padStart(4, '0')}-${String(validMonth).padStart(2, '0')}`;
  const lastDay = new Date(Date.UTC(validYear, validMonth, 0)).getUTCDate();
  return { year: validYear, month: validMonth, startDateStr: `${prefix}-01`, endDateStr: `${prefix}-${lastDay}`, label: `${REPORT_MONTHS[validMonth! - 1]} ${validYear}` };
}