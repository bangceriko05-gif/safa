import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { DEFAULT_HOUSEKEEPING_SOUND_PREFERENCES, type HousekeepingSoundPreferences } from '@/utils/housekeepingNotifications';

export const housekeepingSoundPreferencesKey = (userId: string | null) => ['housekeeping-sound-preferences', userId] as const;

const columns = 'dirty_room_sound_enabled,cleaning_confirmation_sound_enabled,dirty_room_sound_path,cleaning_confirmation_sound_path,dirty_room_sound_name,cleaning_confirmation_sound_name';

export function useHousekeepingSoundPreferences(userId: string | null) {
  return useQuery({
    queryKey: housekeepingSoundPreferencesKey(userId),
    enabled: Boolean(userId),
    queryFn: async (): Promise<HousekeepingSoundPreferences> => {
      if (!userId) return DEFAULT_HOUSEKEEPING_SOUND_PREFERENCES;
      const { data, error } = await supabase.from('notification_preferences').select(columns).eq('user_id', userId).maybeSingle();
      if (error) throw error;
      return data ?? DEFAULT_HOUSEKEEPING_SOUND_PREFERENCES;
    },
  });
}
