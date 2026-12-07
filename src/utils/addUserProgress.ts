export const ADD_USER_PROGRESS_START = 1;
export const ADD_USER_PROGRESS_PENDING_LIMIT = 95;
export const ADD_USER_PROGRESS_COMPLETE = 100;

/** Advance the visible progress without ever claiming completion before the server finishes. */
export function nextPendingAddUserProgress(current: number): number {
  if (!Number.isFinite(current) || current < ADD_USER_PROGRESS_START) {
    return ADD_USER_PROGRESS_START;
  }

  return Math.min(ADD_USER_PROGRESS_PENDING_LIMIT, Math.floor(current) + 1);
}

export function isAddUserProgressComplete(progress: number): boolean {
  return progress === ADD_USER_PROGRESS_COMPLETE;
}
