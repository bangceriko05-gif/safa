import AnkaLoadingIcon from "@/components/AnkaLoadingIcon";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, } from "lucide-react";
import { Button } from "@/components/ui/button";
import DokuCheckoutPanel, { type DokuCheckoutState } from "@/components/booking-orders/DokuCheckoutPanel";
import { supabase } from "@/integrations/supabase/client";
import { functionErrorMessage } from "@/utils/userFacingError";
import { isVerifiedDokuCheckoutUrl } from "@/utils/dokuChannels";
import { fetchGroupBilling } from "@/utils/groupBookingBilling";
import { matchesBookingDokuSettlement, type BookingDokuReceipt } from "@/utils/bookingDokuSettlement";
import { useCashDrawerSound } from "@/hooks/useCashDrawerSound";
import type { PaymentWhatsAppCustomer } from "@/utils/paymentWhatsApp";
import { bookingDokuCheckoutRequest } from "@/utils/bookingDokuCheckoutRequest";

interface Props {
  storeId: string;
  whatsappCustomer?: PaymentWhatsAppCustomer | undefined;
  bookingId: string | null;
  onPrepare: () => Promise<void>;
  preparing: boolean;
  amount?: number | undefined;
  /** Buka kembali tagihan aktif tanpa mengganti nominal atau invoice. */
  resumeActive?: boolean | undefined;
  onReceived?: ((receipt: BookingDokuReceipt) => void) | undefined;
  onComplete?: (() => void | Promise<void>) | undefined;
}

/** QRIS DOKU booking tampil langsung di formulir (menggantikan Bukti Bayar), bukan popup. */
export default function BookingDokuInline({ storeId, bookingId, onPrepare, preparing, amount, resumeActive = false, onReceived, onComplete, whatsappCustomer }: Props) {
  const [checkout, setCheckout] = useState<DokuCheckoutState | null>(null);
  const [saving, setSaving] = useState(false);
  const [received, setReceived] = useState<BookingDokuReceipt | null>(null);
  const playCashDrawer = useCashDrawerSound();
  const completionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const completedInvoice = useRef<string | null>(null);
  const requestVersion = useRef(0);
  const loadingRequest = useRef(false);
  useEffect(() => () => { if (completionTimer.current) clearTimeout(completionTimer.current); }, []);
  const confirmReceipt = async (receipt: BookingDokuReceipt) => {
    if (!bookingId || completedInvoice.current === receipt.invoiceNumber) return;
    const [attemptResult, initial] = await Promise.all([
      supabase.from("doku_booking_attempts").select("booking_id,store_id,invoice_number,amount,status")
        .eq("booking_id", bookingId).eq("store_id", storeId).eq("invoice_number", receipt.invoiceNumber).single(),
      fetchGroupBilling({ id: bookingId, store_id: storeId }),
    ]);
    if (attemptResult.error) throw attemptResult.error;
    const groupId = initial.rooms[0]?.booking_group_id;
    const billing = groupId ? await fetchGroupBilling({ id: bookingId, store_id: storeId, booking_group_id: groupId }) : initial;
    const owner = billing.rooms.find(room => room.id === bookingId);
    if (!matchesBookingDokuSettlement({ bookingId, storeId, invoiceNumber: receipt.invoiceNumber, amount: receipt.amount }, attemptResult.data, owner)) {
      throw new Error("Pembayaran belum sesuai dengan booking, invoice atau nominal tersimpan.");
    }
    const fullyPaid = billing.totals.total > 0 && billing.totals.remaining <= 0;
    if (receipt.fullyPaid && !fullyPaid) throw new Error("Tagihan belum terkonfirmasi lunas.");
    completedInvoice.current = receipt.invoiceNumber;
    onReceived?.({ ...receipt, fullyPaid });
    setReceived({ ...receipt, fullyPaid });
    window.dispatchEvent(new CustomEvent("booking-changed"));
    if (fullyPaid) {
      playCashDrawer();
      completionTimer.current = setTimeout(() => {
        window.dispatchEvent(new CustomEvent("booking-payment-completed", { detail: { bookingId, storeId } }));
        void onComplete?.();
      }, 1800);
    }
  };
  const load = async (renew = false) => {
    if (!bookingId || loadingRequest.current) return;
    loadingRequest.current = true;
    const version = ++requestVersion.current;
    setSaving(true);
    setCheckout({ orderId: bookingId, url: null, error: null, invoiceNumber: null, amount: null });
    try {
      const body = bookingDokuCheckoutRequest(bookingId, amount, resumeActive, renew);
      const { data, error } = await supabase.functions.invoke("doku-booking-checkout", { body });
      if (version !== requestVersion.current) return;
      if (error || data?.error) throw new Error(await functionErrorMessage(error, data, "QRIS belum dapat dibuat. Silakan coba lagi."));
      if (!isVerifiedDokuCheckoutUrl(data?.checkout_url)) throw new Error("Halaman pembayaran DOKU belum tersedia. Silakan coba lagi.");
      if (body.amount != null && Number(data.amount) !== body.amount) throw new Error("Nominal QRIS belum sesuai dengan tagihan terbaru. Silakan buat QR baru.");
      setCheckout({ orderId: bookingId, url: data.checkout_url, error: null, invoiceNumber: data.invoice_number || null, amount: Number(data.amount), dueMinutes: Number(data.due_minutes) || null, createdAt: typeof data.created_at === "string" ? data.created_at : null });
    } catch (error) {
      if (version !== requestVersion.current) return;
      setCheckout({ orderId: bookingId, url: null, error: error instanceof Error ? error.message : "QRIS belum dapat dibuat. Silakan coba lagi.", invoiceNumber: null, amount: null });
    } finally {
      if (version === requestVersion.current) { loadingRequest.current = false; setSaving(false); }
    }
  };
  useEffect(() => {
    setReceived(null);
    completedInvoice.current = null;
    if (completionTimer.current) clearTimeout(completionTimer.current);
    loadingRequest.current = false;
    setSaving(false);
    if (bookingId) void load();
    else setCheckout(null);
    return () => { requestVersion.current += 1; loadingRequest.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingId, storeId]);
  // Total Bayar berubah → buat QR & invoice baru dengan nominal baru (ditunda agar tidak tiap ketikan).
  useEffect(() => {
    if (received || resumeActive || !bookingId || !amount || amount <= 0 || checkout?.amount == null || checkout.amount === Math.round(amount)) return;
    const t = setTimeout(() => void load(), 800);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount, bookingId, checkout?.amount, received, saving, resumeActive]);
  if (received) {
    return received.fullyPaid ? <div className="booking-settled flex items-center gap-2 text-primary" role="status">
      <CheckCircle2 className="h-5 w-5" /><span className="font-semibold">LUNAS</span>
    </div> : null;
  }
  // Stop exposing a scannable old QR while the changed amount is being prepared.
  const panelCheckout = checkout && !resumeActive && amount && amount > 0 && checkout.amount != null && checkout.amount !== Math.round(amount)
    ? { ...checkout, url: null, invoiceNumber: null, amount: null }
    : checkout;
  return <div className="space-y-2">
    <p className="text-sm font-medium leading-none">Pembayaran QRIS DOKU</p>
    <div className={`flex flex-col ${checkout ? "h-[540px]" : "min-h-[160px]"}`}>
      {panelCheckout ? <DokuCheckoutPanel key={panelCheckout.invoiceNumber || "preparing"} checkout={panelCheckout} storeId={storeId} saving={saving} whatsappCustomer={whatsappCustomer} booking qrOnly onReceived={confirmReceipt} onRetry={() => void load()} onRenew={() => void load(true)} /> :
        <div className="flex flex-1 flex-col items-center justify-center gap-4 rounded-md border border-dashed p-6">
          {bookingId || preparing ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><AnkaLoadingIcon className="h-4 w-4" />Menyiapkan QRIS…</p> : <>
            <p className="text-sm text-center text-muted-foreground">Lengkapi data booking, lalu buat QRIS untuk membayar tagihan.</p>
            <Button type="button" disabled={preparing} onClick={() => void onPrepare()}>Simpan booking & tampilkan QRIS</Button>
          </>}
        </div>}
    </div>
  </div>;
}
