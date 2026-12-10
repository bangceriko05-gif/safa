import { useEffect, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { createSilentRoomRefresh } from '@/lib/silentRoomRefresh';
import type { HousekeepingStatus } from '@/utils/housekeeping';

type Listener = () => void;
export type RoomStatusRealtimeChange = { eventType: 'INSERT' | 'UPDATE'; next: HousekeepingStatus };
type ChangeListener = (change: RoomStatusRealtimeChange) => void;
type Subscription = { listeners: Set<Listener>; changeListeners: Set<ChangeListener>; channels: ReturnType<typeof supabase.channel>[]; ready: boolean };
const subscriptions = new Map<string, Subscription>();

/** One shared, room-scoped connection; no interval reads or loading indicators. */
export function useRoomStatusRealtime(
  storeId: string | undefined,
  roomIds: string[],
  refresh: () => Promise<unknown> | void,
  onStatusChange?: (change: RoomStatusRealtimeChange) => void,
) {
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const changeRef = useRef(onStatusChange);
  changeRef.current = onStatusChange;
  const roomsKey = [...new Set(roomIds)].sort().join(',');

  useEffect(() => {
    if (!storeId || !roomsKey) return;
    const scheduler = createSilentRoomRefresh(() => refreshRef.current(), () => document.visibilityState !== 'hidden');
    const key = `${storeId}:${roomsKey}`;
    let shared = subscriptions.get(key);
    if (!shared) {
      shared = { listeners: new Set(), changeListeners: new Set(), channels: [], ready: false };
      subscriptions.set(key, shared);
      const entry = shared;
      const ids = roomsKey.split(',');
      // Realtime IN filters accept at most 100 values.
      for (let offset = 0; offset < ids.length; offset += 100) {
        const filter = `room_id=in.(${ids.slice(offset, offset + 100).join(',')})`;
        const notify = () => entry.listeners.forEach(listener => listener());
        const changed = (eventType: 'INSERT' | 'UPDATE', next: HousekeepingStatus) => {
          notify();
          entry.changeListeners.forEach(listener => listener({ eventType, next }));
        };
        const channel = supabase.channel(`room-status-${storeId}-${offset}-${crypto.randomUUID()}`)
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'room_daily_status', filter }, payload => changed('INSERT', payload.new as HousekeepingStatus))
          .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'room_daily_status', filter }, payload => changed('UPDATE', payload.new as HousekeepingStatus))
          .subscribe(status => {
            if (status === 'SUBSCRIBED') {
              entry.ready = true;
              // Close the first-read/join race and recover changes missed while disconnected.
              notify();
            }
          });
        entry.channels.push(channel);
      }
    }
    shared.listeners.add(scheduler.schedule);
    const changeListener: ChangeListener = change => changeRef.current?.(change);
    shared.changeListeners.add(changeListener);
    if (shared.ready) scheduler.schedule();
    const resume = () => { if (document.visibilityState !== 'hidden') scheduler.schedule(); };
    window.addEventListener('focus', resume);
    window.addEventListener('online', resume);
    window.addEventListener('booking-changed', scheduler.schedule);
    document.addEventListener('visibilitychange', resume);
    return () => {
      scheduler.dispose();
      window.removeEventListener('focus', resume);
      window.removeEventListener('online', resume);
      window.removeEventListener('booking-changed', scheduler.schedule);
      document.removeEventListener('visibilitychange', resume);
      shared.listeners.delete(scheduler.schedule);
      shared.changeListeners.delete(changeListener);
      if (!shared.listeners.size) {
        shared.channels.forEach(channel => { void supabase.removeChannel(channel); });
        subscriptions.delete(key);
      }
    };
  }, [storeId, roomsKey]);
}