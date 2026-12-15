import { describe, expect, it } from 'bun:test';
import { summarizeCleaningPerformance, cleaningRowScores, UNCATEGORIZED_CRITERION } from './cleaningPerformance';

const mandi = { id: 'a', name: 'Kamar mandi', points: 0.5 };
const mur = { id: 'b', name: 'Make up room', points: 0.5 };
const row = (user: string, room: string, criteria: unknown[], points: number) => ({
  user_id: user, user_name: user, room_name: room, cleaning_criteria: criteria, cleaning_points: points,
});

describe('laporan kinerja per kriteria', () => {
  it('menjumlahkan nilai tiap kriteria dan total per karyawan', () => {
    const result = summarizeCleaningPerformance([
      row('abi', '102', [mandi, mur], 1),
      row('abi', '104', [mandi], 0.5),
      row('budi', '201', [mur], 0.5),
    ]);
    const abi = result.employees[0];
    expect(abi.user_name).toBe('abi');
    expect(abi.rooms_cleaned).toBe(2);
    expect(abi.total_points).toBe(1.5);
    expect(abi.criteria).toEqual([
      { name: 'Kamar mandi', count: 2, points: 1 },
      { name: 'Make up room', count: 1, points: 0.5 },
    ]);
    expect(result.employees[1]).toMatchObject({ user_name: 'budi', total_points: 0.5 });
    expect(result.criteria).toEqual([
      { name: 'Kamar mandi', count: 2, points: 1 },
      { name: 'Make up room', count: 2, points: 1 },
    ]);
    expect(result.totalPoints).toBe(2);
  });

  it('rincian kriteria selalu sama dengan total poin', () => {
    const result = summarizeCleaningPerformance([
      row('abi', '102', [mandi], 1.5),
      row('abi', '103', [], 0),
    ]);
    const abi = result.employees[0];
    expect(abi.rooms_cleaned).toBe(2);
    expect(abi.total_points).toBe(1.5);
    expect(abi.criteria.reduce((sum, item) => sum + item.points, 0)).toBe(1.5);
    expect(abi.criteria.at(-1)).toEqual({ name: UNCATEGORIZED_CRITERION, count: 1, points: 1 });
  });

  it('kamar tanpa nilai tidak menambah poin', () => {
    expect(cleaningRowScores({ cleaning_points: null, cleaning_criteria: null })).toEqual({ total: 0, criteria: [] });
  });
});
