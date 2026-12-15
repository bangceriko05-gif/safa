import { parseCleaningCriteriaSnapshot, roundCleaningPoints } from './cleaningPoints';

export const UNCATEGORIZED_CRITERION = 'Tanpa kriteria';

export interface CleaningPerformanceRow {
  user_id: string;
  user_name: string;
  room_name: string;
  cleaning_points: unknown;
  cleaning_criteria: unknown;
}

export interface CriterionScore {
  name: string;
  count: number;
  points: number;
}

export interface EmployeeCleaningPerformance {
  user_id: string;
  user_name: string;
  rooms_cleaned: number;
  rooms_list: string[];
  total_points: number;
  criteria: CriterionScore[];
}

export interface CleaningPerformanceSummary {
  employees: EmployeeCleaningPerformance[];
  criteria: CriterionScore[];
  totalPoints: number;
}

/** Criteria and points one completed cleaning earned; any point not tied to a saved criterion is kept under "Tanpa kriteria" so the breakdown always adds up to the total. */
export function cleaningRowScores(row: Pick<CleaningPerformanceRow, 'cleaning_points' | 'cleaning_criteria'>): { total: number; criteria: { name: string; points: number }[] } {
  const criteria = parseCleaningCriteriaSnapshot(row.cleaning_criteria).map(item => ({ name: item.name, points: item.points }));
  const fromCriteria = roundCleaningPoints(criteria.reduce((sum, item) => sum + item.points, 0));
  const saved = Number(row.cleaning_points ?? 0);
  const total = Number.isFinite(saved) && saved > 0 ? roundCleaningPoints(saved) : 0;
  const rest = roundCleaningPoints(total - fromCriteria);
  if (rest > 0) return { total, criteria: [...criteria, { name: UNCATEGORIZED_CRITERION, points: rest }] };
  // Saved total is authoritative; with no gap the criteria are the full breakdown.
  return { total: criteria.length ? fromCriteria : total, criteria };
}

function addScore(map: Map<string, CriterionScore>, name: string, points: number) {
  const key = name.trim().toLowerCase();
  const current = map.get(key);
  if (current) {
    current.count += 1;
    current.points = roundCleaningPoints(current.points + points);
  } else {
    map.set(key, { name: name.trim(), count: 1, points: roundCleaningPoints(points) });
  }
}

function sortScores(map: Map<string, CriterionScore>): CriterionScore[] {
  return [...map.values()].sort((a, b) => {
    if (a.name === UNCATEGORIZED_CRITERION) return 1;
    if (b.name === UNCATEGORIZED_CRITERION) return -1;
    return b.points - a.points || a.name.localeCompare(b.name, 'id');
  });
}

export function summarizeCleaningPerformance(rows: readonly CleaningPerformanceRow[]): CleaningPerformanceSummary {
  const overall = new Map<string, CriterionScore>();
  const byUser = new Map<string, { perf: EmployeeCleaningPerformance; scores: Map<string, CriterionScore> }>();
  let totalPoints = 0;

  for (const row of rows) {
    const { total, criteria } = cleaningRowScores(row);
    totalPoints += total;
    for (const item of criteria) addScore(overall, item.name, item.points);
    if (!row.user_id) continue;
    let entry = byUser.get(row.user_id);
    if (!entry) {
      entry = {
        perf: { user_id: row.user_id, user_name: row.user_name, rooms_cleaned: 0, rooms_list: [], total_points: 0, criteria: [] },
        scores: new Map(),
      };
      byUser.set(row.user_id, entry);
    }
    entry.perf.rooms_cleaned += 1;
    entry.perf.rooms_list.push(row.room_name);
    entry.perf.total_points = roundCleaningPoints(entry.perf.total_points + total);
    for (const item of criteria) addScore(entry.scores, item.name, item.points);
  }

  const employees = [...byUser.values()]
    .map(({ perf, scores }) => ({ ...perf, criteria: sortScores(scores) }))
    .sort((a, b) => b.total_points - a.total_points || b.rooms_cleaned - a.rooms_cleaned || a.user_name.localeCompare(b.user_name, 'id'));

  return { employees, criteria: sortScores(overall), totalPoints: roundCleaningPoints(totalPoints) };
}
