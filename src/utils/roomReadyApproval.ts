import { z } from 'zod';
export const roomReadySelectionSchema = z.object({
  cleanerId: z.string().uuid('Pilih petugas yang membersihkan.'),
  criteriaIds: z.array(z.string().uuid()).min(1, 'Pilih minimal satu kriteria pembersihan.').max(100),
});
export const roomReadyApprovalSchema = roomReadySelectionSchema.extend({
  reviewerEmail: z.string().trim().email('Isi email pemeriksa yang valid.').max(255),
  password: z.string().min(1, 'Isi password login pemeriksa.').max(1024),
});
/** Confirming work a cleaner already submitted needs no new selection, only the reviewer's login for ordinary users. */
export const roomReadyReviewerSchema = roomReadyApprovalSchema.pick({ reviewerEmail: true, password: true });
export function validateRoomReadyConfirmation(values: unknown, canApprove: boolean) {
  return (canApprove ? z.object({}) : roomReadyReviewerSchema).safeParse(values);
}
export function isReadyApprover(roles: readonly string[], isSuperAdmin = false): boolean {
  return isSuperAdmin || roles.includes('admin') || roles.includes('leader');
}

export function validateRoomReadySelection(values: unknown, action: 'submit' | 'approve', canApprove: boolean) {
  return (action === 'submit' || canApprove ? roomReadySelectionSchema : roomReadyApprovalSchema).safeParse(values);
}

export const roomReadyAssignmentsSchema = z.object({
  assignments: z.array(z.object({
    criterionId: z.string().uuid(),
    cleanerId: z.string().uuid('Pilih petugas untuk setiap kriteria yang dicentang.'),
  })).min(1, 'Pilih minimal satu kriteria pembersihan.').max(100)
    .refine(items => new Set(items.map(item => item.criterionId)).size === items.length, 'Kriteria tidak boleh berulang.'),
});
export function validateRoomReadyAssignments(values: unknown, action: 'submit' | 'approve', canApprove: boolean) {
  return (action === 'submit' || canApprove ? roomReadyAssignmentsSchema : roomReadyAssignmentsSchema.extend(roomReadyReviewerSchema.shape)).safeParse(values);
}

/** Only changed assignments need the prior-cleaner warning; selecting the same person is not a transfer. */
export function changedCleanerAssignments<T extends { id: string; cleaner_id?: string | undefined }>(criteria: readonly T[], selected: Record<string, string>, fallbackCleanerId: string) {
  return criteria.filter(item => selected[item.id] && selected[item.id] !== (item.cleaner_id || fallbackCleanerId));
}
