/** Coalesce bursts and never overlap reads. Hidden pages catch up when visible. */
export function createSilentRoomRefresh(refresh: () => Promise<unknown> | void, visible: () => boolean, delay = 400) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let pending = false;
  let disposed = false;
  const flush = async () => {
    timer = undefined;
    if (disposed || running || !pending || !visible()) return;
    pending = false;
    running = true;
    try { await refresh(); } catch (error) { console.error('Room status refresh failed', error); }
    finally {
      running = false;
      if (pending && !disposed && visible()) schedule();
    }
  };
  const schedule = () => {
    if (disposed) return;
    pending = true;
    if (timer !== undefined || running || !visible()) return;
    timer = setTimeout(() => { void flush(); }, delay);
  };
  return {
    schedule,
    dispose: () => { disposed = true; pending = false; clearTimeout(timer); },
  };
}