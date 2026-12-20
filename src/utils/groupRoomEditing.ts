import type { BillingRoom } from './groupBookingBilling';

export function validateGroupRooms(rooms: BillingRoom[], walkIn: boolean): string | null {
  if (!rooms.length) return 'Sisakan minimal satu kamar.';
  if (rooms.some(room => !room.room_id || (walkIn && !room.variant_id))) return 'Lengkapi kamar dan varian pada setiap kamar.';
  if (new Set(rooms.map(room => room.room_id)).size !== rooms.length) return 'Kamar yang sama tidak dapat dipilih lebih dari sekali.';
  if (rooms.some(room => room.variant_price_override != null && (!Number.isFinite(Number(room.variant_price_override)) || Number(room.variant_price_override) < 0))) return 'Harga kamar tidak valid.';
  return null;
}
