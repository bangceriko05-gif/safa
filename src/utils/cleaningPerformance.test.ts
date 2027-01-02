import { describe, expect, it } from 'bun:test';
import { summarizeCleaningPerformance, cleaningRowScores, resolveRoomStatusActor, cleaningReviewInfo, UNCATEGORIZED_CRITERION } from './cleaningPerformance';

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
    expect(abi!.user_name).toBe('abi');
    expect(abi!.rooms_cleaned).toBe(2);
    expect(abi!.total_points).toBe(1.5);
    expect(abi!.criteria).toEqual([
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
    expect(abi!.rooms_cleaned).toBe(2);
    expect(abi!.total_points).toBe(1.5);
    expect(abi!.criteria.reduce((sum, item) => sum + item.points, 0)).toBe(1.5);
    expect(abi!.criteria.at(-1)).toEqual({ name: UNCATEGORIZED_CRITERION, count: 1, points: 1 });
  });

  it('kamar tanpa nilai tidak menambah poin', () => {
    expect(cleaningRowScores({ cleaning_points: null, cleaning_criteria: null })).toEqual({ total: 0, criteria: [] });
  });
});

describe('nama pengguna pada log kinerja', () => {
  it('memakai nama petugas yang membersihkan', () => {
    expect(resolveRoomStatusActor({ updated_by: 'u1', updated_by_name: 'abi lama' }, 'abi')).toEqual({ key: 'u1', name: 'abi', isCleaner: true });
    expect(resolveRoomStatusActor({ updated_by: 'u1', updated_by_name: 'abi' }, null).name).toBe('abi');
  });

  it('nama petugas tetap ada setelah akunnya dihapus', () => {
    expect(resolveRoomStatusActor({ updated_by: null, updated_by_name: 'Budi' })).toEqual({ key: 'deleted:budi', name: 'Budi (akun dihapus)', isCleaner: true });
  });

  it('kamar Ready tanpa petugas menampilkan pengguna yang mengubahnya', () => {
    expect(resolveRoomStatusActor({ updated_by: null, changed_by_name: 'Fauzan' })).toEqual({ key: '', name: 'Fauzan', isCleaner: false });
    expect(resolveRoomStatusActor({ updated_by: null }).name).toBe('Tidak tercatat');
  });
});

describe('pemeriksaan pembersihan per kamar', () => {
  it('menghitung dua kali Belum Bersih sebagai ditolak 2x', () => {
    expect(cleaningReviewInfo({ cleaning_rejected_count: 2, cleaning_confirmed_name: 'Leader' })).toEqual({ confirmedBy: 'Leader', rejectedCount: 2 });
  });
  it('langsung dikonfirmasi bersih berarti ditolak 0x', () => {
    expect(cleaningReviewInfo({ cleaning_rejected_count: 0, cleaning_confirmed_name: 'Leader' }).rejectedCount).toBe(0);
    expect(cleaningReviewInfo({ cleaning_confirmed_name: 'Leader' }).rejectedCount).toBe(0);
  });
  it('memakai nama tersimpan saat akun pemeriksa dihapus, lalu pengubah status untuk data lama', () => {
    expect(cleaningReviewInfo({ cleaning_confirmed_name: 'Fauzan', changed_by_name: 'abi' }).confirmedBy).toBe('Fauzan');
    expect(cleaningReviewInfo({ cleaning_confirmed_name: null, changed_by_name: 'abi' }).confirmedBy).toBe('abi');
    expect(cleaningReviewInfo({}).confirmedBy).toBe('Tidak tercatat');
  });
});
