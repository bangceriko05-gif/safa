import { describe, expect, test } from 'bun:test';
import { createSilentRoomRefresh } from './silentRoomRefresh';
const wait = (ms = 20) => new Promise(resolve => setTimeout(resolve, ms));
describe('silent room status updates', () => {
  test('a burst of changes triggers one read, with no recurring polling', async () => {
    let reads = 0;
    const sync = createSilentRoomRefresh(() => { reads++; }, () => true, 2);
    for (let i = 0; i < 50; i++) sync.schedule();
    await wait();
    expect(reads).toBe(1);
    await wait();
    expect(reads).toBe(1);
    sync.dispose();
  });
  test('hidden pages defer reads and catch up on resume', async () => {
    let visible = false;
    let reads = 0;
    const sync = createSilentRoomRefresh(() => { reads++; }, () => visible, 2);
    sync.schedule(); await wait(); expect(reads).toBe(0);
    visible = true; sync.schedule(); await wait(); expect(reads).toBe(1);
    sync.dispose();
  });
  test('updates arriving during a read run once afterwards without overlap', async () => {
    let reads = 0;
    let release: (() => void) | undefined;
    const sync = createSilentRoomRefresh(async () => {
      reads++;
      if (reads === 1) await new Promise<void>(resolve => { release = resolve; });
    }, () => true, 2);
    sync.schedule(); await wait();
    for (let i = 0; i < 10; i++) sync.schedule();
    await wait(); expect(reads).toBe(1);
    release?.(); await wait(); expect(reads).toBe(2);
    sync.dispose();
  });
  test('unmount cancels pending reads', async () => {
    let reads = 0;
    const sync = createSilentRoomRefresh(() => { reads++; }, () => true, 2);
    sync.schedule(); sync.dispose(); await wait(); expect(reads).toBe(0);
  });
});