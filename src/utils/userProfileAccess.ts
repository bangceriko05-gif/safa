export const canViewUserProfiles = (roles: readonly string[], isSuperAdmin: boolean) =>
  isSuperAdmin || roles.some(role => role === 'admin' || role === 'leader');

export const userProfileRoleLabel = (roles: readonly string[]) => {
  const labels: Record<string, string> = { super_admin: 'Super Admin', admin: 'Admin', leader: 'Leader', owner: 'Owner', akuntan: 'Akuntan', user: 'User', cashier: 'Kasir', kasir: 'Kasir', staff: 'Staff' };
  return [...new Set(roles.map(role => labels[role] ?? role))].join(', ') || 'Belum ditetapkan';
};

export interface ViewedUserProfile {
  id: string;
  name: string;
  email: string;
  roleLabel: string;
}