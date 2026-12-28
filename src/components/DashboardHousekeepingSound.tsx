import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useStore } from '@/contexts/StoreContext';
import { useRoomStatusRealtime } from '@/hooks/useRoomStatusRealtime';
import { useHousekeepingSoundAlerts } from '@/hooks/useHousekeepingSoundAlerts';
import { useHousekeepingSoundPreferences } from '@/hooks/useHousekeepingSoundPreferences';
import { canConfirmCleaning, jakartaDate, type HousekeepingStatus } from '@/utils/housekeeping';
import { DEFAULT_HOUSEKEEPING_SOUND_PREFERENCES } from '@/utils/housekeepingNotifications';

const columns = 'id,room_id,date,status,updated_at,updated_by,cleaning_started_at,cleaning_started_by,cleaning_submitted_at,cleaning_ready_requested';

/** Renders nothing: plays the dirty-room and confirmation sounds while the dashboard is open. */
export default function DashboardHousekeepingSound() {
  const { currentStore, isStoreInactive } = useStore();
  const storeId = !isStoreInactive ? currentStore?.id : undefined;
  const [today, setToday] = useState(jakartaDate());
  useEffect(() => {
    const timer = setInterval(() => setToday(jakartaDate()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const { data: identity } = useQuery({
    queryKey: ['housekeeping-sound-identity'],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      const userId = data.session?.user.id ?? null;
      if (!userId) return { userId: null, reviewer: false };
      const [roles, superAdmin] = await Promise.all([
        supabase.from('user_roles').select('role').eq('user_id', userId),
        supabase.rpc('is_super_admin', { _user_id: userId }),
      ]);
      return { userId, reviewer: canConfirmCleaning((roles.data ?? []).map(row => row.role), superAdmin.data === true) };
    },
  });
  const userId = identity?.userId ?? null;
  const { data: preferences = DEFAULT_HOUSEKEEPING_SOUND_PREFERENCES } = useHousekeepingSoundPreferences(userId);

  const { data, refetch } = useQuery({
    queryKey: ['dashboard-housekeeping-sound', storeId, today],
    enabled: Boolean(storeId && userId),
    queryFn: async () => {
      const { data: rooms, error } = await supabase.from('rooms').select('id').eq('store_id', storeId!).order('id');
      if (error) throw error;
      const roomIds = (rooms ?? []).map(room => room.id);
      const rows: HousekeepingStatus[] = [];
      for (let offset = 0; roomIds.length; offset += 1000) {
        const result = await supabase.from('room_daily_status').select(columns).in('room_id', roomIds).eq('date', today).order('id').range(offset, offset + 999);
        if (result.error) throw result.error;
        rows.push(...((result.data ?? []) as HousekeepingStatus[]));
        if ((result.data?.length ?? 0) < 1000) break;
      }
      return { roomIds, rows };
    },
  });

  const handleChange = useHousekeepingSoundAlerts({
    rows: data?.rows,
    scope: `${storeId}:${userId}:${today}`,
    today,
    reviewer: identity?.reviewer ?? false,
    preferences,
  });
  useRoomStatusRealtime(userId ? storeId : undefined, data?.roomIds ?? [], () => refetch(), handleChange);
  return null;
}
