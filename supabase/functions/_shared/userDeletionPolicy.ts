export function canPermanentlyDeleteUser(input: {
  actorId: string; targetId: string; actorRoles: readonly string[];
  targetRoles: readonly string[]; isSuperAdmin: boolean; targetIsSuperAdmin: boolean;
  actorStoreIds: readonly string[]; targetStoreIds: readonly string[];
}) {
  if (input.actorId === input.targetId || input.targetIsSuperAdmin) return false;
  if (input.isSuperAdmin) return true;
  if (!input.targetStoreIds.length || input.targetStoreIds.some(id => !input.actorStoreIds.includes(id))) return false;
  if (input.actorRoles.some(role => ['admin', 'owner', 'akuntan'].includes(role))) return true;
  return input.actorRoles.includes('leader') && input.targetRoles.length > 0 && input.targetRoles.every(role => role === 'user');
}

