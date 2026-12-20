import { describe, expect, it, mock } from 'bun:test';
mock.module('@/integrations/supabase/client', () => ({ supabase: {} }));
import { validateGroupRooms } from './groupRoomEditing';
import { groupBillingTotals, type BillingRoom } from './groupBookingBilling';
const room = (id: string, rate = 100000): BillingRoom => ({ id, room_id: id, variant_id: 'variant', store_id: 'outlet', duration: 1, price: 0, status: 'BO', variant_price_override: rate });
describe('edit kamar grup', () => {
  it('mengizinkan tambah kamar tanpa menggandakan pembayaran', () => {
    const rooms = [{ ...room('1'), price: 100000, payment_method: 'Cash' }, room('2')];
    expect(validateGroupRooms(rooms, true)).toBeNull();
    expect(groupBillingTotals(rooms)).toMatchObject({ total: 200000, paid: 100000, remaining: 100000 });
  });
  it('kamar batal tidak ditagihkan tetapi pembayaran tetap tersimpan', () => {
    expect(groupBillingTotals([{ ...room('1'), status: 'BATAL', price: 100000, payment_method: 'Cash' }, room('2')])).toMatchObject({ total: 100000, paid: 100000, remaining: 0 });
  });
  it('tidak boleh menghapus kamar terakhir', () => { expect(validateGroupRooms([], true)).toBe('Sisakan minimal satu kamar.'); });
  it('kamar tidak boleh ganda', () => { expect(validateGroupRooms([room('1'),room('1')], true)).toBe('Kamar yang sama tidak dapat dipilih lebih dari sekali.'); });
  it('kamar baru harus lengkap', () => { expect(validateGroupRooms([{ ...room('1'), variant_id: null }], true)).toBe('Lengkapi kamar dan varian pada setiap kamar.'); });
  it('tarif historis tidak berubah karena penambahan kamar', () => {
    expect(groupBillingTotals([{ ...room('1',145530), room_variants: { price: 280000, variant_name: 'Baru', booking_duration_type: 'days', booking_duration_value: 1 } },room('2',250000)]).total).toBe(395530);
  });
});
