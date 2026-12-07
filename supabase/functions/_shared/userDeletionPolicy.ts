export type UserDeletionScope = 'all' | 'outlet';

export interface UserDeletionPolicyInput {
  actorId: string;
  targetId: string;
  actorRoles: readonly string[];
  targetRoles: readonly string[];
  isSuperAdmin: boolean;
  targetIsSuperAdmin: boolean;
  actorStoreIds: readonly string[];
  targetStoreIds: readonly string[];
}

function hasManagementRole(input: UserDeletionPolicyInput) {
  if (input.actorRoles.some(role => ['admin', 'owner', 'akuntan'].includes(role))) return true;
  return input.actorRoles.includes('leader')
    && input.targetRoles.length > 0
    && input.targetRoles.every(role => role === 'user');
}

export function canPermanentlyDeleteUser(input: UserDeletionPolicyInput) {
  if (input.actorId === input.targetId || input.targetIsSuperAdmin) return false;
  if (input.isSuperAdmin) return true;
  if (!input.targetStoreIds.length || input.targetStoreIds.some(id => !input.actorStoreIds.includes(id))) return false;
  return hasManagementRole(input);
}

export function canDeleteUserFromOutlet(input: UserDeletionPolicyInput & { storeId: string }) {
  if (input.actorId === input.targetId || input.targetIsSuperAdmin) return false;
  if (!input.targetStoreIds.includes(input.storeId)) return false;
  if (input.isSuperAdmin) return true;
  return input.actorStoreIds.includes(input.storeId) && hasManagementRole(input);
}
