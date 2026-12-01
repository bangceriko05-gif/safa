import { expect, test } from "bun:test";
import { bookingDokuCheckoutRequest } from "./bookingDokuCheckoutRequest";

test("QRIS baru mengikuti nominal terbaru Rp320.000, bukan QR lama Rp75.000", () => {
  const old = bookingDokuCheckoutRequest("booking", 75000, false, false);
  const renewed = bookingDokuCheckoutRequest("booking", 320000, false, true);
  expect(old.amount).toBe(75000);
  expect(renewed).toEqual({ booking_id: "booking", renew: true, amount: 320000 });
});

test("Total Bayar nol meminta sisa tagihan tersimpan tanpa mengirim nominal QR lama", () => {
  expect(bookingDokuCheckoutRequest("booking", 0, false, true)).toEqual({ booking_id: "booking", renew: true });
});

test("membuka kembali QR aktif tetap melanjutkan invoice yang sama", () => {
  expect(bookingDokuCheckoutRequest("booking", 320000, true, false)).toEqual({ booking_id: "booking", renew: false, resume: true });
});

test("Buat QR baru saat melanjutkan pembayaran menggunakan tagihan terkini", () => {
  expect(bookingDokuCheckoutRequest("booking", undefined, true, true)).toEqual({ booking_id: "booking", renew: true });
  expect(bookingDokuCheckoutRequest("booking", 320000, true, true)).toEqual({ booking_id: "booking", renew: true, amount: 320000 });
});