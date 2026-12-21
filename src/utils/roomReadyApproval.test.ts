import { expect, test } from 'bun:test';
import { isReadyApprover, roomReadyApprovalSchema, validateRoomReadySelection, validateRoomReadyConfirmation } from './roomReadyApproval';
import { userFacingError } from './userFacingError';
const valid = { cleanerId: '11111111-1111-4111-8111-111111111111', criteriaIds: ['22222222-2222-4222-8222-222222222222'], reviewerEmail: 'reviewer@example.com', password: 'valid-test-only' };
test('Set Ready requires a selected cleaner', () => expect(roomReadyApprovalSchema.safeParse({ ...valid, cleanerId: '' }).success).toBe(false));
test('Set Ready requires manually selected criteria', () => expect(roomReadyApprovalSchema.safeParse({ ...valid, criteriaIds: [] }).success).toBe(false));
test('Set Ready requires the reviewers login password', () => expect(roomReadyApprovalSchema.safeParse({ ...valid, password: '' }).success).toBe(false));
test('Admin can approve Set Ready', () => expect(isReadyApprover(['admin'])).toBe(true));
test('Leader can approve Set Ready', () => expect(isReadyApprover(['leader'])).toBe(true));
test('Super Admin can approve Set Ready', () => expect(isReadyApprover([], true)).toBe(true));
test('User cannot approve Set Ready', () => expect(isReadyApprover(['user'])).toBe(false));
test('Akuntan is not a Set Ready password reviewer', () => expect(isReadyApprover(['akuntan'])).toBe(false));
test('A complete cleaner criteria and password selection is accepted', () => expect(roomReadyApprovalSchema.safeParse(valid).success).toBe(true));
test('Wrong reviewer credentials receive a safe actionable explanation', () => expect(userFacingError({ error: 'Email atau password salah. Periksa kembali keduanya.' })).toBe('Email atau password salah. Periksa kembali keduanya.'));

test('Kirim Konfirmasi requires no reviewer password', () => expect(validateRoomReadySelection({ cleanerId: valid.cleanerId, criteriaIds: valid.criteriaIds }, 'submit', false).success).toBe(true));
for (const role of ['admin', 'leader']) {
  test(`${role} approves from their own account without a password`, () => expect(validateRoomReadySelection({ cleanerId: valid.cleanerId, criteriaIds: valid.criteriaIds }, 'approve', isReadyApprover([role])).success).toBe(true));
}
test('verified Super Admin approves without a password', () => expect(validateRoomReadySelection({ cleanerId: valid.cleanerId, criteriaIds: valid.criteriaIds }, 'approve', isReadyApprover([], true)).success).toBe(true));
test('User immediate approval still requires reviewer password', () => expect(validateRoomReadySelection({ ...valid, password: '' }, 'approve', false).success).toBe(false));

test('authorized account confirms submitted cleaning without a password', () => expect(validateRoomReadyConfirmation({}, true).success).toBe(true));
test('User confirming submitted cleaning must enter the reviewer password', () => {
  expect(validateRoomReadyConfirmation({ reviewerEmail: valid.reviewerEmail, password: '' }, false).success).toBe(false);
  expect(validateRoomReadyConfirmation({ reviewerEmail: valid.reviewerEmail, password: valid.password }, false).success).toBe(true);
});
