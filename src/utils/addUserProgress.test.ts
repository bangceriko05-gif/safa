import { describe, expect, test } from "bun:test";
import {
  ADD_USER_PROGRESS_COMPLETE,
  ADD_USER_PROGRESS_PENDING_LIMIT,
  ADD_USER_PROGRESS_START,
  isAddUserProgressComplete,
  nextPendingAddUserProgress,
} from "./addUserProgress";

describe("progres tambah pengguna", () => {
  test("dimulai dari 1% lalu bergerak maju", () => {
    expect(ADD_USER_PROGRESS_START).toBe(1);
    expect(nextPendingAddUserProgress(ADD_USER_PROGRESS_START)).toBe(2);
    expect(nextPendingAddUserProgress(0)).toBe(1);
  });

  test("tidak pernah menampilkan 100% selama proses server belum selesai", () => {
    let progress = ADD_USER_PROGRESS_START;
    for (let step = 0; step < 150; step += 1) {
      progress = nextPendingAddUserProgress(progress);
      expect(progress).toBeLessThan(ADD_USER_PROGRESS_COMPLETE);
    }
    expect(progress).toBe(ADD_USER_PROGRESS_PENDING_LIMIT);
  });

  test("pesan berhasil hanya diizinkan pada 100%", () => {
    expect(isAddUserProgressComplete(99)).toBe(false);
    expect(isAddUserProgressComplete(ADD_USER_PROGRESS_PENDING_LIMIT)).toBe(false);
    expect(isAddUserProgressComplete(ADD_USER_PROGRESS_COMPLETE)).toBe(true);
  });
});
