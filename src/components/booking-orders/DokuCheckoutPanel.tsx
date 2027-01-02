import AnkaLoadingIcon from "@/components/AnkaLoadingIcon";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ExternalLink, QrCode, RefreshCw, Timer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { WhatsAppBrandIcon } from "@/components/WhatsAppBrandIcon";
import { paymentWhatsAppCustomerLabel, paymentWhatsAppLink, type PaymentWhatsAppCustomer } from "@/utils/paymentWhatsApp";
import { DOKU_IFRAME_MAX_WIDTH, DOKU_QR_TTL_MS, dokuBrandingCrop, formatDokuQrCountdown } from "@/utils/dokuCheckoutLayout";

export interface DokuCheckoutState {
  orderId: string;
  url: string | null;
  error: string | null;
  invoiceNumber: string | null;
  amount: number | null;
  /** Batas waktu bayar (menit) sesuai pengaturan metode pembayaran outlet. */
  dueMinutes?: number | null | undefined;
  createdAt?: string | null | undefined;
}

interface Props {
  checkout: DokuCheckoutState;
  storeId: string;
  saving: boolean;
  onRetry: () => void;
  onRenew: () => void;
  booking?: boolean | undefined;
  whatsappCustomer?: PaymentWhatsAppCustomer | undefined;
  /** Tampilkan QR saja: tanpa ringkasan pesanan dan tombol tambahan. */
  qrOnly?: boolean | undefined;
  onReceived?: ((receipt: { invoiceNumber: string; amount: number; fullyPaid: boolean }) => Promise<void>) | undefined;
}

export default function DokuCheckoutPanel({ checkout, saving, onRetry, onRenew, qrOnly = false, onReceived, whatsappCustomer }: Props) {
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [paid, setPaid] = useState(false);
  const [fullyPaid, setFullyPaid] = useState(false);
  const [checking, setChecking] = useState(false);
  const checkingRef = useRef(false);
  const receivedInvoice = useRef<string | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [crop, setCrop] = useState(() => dokuBrandingCrop(768));
  const ttl = (checkout.dueMinutes && checkout.dueMinutes > 0 ? checkout.dueMinutes * 60 * 1000 : DOKU_QR_TTL_MS);
  const [left, setLeft] = useState(ttl);
  const whatsappLabel = whatsappCustomer ? paymentWhatsAppCustomerLabel(whatsappCustomer) : null;

  // Zona branding DOKU (bar hitung mundur, pemilih bahasa, logo & nama outlet) dan kartu
  // Order Summary dipotong agar kasir langsung melihat QRIS; ringkasan pesanan ditampilkan
  // ANKA sendiri di bawah QR. Tinggi potongan berubah menurut lebar iframe (maks 700px
  // supaya halaman DOKU selalu memakai tata letak satu kolom).
  useEffect(() => {
    if (!checkout.url) return;
    const box = boxRef.current;
    if (!box) return;
    const apply = () => setCrop(dokuBrandingCrop(Math.min(box.clientWidth, DOKU_IFRAME_MAX_WIDTH)));
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(box);
    return () => observer.disconnect();
  }, [checkout.url]);

  // Hitung mundur QR diganti milik ANKA karena bar DOKU ikut terpotong.
  useEffect(() => {
    if (!checkout.url || paid) return;
    const start = checkout.createdAt ? new Date(checkout.createdAt).getTime() : Date.now();
    const tick = () => setLeft(ttl - (Date.now() - start));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [checkout.url, checkout.createdAt, ttl, paid]);

  const checkPayment = async (notify = false) => {
    if (!checkout.invoiceNumber || checkingRef.current) return;
    checkingRef.current = true;
    setChecking(true);
    try {
      const { data, error } = await supabase.functions.invoke("doku-status", { body: { invoice_number: checkout.invoiceNumber } });
      if (error || data?.error) throw error || new Error(data.error);
      const received = data?.status === "success";
      const settled = received && data?.payment_status === "lunas";
      if (received && onReceived && receivedInvoice.current !== checkout.invoiceNumber) {
        await onReceived({ invoiceNumber: checkout.invoiceNumber, amount: Number(checkout.amount), fullyPaid: settled });
        receivedInvoice.current = checkout.invoiceNumber;
      }
      setPaid(received);
      setFullyPaid(settled);
      if (notify) {
        if (settled) toast.success("Pembayaran sudah diterima. Transaksi LUNAS.");
        else if (received) toast.success("Pembayaran sudah diterima. Sisa tagihan masih belum lunas.");
        else if (data?.status === "failed" || data?.status === "expired") toast.info("Tagihan sudah tidak aktif. Silakan buat QR baru.");
        else toast.info("Pembayaran belum dikonfirmasi DOKU. Silakan tunggu sebentar.");
      }
    } catch {
      if (notify) toast.error("Status pembayaran belum dapat diperiksa. Silakan coba lagi.");
    } finally {
      checkingRef.current = false;
      setChecking(false);
    }
  };

  useEffect(() => {
    if (!checkout.orderId || paid) return;
    void checkPayment();
    const timer = window.setInterval(() => { void checkPayment(); }, 15000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkout.orderId, checkout.invoiceNumber, paid]);

  // QR DOKU kedaluwarsa setelah 60 menit: buat invoice & QR baru otomatis.
  useEffect(() => {
    if (!checkout.url || paid) return;
    const start = checkout.createdAt ? new Date(checkout.createdAt).getTime() : Date.now();
    const timer = window.setTimeout(() => { setLoaded(false); onRenew(); }, Math.max(5000, ttl - (Date.now() - start) + 5000));
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkout.url, checkout.createdAt, ttl, paid]);

  return (
    <div className="flex flex-1 min-h-0 flex-col overflow-hidden rounded-md border bg-background" aria-label="Pembayaran QRIS DOKU">
      {paid ? (
        <div className={`${fullyPaid ? "booking-settled" : ""} flex flex-1 flex-col items-center justify-center gap-3 p-6 text-primary`} role="status">
          <CheckCircle2 className="h-12 w-12" /><p className="text-2xl font-bold">{fullyPaid ? "LUNAS" : "PEMBAYARAN DITERIMA"}</p>
          <p className="text-sm text-foreground">{fullyPaid ? "Pembayaran sudah diterima." : "Pembayaran sebagian sudah diterima; sisa tagihan belum lunas."}</p>
        </div>
      ) : checkout.error ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6">
          <p className="text-sm text-center" role="alert">{checkout.error}</p>
          <Button type="button" onClick={onRetry} disabled={saving}><RefreshCw className="mr-2 h-4 w-4" />Coba lagi</Button>
        </div>
      ) : checkout.url ? (
        <>
          <div className="flex shrink-0 items-center justify-between gap-2 border-b bg-muted/40 px-3 py-1.5 text-xs">
            <span className="font-semibold text-foreground">Pembayaran QRIS</span>
            <span className="flex items-center gap-1 tabular-nums text-muted-foreground">
              <Timer className="h-3 w-3" />QR berlaku {formatDokuQrCountdown(left)}
            </span>
          </div>
          <div ref={boxRef} className="relative flex-1 min-h-0 overflow-hidden bg-background">
            {!loaded && <div className="absolute inset-0 z-10 flex items-center justify-center gap-2 text-sm text-muted-foreground pointer-events-none"><AnkaLoadingIcon className="h-5 w-5" />Memuat pembayaran DOKU…</div>}
            <iframe
              key={reload}
              src={checkout.url}
              title="Pembayaran QRIS DOKU"
              className="absolute inset-x-0 top-0 mx-auto border-0 bg-background"
              style={{ width: `min(100%, ${DOKU_IFRAME_MAX_WIDTH}px)`, height: `calc(100% + ${crop}px)`, transform: `translateY(-${crop}px)` }}
              onLoad={() => setLoaded(true)}
              allow="payment"
              scrolling={qrOnly ? "no" : undefined}
              referrerPolicy="no-referrer"
            />
          </div>
          {!qrOnly && (checkout.invoiceNumber || checkout.amount != null) && (
            <div className="shrink-0 border-t bg-muted/30 px-4 py-3" aria-label="Ringkasan pesanan">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Ringkasan Pesanan</p>
              {checkout.invoiceNumber && (
                <p className="mt-1 break-all text-xs text-muted-foreground">Nomor Invoice: <span className="font-medium text-foreground">{checkout.invoiceNumber}</span></p>
              )}
              {checkout.amount != null && (
                <p className="mt-1 text-xs text-muted-foreground">Total Pembayaran</p>
              )}
              {checkout.amount != null && (
                <p className="text-lg font-bold tabular-nums text-foreground">Rp {checkout.amount.toLocaleString("id-ID")}</p>
              )}
            </div>
          )}
        </>
      ) : (
        <div className="flex flex-1 items-center justify-center gap-2 p-6 text-sm text-muted-foreground" role="status"><AnkaLoadingIcon className="h-5 w-5" />Menyiapkan tagihan DOKU…</div>
      )}
      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t p-2">
        {!qrOnly && <Button variant="ghost" size="sm" disabled={!checkout.url || saving} onClick={() => { setLoaded(false); setReload((value) => value + 1); }}><RefreshCw className="mr-2 h-4 w-4" />Muat ulang</Button>}
        <Button type="button" variant="outline" size="sm" disabled={!checkout.orderId || saving || paid} onClick={() => { setLoaded(false); onRenew(); }}><QrCode className="mr-2 h-4 w-4" />Buat QR baru</Button>
        {whatsappCustomer && <div className="flex min-w-0 items-center gap-2">
          <Button type="button" variant="ghost" size="icon" className="h-11 w-11 shrink-0 [&_svg]:size-8" aria-label="Kirim link pembayaran via WhatsApp" title="Kirim link pembayaran via WhatsApp" disabled={!checkout.url || saving || paid} onClick={() => {
            const href = paymentWhatsAppLink(whatsappCustomer, checkout.url, checkout.amount);
            if (!href) { toast.error("Nomor WhatsApp pelanggan belum valid. Periksa nomor pelanggan terlebih dahulu."); return; }
            window.open(href, "_blank", "noopener,noreferrer");
          }}><WhatsAppBrandIcon className="shrink-0" /></Button>
          {whatsappLabel && <div className="min-w-0 text-left leading-tight" aria-label="Tujuan pesan WhatsApp">
            <p className="max-w-[190px] truncate text-xs font-semibold text-foreground" title={whatsappLabel.name}>{whatsappLabel.name}</p>
            <p className="max-w-[190px] truncate text-xs tabular-nums text-muted-foreground" title={whatsappLabel.phone}>{whatsappLabel.phone}</p>
          </div>}
        </div>}
        <Button type="button" variant="outline" size="sm" disabled={!checkout.orderId || checking || saving} onClick={() => { void checkPayment(true); }}>{checking && <AnkaLoadingIcon className="mr-2 h-4 w-4" />}Cek status pembayaran</Button>
        {!qrOnly && <Button variant="ghost" size="sm" disabled={!checkout.url} onClick={() => { if (checkout.url) window.open(checkout.url, "_blank", "noopener,noreferrer"); }}><ExternalLink className="mr-2 h-4 w-4" />Buka di tab baru</Button>}
      </footer>
    </div>
  );
}
