export interface CleaningPointCriterion {
  id: string;
  store_id: string;
  name: string;
  points: number;
  sort_order: number;
}

export interface CleaningCriterionSnapshot {
  id: string;
  name: string;
  points: number;
}

export function cleaningCriterionCleaner(checked: boolean, cleanerName: string | null | undefined): string | null {
  return checked ? cleanerName?.trim() || null : null;
}

export function cleaningWorkCriteria(criteria: readonly CleaningPointCriterion[], rework: unknown): CleaningCriterionSnapshot[] {
  const remaining = parseCleaningCriteriaSnapshot(rework);
  return remaining.length ? remaining : [...criteria];
}

export function allReworkSelected(rework: unknown, selectedIds: readonly string[]): boolean {
  return parseCleaningCriteriaSnapshot(rework).every(item => selectedIds.includes(item.id));
}

export const MAX_CRITERION_NAME_LENGTH = 100;
export const MAX_CRITERION_POINTS = 100000;

export function roundCleaningPoints(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function parseCleaningPointInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || !/^\d+(?:[.,]\d{1,2})?$/.test(trimmed)) return null;
  const numeric = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(numeric) || numeric <= 0 || numeric > MAX_CRITERION_POINTS) return null;
  return roundCleaningPoints(numeric);
}

export function validateCleaningCriterionInput(
  rawName: string,
  rawPoints: string,
): { ok: true; name: string; points: number } | { ok: false; error: string } {
  const name = rawName.trim();
  if (!name) return { ok: false, error: 'Nama kriteria wajib diisi.' };
  if (name.length > MAX_CRITERION_NAME_LENGTH) {
    return { ok: false, error: `Nama kriteria maksimal ${MAX_CRITERION_NAME_LENGTH} karakter.` };
  }
  const trimmedPoints = rawPoints.trim();
  if (!trimmedPoints) return { ok: false, error: 'Nilai point wajib diisi.' };
  if (/^-/.test(trimmedPoints)) return { ok: false, error: 'Nilai point harus lebih dari 0.' };
  if (!/^\d+(?:[.,]\d+)?$/.test(trimmedPoints)) {
    return { ok: false, error: 'Nilai point harus berupa angka, contoh 0,5 atau 1.' };
  }
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(trimmedPoints)) {
    return { ok: false, error: 'Nilai point maksimal 2 angka di belakang koma.' };
  }
  const points = parseCleaningPointInput(trimmedPoints);
  if (points === null) {
    return { ok: false, error: `Nilai point harus di antara 0,01 sampai ${new Intl.NumberFormat('id-ID').format(MAX_CRITERION_POINTS)}.` };
  }
  return { ok: true, name, points };
}

export function sumCleaningPoints(items: readonly { points: number }[]): number {
  let total = 0;
  for (const item of items) {
    const value = Number(item.points);
    if (Number.isFinite(value) && value > 0) total += value;
  }
  return roundCleaningPoints(total);
}

export function formatCleaningPoints(value: number): string {
  const safe = Number.isFinite(value) ? roundCleaningPoints(value) : 0;
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function formatPointInputValue(value: number): string {
  const safe = Number.isFinite(value) ? roundCleaningPoints(value) : 0;
  return String(safe).replace('.', ',');
}

export function parseCleaningCriteriaSnapshot(raw: unknown): CleaningCriterionSnapshot[] {
  if (!Array.isArray(raw)) return [];
  const items: CleaningCriterionSnapshot[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const name = typeof record["name"] === 'string' ? record["name"].trim() : '';
    const points = Number(record["points"]);
    if (!name || !Number.isFinite(points) || points <= 0) continue;
    items.push({
      id: typeof record["id"] === 'string' ? record["id"] : `${name}-${items.length}`,
      name,
      points: roundCleaningPoints(points),
    });
  }
  return items;
}