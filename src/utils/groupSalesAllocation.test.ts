import { expect, test } from "bun:test";
import { allocateGroupSales } from "./groupSalesAllocation";
import { salesBookingTotals } from "./salesBookingTotals";

const room = { price: 0, price_2: 0, dual_payment: false, duration: 1,
  variant_id: null, variant_price_override: 0, booking_group_id: "group-4",
  payment_method: "", payment_method_2: "", discount_type: null,
  discount_value: 0, discount_applies_to: null };
const legacy = [
  { ...room, id: "310", price: 582120, variant_price_override: 145530, payment_method: "QRIS" },
  ...["208", "311", "312"].map(id => ({ ...room, id })),
];

test("four-room BID Rp582.120 reports cost and payment Rp145.530 for every room", () => {
  const totals = allocateGroupSales(legacy).map(b => salesBookingTotals(b));
  expect(totals.map(t => t.roomTotal)).toEqual([145530, 145530, 145530, 145530]);
  expect(totals.map(t => t.paid)).toEqual([145530, 145530, 145530, 145530]);
  expect(totals.reduce((sum, t) => sum + t.gross, 0)).toBe(582120);
  expect(totals.reduce((sum, t) => sum + t.paid, 0)).toBe(582120);
  expect(legacy[0]!.price).toBe(582120);
  expect(legacy[1]!.variant_price_override).toBe(0);
});

test("partial group payments are divided without replacing valid historical room costs", () => {
  const bookings = legacy.map((b, i) => ({ ...b, variant_id: "old-variant", variant_price_override: i === 0 ? 280000 : 250000, price: i === 0 ? 200000 : 0 }));
  const result = allocateGroupSales(bookings);
  expect(result.map(b => salesBookingTotals(b).paid)).toEqual([50000, 50000, 50000, 50000]);
  expect(result.map(b => salesBookingTotals(b).roomTotal)).toEqual([280000, 250000, 250000, 250000]);
});

test("already split OTA totals are not multiplied or duplicated", () => {
  const result = allocateGroupSales(legacy.map(b => ({ ...b, price: 145530, variant_price_override: 145530, payment_method: "QRIS" })));
  expect(result.map(b => salesBookingTotals(b).gross)).toEqual([145530, 145530, 145530, 145530]);
  expect(result.reduce((sum, b) => sum + b.price, 0)).toBe(582120);
});

test("dual payment and product revenue stay exact and only room payments are shared", () => {
  const bookings = legacy.map((b, i) => ({ ...b, price: i === 0 ? 120000 : 0, price_2: i === 0 ? 80000 : 0, dual_payment: i === 0, payment_method_2: i === 0 ? "Bank" : "" }));
  const result = allocateGroupSales(bookings, new Map([["310", 20000]]));
  expect(result.map(b => salesBookingTotals(b).paid)).toEqual([65000, 45000, 45000, 45000]);
  expect(result.reduce((sum, b) => sum + salesBookingTotals(b).paid, 0)).toBe(200000);
  expect(result.every(b => b.payment_method_2 === "Bank")).toBe(true);
});

test("rounding keeps an indivisible total exact and unrelated groups stay separate", () => {
  const bookings = legacy.map((b, i) => ({ ...b, price: i === 0 ? 100000.01 : 0 }));
  const result = allocateGroupSales([...bookings, { ...room, id: "other", booking_group_id: "other", price: 90000 }]);
  expect(result.slice(0, 4).map(b => b.price).sort()).toEqual([25000, 25000, 25000, 25000.01]);
  expect(result.slice(0, 4).reduce((sum, b) => sum + b.price, 0)).toBe(100000.01);
  expect(result[4]!.price).toBe(90000);
});

test("a partial OTA payment cannot be used to invent missing historical room rates", () => {
  const result = allocateGroupSales(legacy.map((b, i) => ({ ...b, price: i === 0 ? 100000 : 0 })));
  expect(result.map(b => b.variant_price_override)).toEqual([145530, 0, 0, 0]);
  expect(result.map(b => b.price)).toEqual([25000, 25000, 25000, 25000]);
});