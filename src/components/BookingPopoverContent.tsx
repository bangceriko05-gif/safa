import AnkaLoadingIcon from "@/components/AnkaLoadingIcon";
import { fetchGroupBilling, billingRoomTotal, type BillingRoom } from "@/utils/groupBookingBilling";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { Edit, Trash2, User, Phone, ChevronDown, Copy, Undo, Shield, Printer, XCircle } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import BookingOrdersSection from "./booking-orders/BookingOrdersSection";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { useStoreFeatures } from "@/hooks/useStoreFeatures";
import FeatureInactiveNotice from "@/components/FeatureInactiveNotice";
import { IdCard } from "lucide-react";
import BookingWhatsAppPhone from "./booking/BookingWhatsAppPhone";
import BookingPaymentWhatsAppIcon from "./booking/BookingPaymentWhatsAppIcon";
import BookingPaymentDialog from "./booking/BookingPaymentDialog";
import { CreditCard } from "lucide-react";
import { printBookingReceipt } from "@/lib/directPrint";

interface BookingPopoverContentProps {
  booking: any;
  nights: number;
  status: string;
  statusColor: string;
  statusColors: Record<string, string>;
  updatingStatus: string | null;
  userRole: string | null;
  hasPermission: (perm: string) => boolean;
  getStatusLabel: (s: string) => string;
  getAvailableStatuses: (s: string) => string[];
  onStatusChange: (bookingId: string, newStatus: string, booking: any) => void;
  onEditBooking: (booking: any) => void;
  onDeleteBooking: (bookingId: string) => void;
  addDays: (date: Date, days: number) => Date;
}

interface BookingProduct {
  id: string;
  product_name: string;
  quantity: number;
  product_price: number;
  subtotal: number;
}

type PaymentDetails = {
  shared: Awaited<ReturnType<typeof fetchGroupBilling>> | null;
  products: BookingProduct[];
  variant: { price: number; booking_duration_type: string | null; booking_duration_value: number | null } | null;
};

// Detail pembayaran disimpan sementara dan bisa dimuat lebih dulu (saat kursor di atas kartu)
// supaya muncul bersamaan dengan popup; data terbaru tetap dimuat ulang di belakang layar.
const paymentDetailsCache = new Map<string, { value?: PaymentDetails | undefined; promise?: Promise<PaymentDetails> | undefined; at: number }>();

export function loadBookingPaymentDetails(booking: any, force = false): Promise<PaymentDetails> {
  const entry = paymentDetailsCache.get(booking.id);
  if (entry?.promise && (!force || Date.now() - entry.at < 3000)) return entry.promise;
  const promise = Promise.all([
    fetchGroupBilling(booking),
    supabase.from("booking_products").select("id, product_name, quantity, product_price, subtotal").eq("booking_id", booking.id),
    booking.variant_id
      ? supabase.from("room_variants").select("price, booking_duration_type, booking_duration_value").eq("id", booking.variant_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]).then(([shared, productsResult, variantResult]) => {
    const value: PaymentDetails = {
      shared,
      products: (shared?.products as BookingProduct[]) || (productsResult.data as BookingProduct[]) || [],
      variant: (variantResult as any).data || null,
    };
    paymentDetailsCache.set(booking.id, { value, promise, at: Date.now() });
    return value;
  });
  promise.catch(() => paymentDetailsCache.delete(booking.id));
  paymentDetailsCache.set(booking.id, { value: entry?.value, promise, at: Date.now() });
  return promise;
}

export default function BookingPopoverContent({
  booking,
  nights,
  status,
  statusColor,
  statusColors,
  updatingStatus,
  userRole,
  hasPermission,
  getStatusLabel,
  getAvailableStatuses,
  onStatusChange,
  onEditBooking,
  onDeleteBooking,
  addDays,
}: BookingPopoverContentProps) {
  const [sharedBilling, setSharedBilling] = useState<Awaited<ReturnType<typeof fetchGroupBilling>> | null>(null);
  const closeDetailRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    const closeAfterPayment = (event: Event) => {
      const detail = (event as CustomEvent<{ bookingId: string; storeId: string }>).detail;
      if (detail?.storeId === booking.store_id) closeDetailRef.current?.click();
    };
    window.addEventListener("booking-payment-completed", closeAfterPayment);
    return () => window.removeEventListener("booking-payment-completed", closeAfterPayment);
  }, [booking.store_id]);
  const [products, setProducts] = useState<BookingProduct[]>([]);
  const [variantPrice, setVariantPrice] = useState<number | null>(null);
  const [variantDurationType, setVariantDurationType] = useState<string | null>(null);
  const [variantDurationValue, setVariantDurationValue] = useState<number | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(() => !paymentDetailsCache.get(booking.id)?.value);
  const [orderBids, setOrderBids] = useState<{ id: string; bid: string | null }[]>([]);
  const { isFeatureEnabled, getFeatureInfo } = useStoreFeatures(booking.store_id);
  const [showPosNotice, setShowPosNotice] = useState(false);
  const [loadingIdentity, setLoadingIdentity] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);

  const openReceipt = (opts?: { orderId?: string | undefined; combined?: boolean | undefined }) => {
    void printBookingReceipt({
      storeId: booking.store_id,
      bookingId: booking.id,
      orderId: opts?.orderId,
      combined: opts?.combined,
    });
  };

  const handleOpenDataId = async () => {
    if (!isFeatureEnabled("pos")) {
      setShowPosNotice(true);
      return;
    }
    setLoadingIdentity(true);
    try {
      let query = supabase
        .from("customers")
        .select("identity_document_url")
        .eq("store_id", booking.store_id)
        .limit(1);
      query = booking.phone
        ? query.eq("phone", booking.phone)
        : query.ilike("name", booking.customer_name || "");
      const { data } = await query;
      const path = data?.[0]?.identity_document_url;
      if (!path) {
        toast.error("Data identitas pelanggan tidak ditemukan");
        return;
      }
      if (String(path).startsWith("http")) {
        window.open(path, "_blank");
        return;
      }
      const { data: signed } = await supabase.storage
        .from("identity-documents")
        .createSignedUrl(path, 3600);
      if (signed?.signedUrl) window.open(signed.signedUrl, "_blank");
      else toast.error("Gagal membuka data identitas");
    } finally {
      setLoadingIdentity(false);
    }
  };

  useEffect(() => {
    fetchPaymentDetails();
    (async () => {
      const { data } = await supabase
        .from("booking_orders")
        .select("id, bid")
        .eq("booking_id", booking.id)
        .order("created_at", { ascending: true });
      setOrderBids(data || []);
    })();
  }, [booking.id]);

  const applyDetails = (details: PaymentDetails) => {
    setSharedBilling(details.shared);
    setProducts(details.products);
    if (details.variant) {
      const override = (booking as any).variant_price_override;
      setVariantPrice(override != null ? Number(override) : details.variant.price);
      setVariantDurationType(details.variant.booking_duration_type || "hours");
      setVariantDurationValue(details.variant.booking_duration_value || 1);
    }
  };

  const fetchPaymentDetails = async () => {
    const cached = paymentDetailsCache.get(booking.id)?.value;
    if (cached) applyDetails(cached);
    setLoadingDetails(!cached);
    try {
      applyDetails(await loadBookingPaymentDetails(booking, true));
    } catch (error) {
      console.error("Error fetching payment details:", error);
    } finally {
      setLoadingDetails(false);
    }
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      minimumFractionDigits: 0,
    }).format(amount);
  };

  // Calculate financial breakdown
  // For monthly/weekly variants, price is per unit (per month/week), not per day
  const financial = sharedBilling?.totals.owner || booking;
  const roomSubtotal = sharedBilling ? sharedBilling.totals.roomTotal : variantPrice
    ? (variantDurationType === "months" || variantDurationType === "weeks")
      ? variantPrice * (variantDurationValue || 1)
      : variantPrice * booking.duration
    : booking.price; // fallback for OTA
  const productTotal = products.reduce((sum, p) => sum + p.subtotal, 0);

  let discountAmount = 0;
  if (booking.discount_value && booking.discount_value > 0) {
    if (booking.discount_type === "percent" || booking.discount_type === "percentage") {
      const base = booking.discount_applies_to === "product" ? productTotal : roomSubtotal;
      discountAmount = Math.round(base * (booking.discount_value / 100));
    } else {
      discountAmount = booking.discount_value;
    }
  }

  if (sharedBilling) discountAmount = sharedBilling.totals.discount;
  const grandTotal = roomSubtotal + productTotal - discountAmount;
  const totalPaid = sharedBilling?.totals.paid ?? (
    (booking.price || 0) +
    (booking.dual_payment && booking.price_2 ? booking.price_2 : 0));
  const remaining = grandTotal - totalPaid;
  const isLunas = totalPaid >= grandTotal && grandTotal > 0;

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between pb-2 border-b">
        <div className="flex items-center gap-2">
          <h3 className="font-bold text-lg">Detail Booking</h3>
          {orderBids.length === 0 ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 w-7 p-0 text-primary"
              aria-label="Cetak nota booking"
              title="Cetak nota booking"
              onClick={(event) => {
                event.stopPropagation();
                openReceipt();
              }}
            >
              <Printer className="h-4 w-4" />
            </Button>
          ) : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 w-7 p-0 text-primary"
                onClick={(e) => e.stopPropagation()}
                aria-label="Pilih nota untuk dicetak"
                title="Pilih nota untuk dicetak"
              >
                <Printer className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="z-[100]" onClick={(e) => e.stopPropagation()}>
              <DropdownMenuItem
                onSelect={() => openReceipt()}
              >
                Booking saja {booking.bid ? `(${booking.bid})` : ""}
              </DropdownMenuItem>
              {orderBids.map((o) => (
                <DropdownMenuItem
                  key={o.id}
                  onSelect={() => openReceipt({ orderId: o.id })}
                >
                  Order {o.bid || o.id.slice(0, 6)}
                </DropdownMenuItem>
              ))}
              {orderBids.length > 0 && (
                <DropdownMenuItem
                  onSelect={() => openReceipt({ combined: true })}
                  className="font-semibold"
                >
                  Gabungkan Semua BID
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          )}
        </div>
        {getAvailableStatuses(status).length > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                disabled={updatingStatus === booking.id}
                className="gap-1 font-semibold h-7 px-2"
                style={{
                  backgroundColor: statusColor,
                  color: status === "CO" || status === "BATAL" ? "#fff" : "#000",
                  borderColor: statusColor,
                }}
              >
                {updatingStatus === booking.id ? (
                  <AnkaLoadingIcon className="h-3 w-3" />
                ) : (
                  <>
                    {status}
                    <ChevronDown className="h-3 w-3" />
                  </>
                )}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="bg-popover z-[100]">
              {getAvailableStatuses(status).map((newStatus) => (
                <DropdownMenuItem
                  key={newStatus}
                  onClick={(e) => {
                    e.stopPropagation();
                    onStatusChange(booking.id, newStatus, booking);
                  }}
                  className={newStatus === "BATAL" ? "text-destructive" : ""}
                >
                  <div
                    className="w-3 h-3 rounded-full mr-2"
                    style={{ backgroundColor: statusColors[newStatus] || "#ccc" }}
                  />
                  {getStatusLabel(newStatus)}
                </DropdownMenuItem>
              ))}
              {(userRole === "admin" || userRole === "owner" || userRole === "akuntan") && (
                <DropdownMenuItem
                  onClick={(e) => {
                    e.stopPropagation();
                    onStatusChange(booking.id, "BO", booking);
                  }}
                  className="text-muted-foreground"
                >
                  <Undo className="h-3 w-3 mr-2" />
                  Reset ke Reservasi
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <div
            className="px-3 py-1 rounded-full text-xs font-bold"
            style={{
              backgroundColor: statusColor,
              color: status === "CO" || status === "BATAL" ? "#fff" : "#000",
            }}
          >
            {status}
          </div>
        )}
      </div>

      {/* Booking ID */}
      {booking.bid && (
        <div className="bg-muted/50 px-3 py-2 rounded">
          <p className="text-xs text-muted-foreground">Booking ID</p>
          <div className="flex items-center justify-between">
            <p className="font-mono font-bold text-primary">{booking.bid}</p>
            <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleOpenDataId();
              }}
              disabled={loadingIdentity}
              className="flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline disabled:opacity-60"
            >
              {loadingIdentity ? (
                <AnkaLoadingIcon className="h-3 w-3" />
              ) : (
                <IdCard className="h-3 w-3" />
              )}
              Data ID
            </button>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 w-6 p-0"
              onClick={(e) => {
                e.stopPropagation();
                navigator.clipboard.writeText(booking.bid || "");
                toast.success("BID berhasil disalin");
              }}
            >
              <Copy className="h-3 w-3" />
            </Button>
            </div>
          </div>
        </div>
      )}

      <Dialog open={showPosNotice} onOpenChange={setShowPosNotice}>
        <DialogContent className="max-w-md">
          <FeatureInactiveNotice
            featureName="Point of Sale"
            price={getFeatureInfo("pos").price}
            description={getFeatureInfo("pos").description}
          />
        </DialogContent>
      </Dialog>

      {/* Customer & Booking Info */}
      <div className="space-y-2">
        <div className="flex items-start gap-2">
          <User className="w-4 h-4 mt-0.5 text-primary" />
          <div className="flex-1">
            <p className="text-xs text-muted-foreground">Nama Tamu</p>
            <p className="font-semibold">{booking.customer_name}</p>
          </div>
        </div>

        <div className="flex items-start gap-2">
          <BookingPaymentWhatsAppIcon booking={booking} disabled={loadingDetails || remaining <= 0 || status === "BATAL"} />
          <div className="flex-1">
            <p className="text-xs text-muted-foreground">No. Telepon</p>
            <BookingWhatsAppPhone booking={booking} icon={false} className="text-sm" />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <p className="text-xs text-muted-foreground">Check-in</p>
            <p className="font-medium text-sm">
              {format(new Date(booking.date), "dd MMM yyyy", { locale: idLocale })}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Check-out</p>
            <p className="font-medium text-sm">
              {format(addDays(new Date(booking.date), nights), "dd MMM yyyy", {
                locale: idLocale,
              })}
            </p>
          </div>
        </div>

        <div>
          <p className="text-xs text-muted-foreground">Durasi</p>
          <p className="font-medium">{nights} malam</p>
        </div>

        {booking.note && (
          <div>
            <p className="text-xs text-muted-foreground">Catatan</p>
            <p className="font-medium text-sm">{booking.note}</p>
          </div>
        )}
      </div>

      <Separator />

      {/* Payment Details */}
      <div className="space-y-2">
        <h4 className="font-semibold text-sm">Detail Pembayaran</h4>

        {loadingDetails ? (
          <div className="flex justify-center py-2">
            <AnkaLoadingIcon className="h-4 w-4 text-muted-foreground" />
          </div>
        ) : (
          <div className="bg-muted/50 rounded-lg p-3 space-y-1.5 text-sm">
            {sharedBilling?.rooms.map((room, index) => <div key={room.id} className="flex justify-between gap-3"><span>Kamar {index + 1} · {room.rooms?.name}</span><span>{formatCurrency(billingRoomTotal(room))}</span></div>)}
            {/* Room Price */}
            <div className="flex justify-between">
              <span className="text-muted-foreground">Harga Kamar</span>
              <span>{formatCurrency(roomSubtotal)}</span>
            </div>

            {/* Products */}
            {products.length > 0 && (
              <>
                {products.map((product) => (
                  <div key={product.id} className="flex justify-between text-xs">
                    <span className="text-muted-foreground">
                      {product.product_name} x{product.quantity}
                    </span>
                    <span>{formatCurrency(product.subtotal)}</span>
                  </div>
                ))}
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Total Produk</span>
                  <span>{formatCurrency(productTotal)}</span>
                </div>
              </>
            )}

            {/* Discount */}
            {discountAmount > 0 && (
              <div className="flex justify-between text-red-600">
                <span>
                  Diskon{" "}
                  {(financial.discount_type === "percent" || financial.discount_type === "percentage")
                    ? `(${financial.discount_value}%)`
                    : ""}
                </span>
                <span>- {formatCurrency(discountAmount)}</span>
              </div>
            )}

            <Separator className="my-1" />

            {/* Grand Total */}
            <div className="flex justify-between font-semibold">
              <span>Total Keseluruhan</span>
              <span>{formatCurrency(grandTotal)}</span>
            </div>

            <Separator className="my-1" />

            {/* Payment 1 */}
            <div className="flex justify-between">
              <span className="text-muted-foreground">
                {financial.dual_payment ? "Pembayaran 1" : "Total Bayar"}
              </span>
              <span>{formatCurrency(sharedBilling?.totals.paid1 ?? booking.price)}</span>
            </div>
            {financial.payment_method && (
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">Metode</span>
                <span>
                  {financial.payment_method}{" "}
                  {financial.reference_no && financial.reference_no !== "-"
                    ? `(${financial.reference_no})`
                    : ""}
                </span>
              </div>
            )}

            {/* Payment 2 */}
            {financial.dual_payment && (
              <>
                <div className="flex justify-between mt-1">
                  <span className="text-muted-foreground">Pembayaran 2</span>
                  <span>
                    {financial.price_2 ? formatCurrency(financial.price_2) : formatCurrency(0)}
                  </span>
                </div>
                {financial.payment_method_2 && (
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">Metode</span>
                    <span>
                      {financial.payment_method_2}{" "}
                      {financial.reference_no_2 ? `(${financial.reference_no_2})` : ""}
                    </span>
                  </div>
                )}

                <Separator className="my-1" />

                <div className="flex justify-between font-semibold">
                  <span>Total Dibayar</span>
                  <span>{formatCurrency(totalPaid)}</span>
                </div>
              </>
            )}

            {/* Remaining */}
            {remaining > 0 && (
              <div className="flex justify-between text-red-600 font-medium">
                <span>Sisa Pembayaran</span>
                <span>{formatCurrency(remaining)}</span>
              </div>
            )}

            {/* Payment Status Badge */}
            <div
              className={cn(
                "text-center py-1.5 mt-1.5 rounded-md font-bold text-sm",
                isLunas
                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400"
                  : "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
              )}
            >
              {isLunas ? "✓ LUNAS" : "✕ BELUM LUNAS"}
            </div>
            {status !== "BATAL" && hasPermission("edit_bookings") && (
              <Button type="button" className="w-full gap-2 mt-2" disabled={isLunas} onClick={event => { event.stopPropagation(); setPaymentOpen(true); }}>
                <CreditCard className="h-4 w-4" />Pembayaran
              </Button>
            )}
          </div>
        )}
      </div>

      <DialogClose ref={closeDetailRef} className="hidden" aria-hidden="true" tabIndex={-1} />
      <BookingPaymentDialog open={paymentOpen} onOpenChange={setPaymentOpen} bookingId={booking.id} initialBilling={sharedBilling} onPaid={fetchPaymentDetails} onComplete={() => closeDetailRef.current?.click()} />
      <Separator />

      {/* Booking Orders */}
      <BookingOrdersSection
        booking={booking}
        canEdit={status !== "BATAL" && hasPermission("edit_bookings")}
      />

      {/* Action Buttons */}
      <div className="flex gap-2 pt-2 border-t">
        {hasPermission("edit_bookings") &&
          (status !== "BATAL" || userRole === "admin" || userRole === "owner" || userRole === "akuntan") && (
            <Button
              size="sm"
              variant="outline"
              className="flex-1"
              onClick={() => onEditBooking(booking)}
            >
              <Edit className="h-3 w-3 mr-1" />
              Edit
            </Button>
          )}
        {status !== "BATAL" &&
          (userRole === "admin" || hasPermission("cancel_bookings") || (hasPermission("cancel_checkout_bookings") && status === "CO")) && (
            <Button
              size="sm"
              variant="destructive"
              className="flex-1"
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onStatusChange(booking.id, "BATAL", booking);
              }}
            >
              <XCircle className="h-3 w-3 mr-1" />
              Batal
            </Button>
          )}
        {status === "BATAL" && userRole !== "admin" && userRole !== "owner" && userRole !== "akuntan" && (
          <div className="flex-1 text-center text-sm text-muted-foreground py-2">
            Booking dibatalkan
          </div>
        )}
      </div>
    </div>
  );
}
