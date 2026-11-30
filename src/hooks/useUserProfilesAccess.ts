import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { canViewUserProfiles } from '@/utils/userProfileAccess';

export function useUserProfilesAccess(userId?: string) {
  return useQuery({
    queryKey: ['user-profiles-access', userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await supabase.auth.getUser();
      if (error || !data.user || data.user.id !== userId) return false;
      const [roles, superAdmin] = await Promise.all([
        supabase.from('user_roles').select('role').eq('user_id', data.user.id),
        supabase.rpc('is_super_admin', { _user_id: data.user.id }),
      ]);
      if (roles.error || superAdmin.error) return false;
      return canViewUserProfiles((roles.data ?? []).map(row => row.role), superAdmin.data === true);
    },
  });
}