import { describe, expect, test } from 'bun:test';
import { canViewUserProfiles } from './userProfileAccess';

describe('Profil Pengguna access', () => {
  test('Admin may view other profiles', () => { expect(canViewUserProfiles(['admin'], false)).toBe(true); });
  test('Leader may view other profiles', () => { expect(canViewUserProfiles(['leader'], false)).toBe(true); });
  test('Super Admin may view other profiles', () => { expect(canViewUserProfiles(['user'], true)).toBe(true); });
  test('other roles do not inherit access to this menu', () => {
    for (const role of ['user', 'cashier', 'kasir', 'staff', 'owner', 'akuntan']) expect(canViewUserProfiles([role], false)).toBe(false);
    expect(canViewUserProfiles([], false)).toBe(false);
  });
});