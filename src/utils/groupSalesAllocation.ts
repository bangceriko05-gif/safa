import { salesBookingPayments, salesBookingTotals } from "./salesBookingTotals";

type GroupSalesBooking = Parameters<typeof salesBookingTotals>[0] & {
  id: string;
  booking_group_id?: string | null | undefined;
  variant_id: string | null;
  payment_method: string;
  payment_method_2: string;
};

// Allocate in cents, with a stable remainder, so filtering/export never creates money.
function split(total: number, count: number): number[] {
  const cents = Math.round(total * 100);
  const base = Math.floor(cents / count);
  const remainder = cents - base * count;
  return Array.from({ length: count }, (_, index) => (base + (index < remainder ? 1 : 0)) / 100);
}

/** Report-only copies: never move payments or change historical booking snapshots in storage. */
export function allocateGroupSales<T extends GroupSalesBooking>(bookings: T[], productTotals: ReadonlyMap<string, number> = new Map()): T[] {
  const groups = new Map<string, T[]>();
  for (const booking of bookings) {
    if (!booking.booking_group_id) continue;
    const members = groups.get(booking.booking_group_id) || [];
    members.push(booking);
    groups.set(booking.booking_group_id, members);
  }
  const allocated = new Map<string, T>();
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    members.sort((a, b) => a.id.localeCompare(b.id));
    const slots = members.map(b => {
      const first = Number(b.price) || 0;
      const second = b.dual_payment ? Number(b.price_2) || 0 : 0;
      const productPaid = salesBookingPayments(b, productTotals.get(b.id) || 0).productPaid;
      const firstProduct = Math.min(first, productPaid);
      return { first: first - firstProduct, second: second - (productPaid - firstProduct), firstProduct, secondProduct: productPaid - firstProduct };
    });
    const firstTotal = slots.reduce((sum, s) => sum + s.first, 0);
    const secondTotal = slots.reduce((sum, s) => sum + s.second, 0);
    const first = split(firstTotal, members.length);
    const second = split(secondTotal, members.length);
    const firstMethod = [...new Set(members.filter(b => b.price > 0 && b.payment_method).map(b => b.payment_method))].join(" / ");
    const secondMethod = [...new Set(members.filter(b => b.dual_payment && b.price_2 > 0 && b.payment_method_2).map(b => b.payment_method_2))].join(" / ");
    const positiveRates = members.filter(b => Number(b.variant_price_override) > 0);
    const historicalOwner = positiveRates[0];
    // Recognize old OTA groups with one per-room snapshot and zero companion rates.
    // Only recover when the saved per-room cost agrees with the pooled room payment.
    const recoverOtaRates = members.every(b => b.variant_id === null && !b.discount_value)
      && positiveRates.length === 1 && historicalOwner !== undefined
      && Math.abs(salesBookingTotals(historicalOwner).roomTotal * members.length - firstTotal - secondTotal) < 0.01;
    members.forEach((b, index) => {
      allocated.set(b.id, {
        ...b,
        price: first[index]! + slots[index]!.firstProduct,
        price_2: second[index]! + slots[index]!.secondProduct,
        dual_payment: secondTotal > 0 || b.dual_payment,
        payment_method: firstMethod || b.payment_method,
        payment_method_2: secondMethod || b.payment_method_2,
        ...(recoverOtaRates && historicalOwner ? { variant_price_override: salesBookingTotals(historicalOwner).roomTotal / (b.duration || 1) } : {}),
      });
    });
  }
  return bookings.map(b => allocated.get(b.id) || b);
}