/** Renew from the current payment draft, never from the previous QR's amount. */
export function bookingDokuCheckoutRequest(bookingId: string, amount: number | undefined, resumeActive: boolean, renew: boolean): { booking_id: string; renew: boolean; resume?: boolean | undefined; amount?: number | undefined } {
  if (resumeActive && !renew) return { booking_id: bookingId, renew, resume: true };
  const roundedAmount = amount == null ? 0 : Math.round(amount);
  return {
    booking_id: bookingId,
    renew,
    ...(Number.isSafeInteger(roundedAmount) && roundedAmount > 0 ? { amount: roundedAmount } : {}),
  };
}