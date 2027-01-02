import AnkaLoadingIcon from "@/components/AnkaLoadingIcon";
import { fetchGroupBilling, billingRoomTotal } from "@/utils/groupBookingBilling";
import { receiptOrderBreakdown, stripAutoOrderNotes } from "@/utils/posOrderCharges";
import { bookingReceiptStay } from "@/utils/bookingReceiptStay";
import { useEffect, useState, useRef } from "react";
import { useSearchParams } from "@/lib/router-compat";
import { supabase } from "@/integrations/supabase/client";
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { printFromReceiptPage } from "@/lib/directPrint";
import { buildBookingReceiptEscPos } from "@/lib/receiptEscPos";

interface BookingData {
  id: string;
  bid: string | null;
  customer_name: string;
  phone: string;
  date: string;
  start_time: string;
  end_time: string;
  duration: number;
  price: number;
  price_2?: number | undefined;
  dual_payment?: boolean | undefined;
  payment_method?: string | undefined;
  payment_method_2?: string | undefined;
  reference_no?: string | undefined;
  reference_no_2?: string | undefined;
  discount_value?: number | undefined;
  discount_type?: string | undefined;
  discount_applies_to?: string | undefined;
  note?: string | undefined;
  status?: string | undefined;
  payment_status?: string | undefined;
  created_at: string;
  room_name: string;
  variant_name?: string | undefined;
  variant_price?: number | undefined;
  store_id: string;
  duration_unit?: string | undefined;
  checkout_date?: Date | undefined;
}

interface PrintSettings {
  paper_size: string;
  logo_url: string | null;
  business_name: string | null;
  business_address: string | null;
  business_phone: string | null;
  manager_name: string | null;
  footer_text: string | null;
  show_logo: boolean;
  show_manager_signature: boolean;
  show_qr_code: boolean;
}

interface BookingProduct {
  product_name: string;
  quantity: number;
  product_price: number;
  subtotal: number;
  product_id?: string | null | undefined;
  free_ppn?: boolean | undefined;
}

/** Tandai item pesanan yang produknya tidak kena PPN, hanya bila PPN pesanan aktif. */
async function markFreePpn(items: BookingProduct[], taxActive: boolean): Promise<BookingProduct[]> {
  const ids = Array.from(new Set(items.map((i) => i.product_id).filter(Boolean))) as string[];
  if (!taxActive || ids.length === 0) return items;
  const { data: prods } = await supabase.from("products").select("id, tax_enabled").in("id", ids);
  const { data: vars } = await supabase.from("product_variants").select("id, product_id").in("id", ids);
  const taxed = new Map<string, boolean>();
  (prods || []).forEach((p: any) => taxed.set(p.id, !!p.tax_enabled));
  const missingParents = (vars || []).map((v: any) => v.product_id).filter((id: string) => !taxed.has(id));
  if (missingParents.length) {
    const { data: parents } = await supabase.from("products").select("id, tax_enabled").in("id", missingParents);
    (parents || []).forEach((p: any) => taxed.set(p.id, !!p.tax_enabled));
  }
  (vars || []).forEach((v: any) => { if (taxed.has(v.product_id)) taxed.set(v.id, taxed.get(v.product_id)!); });
  return items.map((i) => (i.product_id && taxed.has(i.product_id) ? { ...i, free_ppn: !taxed.get(i.product_id) } : i));
}

export default function BookingReceipt() {
  const [searchParams] = useSearchParams();
  const bookingId = searchParams.get("id");
  const orderId = searchParams.get("order");
  const combined = searchParams.get("combined") === "1";
  
  const [sharedBilling, setSharedBilling] = useState<Awaited<ReturnType<typeof fetchGroupBilling>> | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [booking, setBooking] = useState<BookingData | null>(null);
  const [printSettings, setPrintSettings] = useState<PrintSettings | null>(null);
  const [products, setProducts] = useState<BookingProduct[]>([]);
  const [storeName, setStoreName] = useState<string>("");
  const [deposit, setDeposit] = useState<{ deposit_type: string; amount: number | null; identity_type: string | null; identity_owner_name: string | null; notes: string | null } | null>(null);
  const [orderOnlyMode, setOrderOnlyMode] = useState(false);
  const [overrideBid, setOverrideBid] = useState<string | null>(null);
  const [orderExtraTotal, setOrderExtraTotal] = useState(0);
  const [orderExtraPaid, setOrderExtraPaid] = useState(0);
  const [orderServiceCharge, setOrderServiceCharge] = useState(0);
  const [orderServiceChargeInfo, setOrderServiceChargeInfo] = useState<{ type: string | null; value: number | null } | null>(null);
  const [orderTax, setOrderTax] = useState<{ amount: number; rate: number | null }>({ amount: 0, rate: null });
  const [orderOther, setOrderOther] = useState(0);
  const receiptRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!bookingId && !orderId) return;
    let ran = false;
    const doFetch = () => {
      if (ran) return;
      ran = true;
      if (bookingId) fetchData();
      else if (orderId) fetchOrderOnly();
    };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => {
      if (session) doFetch();
    });
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) doFetch();
      else {
        // No session (opened in a fresh tab without auth) — try anyway; RLS may still allow it.
        doFetch();
      }
    });
    return () => subscription.unsubscribe();
  }, [bookingId, orderId]);

  const fetchOrderOnly = async () => {
    if (!orderId) return;
    setIsLoading(true);
    try {
      const { data: ord, error: ordErr } = await supabase
        .from("booking_orders")
        .select("*")
        .eq("id", orderId)
        .single();
      if (ordErr) throw ordErr;

      // If this order is tied to a booking, delegate to standard flow via bookingId
      if ((ord as any)?.booking_id) {
        // Re-run standard fetch with bookingId synthesized
        (window as any).__syntheticBookingId = (ord as any).booking_id;
      }

      const storeId = ord.store_id;

      if (storeId) {
        const { data: storeData } = await supabase
          .from("stores").select("name").eq("id", storeId).single();
        setStoreName(storeData?.name || "");

        const { data: settingsData } = await supabase
          .from("print_settings").select("*").eq("store_id", storeId).maybeSingle();
        setPrintSettings(settingsData ? settingsData : {
          paper_size: "80mm",
          logo_url: null,
          business_name: null,
          business_address: null,
          business_phone: null,
          manager_name: null,
          footer_text: "Terima kasih atas kunjungan Anda!",
          show_logo: true,
          show_manager_signature: true,
          show_qr_code: false,
        });
      }

      const { data: oItems } = await supabase
        .from("booking_order_items")
        .select("product_id, product_name, quantity, unit_price, subtotal")
        .eq("booking_order_id", orderId);
      setProducts(await markFreePpn((oItems || []).map((it: any) => ({
        product_id: it.product_id,
        product_name: it.product_name,
        quantity: Number(it.quantity),
        product_price: Number(it.unit_price),
        subtotal: Number(it.subtotal),
      })), Number((ord as any).tax_rate || 0) > 0));

      setOrderOnlyMode(true);
      if (ord.bid) setOverrideBid(ord.bid);
      setOrderExtraTotal(Number(ord.total_amount || 0));
      setOrderExtraPaid(Number(ord.amount || 0) + (ord.dual_payment ? Number(ord.amount_2 || 0) : 0));
      setOrderServiceCharge(Number((ord as any).service_charge || 0));
      setOrderServiceChargeInfo({
        type: (ord as any).service_charge_type || null,
        value: (ord as any).service_charge_value ?? null,
      });
      {
        const itemsSub = (oItems || []).reduce((s: number, it: any) => s + Number(it.subtotal || 0), 0);
        const b = receiptOrderBreakdown([ord as any], itemsSub);
        setOrderTax({ amount: b.tax, rate: (ord as any).tax_rate ?? null });
        setOrderOther(b.other);
      }

      // Synthesize a minimal booking object so the render path works
      setBooking({
        id: ord.id,
        bid: ord.bid,
        customer_name: "-",
        phone: "-",
        date: ord.date || (ord.created_at as any),
        start_time: "",
        end_time: "",
        duration: 0,
        price: 0,
        payment_method: undefined,
        payment_method_2: undefined,
        reference_no: undefined,
        reference_no_2: undefined,
        dual_payment: false,
        price_2: ord.dual_payment ? Number(ord.amount_2 || 0) : 0,
        note: stripAutoOrderNotes(ord.note) || undefined,
        status: undefined,
        payment_status: ord.payment_status || undefined,
        created_at: ord.created_at as any,
        room_name: "",
        store_id: storeId,
        duration_unit: "hari",
      } as any);
    } catch (e) {
      console.error("Error fetching order:", e);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchData = async () => {
    if (!bookingId) return;
    setIsLoading(true);

    try {
      // Fetch booking
      const { data: bookingData, error: bookingError } = await supabase
        .from("bookings")
        .select(`
          *,
          rooms (name, store_id)
        `)
        .eq("id", bookingId)
        .single();

      if (bookingError) throw bookingError;

      // Fetch variant name if exists
      let variantName = undefined;
      let variantPrice = undefined;
      if (bookingData.variant_id) {
        const { data: variantData } = await supabase
          .from("room_variants")
          .select("variant_name, price, booking_duration_type")
          .eq("id", bookingData.variant_id)
          .single();
        variantName = variantData?.variant_name;
        variantPrice = variantData?.price;
        // Dynamic price override locks the price at booking time
        // Nilai transaksi selalu mengutamakan snapshot booking, bukan tarif varian terbaru.
        variantPrice = (bookingData as any).variant_price_override != null
          ? Number((bookingData as any).variant_price_override)
          : variantData?.price;
      }

      const storeId = bookingData.store_id || bookingData.rooms?.store_id;
      let calendarType: string | null = null;

      // Fetch store name
      if (storeId) {
        const { data: storeData } = await supabase
          .from("stores")
          .select("name, calendar_type")
          .eq("id", storeId)
          .single();
        setStoreName(storeData?.name || "");
        calendarType = storeData?.calendar_type || null;
      }

      // Fetch print settings
      if (storeId) {
        const { data: settingsData } = await supabase
          .from("print_settings")
          .select("*")
          .eq("store_id", storeId)
          .maybeSingle();

        if (settingsData) {
          setPrintSettings(settingsData);
        } else {
          // Default settings
          setPrintSettings({
            paper_size: "80mm",
            logo_url: null,
            business_name: storeName || null,
            business_address: null,
            business_phone: null,
            manager_name: null,
            footer_text: "Terima kasih atas kunjungan Anda!",
            show_logo: true,
            show_manager_signature: true,
            show_qr_code: false,
          });
        }
      }

      // Fetch products
      const { data: productsData } = await supabase
        .from("booking_products")
        .select("product_name, quantity, product_price, subtotal")
        .eq("booking_id", bookingId);

      const shared = !orderId ? await fetchGroupBilling(bookingData) : null;
      setSharedBilling(shared);
      let mergedProducts = (shared?.products || productsData || []) as BookingProduct[];

      let orderTaxActive = false;
      if (orderId) {
        // Order-only receipt: replace products with this order's items
        const { data: ord } = await supabase
          .from("booking_orders")
          .select("id, bid, total_amount, amount, amount_2, dual_payment, service_charge, service_charge_type, service_charge_value, tax_amount, tax_rate")
          .eq("id", orderId)
          .maybeSingle();
        const { data: oItems } = await supabase
          .from("booking_order_items")
          .select("product_id, product_name, quantity, unit_price, subtotal")
          .eq("booking_order_id", orderId);
        orderTaxActive = Number((ord as any)?.tax_rate || 0) > 0;
        mergedProducts = (oItems || []).map((it: any) => ({
          product_id: it.product_id,
          product_name: it.product_name,
          quantity: Number(it.quantity),
          product_price: Number(it.unit_price),
          subtotal: Number(it.subtotal),
        }));
        setOrderOnlyMode(true);
        if (ord?.bid) setOverrideBid(ord.bid);
        setOrderExtraTotal(Number(ord?.total_amount || 0));
        setOrderExtraPaid(Number(ord?.amount || 0) + (ord?.dual_payment ? Number(ord?.amount_2 || 0) : 0));
        setOrderServiceCharge(Number((ord as any)?.service_charge || 0));
        setOrderServiceChargeInfo({
          type: (ord as any)?.service_charge_type || null,
          value: (ord as any)?.service_charge_value ?? null,
        });
        {
          const itemsSub = (oItems || []).reduce((s: number, it: any) => s + Number(it.subtotal || 0), 0);
          const b = receiptOrderBreakdown(ord ? [ord as any] : [], itemsSub);
          setOrderTax({ amount: b.tax, rate: (ord as any)?.tax_rate ?? null });
          setOrderOther(b.other);
        }
      } else if (combined) {
        // Combined: include all orders' items
        const { data: ords } = await supabase
          .from("booking_orders")
          .select("id, total_amount, amount, amount_2, dual_payment, service_charge, tax_amount, tax_rate")
          .eq("booking_id", bookingId);
        const ordIds = (ords || []).map((o: any) => o.id);
        let combinedItemsSub = 0;
        if (ordIds.length > 0) {
          const { data: oItems } = await supabase
            .from("booking_order_items")
            .select("product_id, product_name, quantity, unit_price, subtotal")
            .in("booking_order_id", ordIds);
          combinedItemsSub = (oItems || []).reduce((s: number, it: any) => s + Number(it.subtotal || 0), 0);
          mergedProducts = [
            ...mergedProducts,
            ...(oItems || []).map((it: any) => ({
              product_id: it.product_id,
              product_name: it.product_name,
              quantity: Number(it.quantity),
              product_price: Number(it.unit_price),
              subtotal: Number(it.subtotal),
            })),
          ];
        }
        orderTaxActive = (ords || []).some((o: any) => Number(o.tax_rate || 0) > 0);
        const extraTotal = (ords || []).reduce((s: number, o: any) => s + Number(o.total_amount || 0), 0);
        const extraPaid = (ords || []).reduce(
          (s: number, o: any) => s + Number(o.amount || 0) + (o.dual_payment ? Number(o.amount_2 || 0) : 0),
          0
        );
        setOrderExtraTotal(extraTotal);
        setOrderExtraPaid(extraPaid);
        setOrderServiceCharge(
          (ords || []).reduce((s: number, o: any) => s + Number(o.service_charge || 0), 0)
        );
        const b = receiptOrderBreakdown((ords || []) as any[], combinedItemsSub);
        const rates = Array.from(new Set((ords || []).filter((o: any) => Number(o.tax_amount || 0) > 0).map((o: any) => Number(o.tax_rate || 0))));
        setOrderTax({ amount: b.tax, rate: rates.length === 1 ? rates[0] : null });
        setOrderOther(b.other);
      }

      setProducts(await markFreePpn(mergedProducts, orderTaxActive));

      // Fetch active deposit for the room
      if (bookingData.room_id) {
        const { data: depositData } = await supabase
          .from("room_deposits")
          .select("deposit_type, amount, identity_type, identity_owner_name, notes")
          .eq("room_id", bookingData.room_id)
          .eq("status", "active")
          .maybeSingle();
        setDeposit(depositData);
      }

      const stay = bookingReceiptStay(bookingData, calendarType);
      setBooking({
        ...bookingData,
        ...(shared?.rooms.length && shared.rooms.length > 1 && shared.totals.owner ? {
          price: shared.totals.paid1, price_2: shared.totals.paid2,
          dual_payment: Boolean(shared.totals.owner.dual_payment),
          payment_method: shared.totals.owner.payment_method || undefined,
          payment_method_2: shared.totals.owner.payment_method_2 || undefined,
          discount_type: shared.totals.owner.discount_type || undefined,
          discount_value: shared.totals.discount,
        } : {}),
        room_name: bookingData.rooms?.name || "Unknown",
        variant_name: variantName,
        variant_price: variantPrice,
        duration_unit: stay.unit,
        checkout_date: stay.checkout,
        store_id: storeId,
      });
    } catch (error) {
      console.error("Error fetching data:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      minimumFractionDigits: 0,
    }).format(amount);
  };

  const getRoomSubtotal = () => {
    if (!booking) return 0;
    if (orderOnlyMode) return 0;
    if (sharedBilling) return sharedBilling.totals.roomTotal;
    return booking.price;
  };

  const calculateDiscount = () => {
    if (sharedBilling && !orderOnlyMode) return sharedBilling.totals.discount;
    if (!booking || !booking.discount_value || booking.discount_value <= 0) return 0;
    
    const roomSubtotal = getRoomSubtotal();
    const productTotal = products.reduce((sum, p) => sum + p.subtotal, 0);
    
    if (booking.discount_type === "percentage" || booking.discount_type === "percent") {
      const base = booking.discount_applies_to === "product" ? productTotal : roomSubtotal;
      return Math.round(base * (booking.discount_value / 100));
    }
    return booking.discount_value;
  };

  const calculateDepositAmount = () => {
    if (!deposit) return 0;
    if (deposit.deposit_type === "Uang") return deposit.amount || 0;
    return 0;
  };

  const getTotalPaid = () => {
    if (!booking) return 0;
    return (booking.price || 0) + (booking.dual_payment && booking.price_2 ? booking.price_2 : 0);
  };

  const calculateGrandTotal = () => {
    if (!booking) return 0;
    const roomSubtotal = getRoomSubtotal();
    const productsTotal = products.reduce((sum, p) => sum + p.subtotal, 0);
    const discount = calculateDiscount();
    const orderCharges = orderServiceCharge + orderTax.amount + orderOther;
    if (orderOnlyMode) return productsTotal + orderCharges;
    return roomSubtotal + productsTotal - discount + orderCharges;
  };

  const getStatusLabel = (status: string | null | undefined) => {
    switch (status) {
      case "BO": return "Reservasi";
      case "CI": return "Check In";
      case "CO": return "Check Out";
      case "BATAL": return "BATAL";
      default: return "Reservasi";
    }
  };

  const handlePrint = () => {
    if (!booking) {
      window.print();
      return;
    }
    const grandTotal = calculateGrandTotal();
    const paid1 = orderOnlyMode ? 0 : (booking.price || 0);
    const paid2 = orderOnlyMode ? 0 : (booking.dual_payment ? (booking.price_2 || 0) : 0);
    const totalBayar = paid1 + paid2 + (orderOnlyMode || combined ? orderExtraPaid : 0);
    const payments: { label: string; method: string; amount: number; ref?: string | null | undefined }[] = [];
    if (booking.payment_method) {
      payments.push({ label: "Pembayaran 1:", method: booking.payment_method, amount: paid1, ref: booking.reference_no });
    }
    if (booking.dual_payment && booking.payment_method_2) {
      payments.push({ label: "Pembayaran 2:", method: booking.payment_method_2, amount: paid2, ref: booking.reference_no_2 });
    }
    void printFromReceiptPage({
      storeId: booking.store_id,
      buildBytes: (config) =>
        buildBookingReceiptEscPos(
          {
            header: {
              businessName: printSettings?.business_name || storeName || "ANKA PMS",
              businessAddress: printSettings?.business_address,
              businessPhone: printSettings?.business_phone,
              managerName: printSettings?.manager_name,
              showManagerSignature: printSettings?.show_manager_signature,
              footerText: printSettings?.footer_text,
            },
            title: orderOnlyMode ? "NOTA ORDER" : combined ? "NOTA GABUNGAN" : "NOTA BOOKING",
            bid: overrideBid || booking.bid,
            createdAt: booking.created_at,
            customerName: booking.customer_name,
            phone: booking.phone,
            statusLabel: getStatusLabel(booking.status),
            orderOnlyMode,
            checkInDate: booking.date,
            checkOutDate: booking.checkout_date || new Date(booking.date),
            duration: booking.duration,
            durationUnit: booking.duration_unit,
            roomName: booking.room_name,
            variantName: booking.variant_name,
            multiRooms:
              !orderOnlyMode && sharedBilling && sharedBilling.rooms.length > 1
                ? sharedBilling.rooms.map((r, i) => ({
                    label: `Kamar ${i + 1} ${r.rooms?.name || ""} ${r.duration}${booking.duration_unit === "jam" ? "j" : "m"}`,
                    amount: billingRoomTotal(r),
                  }))
                : undefined,
            roomSubtotal: getRoomSubtotal(),
            products: products.map((p) => ({
              name: p.product_name,
              quantity: p.quantity,
              subtotal: p.subtotal,
              freePpn: p.free_ppn,
            })),
            discountAmount: calculateDiscount(),
            discountLabel: booking.discount_type === "percent" ? `Diskon (${booking.discount_value}%)` : "Diskon",
            deposit: deposit
              ? {
                  label: `Deposito (${deposit.deposit_type === "Uang" ? "Uang" : `Identitas - ${deposit.identity_type || ""}`})`,
                  amount: calculateDepositAmount(),
                }
              : null,
            serviceCharge:
              orderServiceCharge > 0
                ? {
                    label:
                      orderServiceChargeInfo?.type === "percent" && orderServiceChargeInfo?.value != null
                        ? `Service Charge (${orderServiceChargeInfo.value}%)`
                        : "Service Charge",
                    amount: orderServiceCharge,
                  }
                : null,
            tax: orderTax.amount > 0 ? { label: `PPN${orderTax.rate ? ` (${orderTax.rate}%)` : ""}`, amount: orderTax.amount } : null,
            orderOther: orderOther !== 0 ? { label: orderOther < 0 ? "Diskon Transaksi" : "Biaya Lain", amount: orderOther } : null,
            grandTotal,
            isLunas: totalBayar >= grandTotal,
            payments,
            totalPaid: totalBayar,
            remaining: Math.max(0, grandTotal - totalBayar),
            note: booking.note,
          },
          config
        ),
    });
  };

  const getPaperWidth = () => {
    switch (printSettings?.paper_size) {
      case "58mm": return "58mm";
      case "80mm": return "80mm";
      case "A5": return "148mm";
      case "A4": return "210mm";
      default: return "80mm";
    }
  };

  if (isLoading) {
    return (
      <div className="flex justify-center items-center min-h-screen">
        <AnkaLoadingIcon className="h-12 w-12 text-primary" />
      </div>
    );
  }

  if (!booking) {
    return (
      <div className="flex justify-center items-center min-h-screen">
        <p className="text-muted-foreground">Booking tidak ditemukan</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-100 p-4 print:p-0 print:bg-white">
      {/* Print Controls - Hidden when printing */}
      <div className="max-w-md mx-auto mb-4 print:hidden flex gap-2">
        <Button onClick={handlePrint} className="flex-1">
          🖨️ Print Nota
        </Button>
        <Button variant="outline" onClick={() => window.close()}>
          Tutup
        </Button>
      </div>

      {/* Receipt */}
      <div
        ref={receiptRef}
        data-receipt
        className="print-area bg-white mx-auto shadow-lg print:shadow-none"
        style={{
          width: getPaperWidth(),
          maxWidth: "100%",
          padding: printSettings?.paper_size === "58mm" ? "8px" : "16px",
          fontFamily: "monospace",
        }}
      >
        {/* Header with Logo */}
        {printSettings?.show_logo && printSettings?.logo_url && (
          <div className="text-center mb-3">
            <img
              src={printSettings.logo_url}
              alt="Logo"
              className="mx-auto"
              style={{
                maxHeight: printSettings.paper_size === "58mm" ? "40px" : "60px",
                maxWidth: "80%",
              }}
            />
          </div>
        )}

        {/* Business Info */}
        <div className="text-center mb-3">
          <h1
            className="font-bold"
            style={{
              fontSize: printSettings?.paper_size === "58mm" ? "12px" : "14px",
            }}
          >
            {printSettings?.business_name || storeName || "Treebox"}
          </h1>
          {printSettings?.business_address && (
            <p
              className="text-gray-600"
              style={{
                fontSize: printSettings?.paper_size === "58mm" ? "9px" : "10px",
              }}
            >
              {printSettings.business_address}
            </p>
          )}
          {printSettings?.business_phone && (
            <p
              className="text-gray-600"
              style={{
                fontSize: printSettings?.paper_size === "58mm" ? "9px" : "10px",
              }}
            >
              Tel: {printSettings.business_phone}
            </p>
          )}
        </div>

        {/* Divider */}
        <div
          className="border-t border-dashed border-gray-400 my-2"
          style={{ borderTopWidth: "1px" }}
        />

        {/* Receipt Title and BID */}
        <div className="text-center mb-2">
          <p
            className="font-bold"
            style={{
              fontSize: printSettings?.paper_size === "58mm" ? "11px" : "13px",
            }}
          >
            {orderOnlyMode ? "NOTA ORDER" : combined ? "NOTA GABUNGAN" : "NOTA BOOKING"}
          </p>
          {(overrideBid || booking.bid) && (
            <p
              className="font-mono"
              style={{
                fontSize: printSettings?.paper_size === "58mm" ? "10px" : "12px",
              }}
            >
              No: {overrideBid || booking.bid}
            </p>
          )}
          <p
            className="text-gray-600"
            style={{
              fontSize: printSettings?.paper_size === "58mm" ? "9px" : "10px",
            }}
          >
            {format(new Date(booking.created_at), "dd/MM/yyyy HH:mm", { locale: idLocale })}
          </p>
        </div>

        {/* Divider */}
        <div
          className="border-t border-dashed border-gray-400 my-2"
          style={{ borderTopWidth: "1px" }}
        />

        {/* Customer Info */}
        <div
          className="mb-2"
          style={{
            fontSize: printSettings?.paper_size === "58mm" ? "9px" : "11px",
          }}
        >
          <div className="flex justify-between">
            <span>Pelanggan:</span>
            <span className="font-semibold text-right">{booking.customer_name}</span>
          </div>
          <div className="flex justify-between">
            <span>Telepon:</span>
            <span>{booking.phone}</span>
          </div>
          <div className="flex justify-between">
            <span>Status:</span>
            <span className="font-semibold">{getStatusLabel(booking.status)}</span>
          </div>
        </div>

        {/* Divider */}
        <div
          className="border-t border-dashed border-gray-400 my-2"
          style={{ borderTopWidth: "1px" }}
        />

        {/* Booking Details */}
        {!orderOnlyMode && (<div
          className="mb-2"
          style={{
            fontSize: printSettings?.paper_size === "58mm" ? "9px" : "11px",
          }}
        >
          <div className="flex justify-between">
            <span>Tanggal Check In:</span>
            <span>{format(new Date(booking.date), "dd MMMM yyyy", { locale: idLocale })}</span>
          </div>
          <div className="flex justify-between">
            <span>Tanggal Check Out:</span>
            <span>
              {format(booking.checkout_date || new Date(booking.date), "dd MMMM yyyy", { locale: idLocale })}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Durasi:</span>
            <span>{booking.duration} {booking.duration_unit === "jam" ? "jam" : "malam"}</span>
          </div>
          <div className="flex justify-between">
            <span>Ruangan:</span>
            <span className="font-semibold">{booking.room_name}</span>
          </div>
          {booking.variant_name && (
            <div className="flex justify-between">
              <span>Tipe Room:</span>
              <span>{booking.variant_name}</span>
            </div>
          )}
        </div>)}

        {/* Divider */}
        <div
          className="border-t border-dashed border-gray-400 my-2"
          style={{ borderTopWidth: "1px" }}
        />

        {/* Items */}
        <div
          className="mb-2"
          style={{
            fontSize: printSettings?.paper_size === "58mm" ? "9px" : "11px",
          }}
        >
          {!orderOnlyMode && sharedBilling && sharedBilling.rooms.length > 1 && sharedBilling.rooms.map((room, index) => <div key={room.id} className="flex justify-between mb-1"><span>Kamar {index + 1} · {room.rooms?.name} · {room.duration} {booking.duration_unit === "jam" ? "jam" : "malam"}</span><span>{formatCurrency(billingRoomTotal(room))}</span></div>)}
          {!orderOnlyMode && (<div className="flex justify-between mb-1">
            <span>Total Biaya</span>
            <span>{formatCurrency(getRoomSubtotal())}</span>
          </div>)}

          {/* Products */}
          {products.length > 0 && (
            <>
              {products.map((product, index) => (
                <div key={index} className="flex justify-between">
                  <span>
                    {product.product_name} x{product.quantity}
                    {product.free_ppn && (
                      <span className="block text-[10px] leading-tight text-gray-500">(free ppn)</span>
                    )}
                  </span>
                  <span>{formatCurrency(product.subtotal)}</span>
                </div>
              ))}
            </>
          )}

          {/* Discount */}
          {calculateDiscount() > 0 && (
            <div className="flex justify-between text-gray-600">
              <span>
                Diskon
                {booking.discount_type === "percent" ? ` (${booking.discount_value}%)` : ""}
              </span>
              <span>-{formatCurrency(calculateDiscount())}</span>
            </div>
          )}

          {/* Deposit */}
          {deposit && (
            <div className="flex justify-between">
              <span>
                Deposito ({deposit.deposit_type === "Uang" ? "Uang" : `Identitas - ${deposit.identity_type || ""}`})
              </span>
              <span>{formatCurrency(calculateDepositAmount())}</span>
            </div>
          )}

          {/* Service Charge (POS) */}
          {orderServiceCharge > 0 && (
            <div className="flex justify-between">
              <span>
                Service Charge
                {orderServiceChargeInfo?.type === "percent" && orderServiceChargeInfo?.value != null
                  ? ` (${orderServiceChargeInfo.value}%)`
                  : ""}
              </span>
              <span>{formatCurrency(orderServiceCharge)}</span>
            </div>
          )}

          {/* PPN (POS) */}
          {orderTax.amount > 0 && (
            <div className="flex justify-between">
              <span>PPN{orderTax.rate ? ` (${orderTax.rate}%)` : ""}</span>
              <span>{formatCurrency(orderTax.amount)}</span>
            </div>
          )}

          {/* Diskon transaksi / biaya lain pesanan */}
          {orderOther !== 0 && (
            <div className={`flex justify-between ${orderOther < 0 ? "text-gray-600" : ""}`}>
              <span>{orderOther < 0 ? "Diskon Transaksi" : "Biaya Lain"}</span>
              <span>{orderOther < 0 ? `-${formatCurrency(-orderOther)}` : formatCurrency(orderOther)}</span>
            </div>
          )}
        </div>

        {/* Divider */}
        <div
          className="border-t border-dashed border-gray-400 my-2"
          style={{ borderTopWidth: "1px" }}
        />

        {/* Total */}
        <div
          className="mb-2 font-bold"
          style={{
            fontSize: printSettings?.paper_size === "58mm" ? "11px" : "13px",
          }}
        >
          <div className="flex justify-between">
            <span>TOTAL</span>
            <span>{formatCurrency(calculateGrandTotal())}</span>
          </div>
        </div>

        {/* Payment Status & Details */}
        <div
          className="mb-2"
          style={{
            fontSize: printSettings?.paper_size === "58mm" ? "9px" : "11px",
          }}
        >
          {/* Payment Status */}
          {(() => {
            const grandTotal = calculateGrandTotal();
            const paid1 = orderOnlyMode ? 0 : (booking.price || 0);
            const paid2 = orderOnlyMode ? 0 : (booking.dual_payment ? (booking.price_2 || 0) : 0);
            const totalBayar = paid1 + paid2 + (orderOnlyMode || combined ? orderExtraPaid : 0);
            const isLunas = totalBayar >= grandTotal;
            const sisa = grandTotal - totalBayar;

            return (
              <>
                <div className="flex justify-between font-bold">
                  <span>Status Bayar:</span>
                  <span style={{ color: isLunas ? "#059669" : "#dc2626" }}>
                    {isLunas ? "LUNAS" : "BELUM LUNAS"}
                  </span>
                </div>

                {/* Payment 1 */}
                {booking.payment_method && (
                  <>
                    <div className="flex justify-between mt-1">
                      <span>Pembayaran 1:</span>
                      <span>{booking.payment_method}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Jumlah:</span>
                      <span>{formatCurrency(paid1)}</span>
                    </div>
                    {booking.reference_no && booking.reference_no !== "-" && (
                      <div className="flex justify-between">
                        <span>Ref:</span>
                        <span className="font-mono">{booking.reference_no}</span>
                      </div>
                    )}
                  </>
                )}

                {/* Payment 2 */}
                {booking.dual_payment && booking.payment_method_2 && (
                  <>
                    <div className="flex justify-between mt-1">
                      <span>Pembayaran 2:</span>
                      <span>{booking.payment_method_2}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Jumlah:</span>
                      <span>{formatCurrency(paid2)}</span>
                    </div>
                    {booking.reference_no_2 && (
                      <div className="flex justify-between">
                        <span>Ref:</span>
                        <span className="font-mono">{booking.reference_no_2}</span>
                      </div>
                    )}
                  </>
                )}

                {/* Total Paid */}
                <div className="flex justify-between mt-1 font-semibold">
                  <span>Total Bayar:</span>
                  <span>{formatCurrency(totalBayar)}</span>
                </div>

                {/* Remaining */}
                {!isLunas && sisa > 0 && (
                  <div className="flex justify-between" style={{ color: "#dc2626" }}>
                    <span>Sisa Pembayaran:</span>
                    <span>{formatCurrency(sisa)}</span>
                  </div>
                )}
              </>
            );
          })()}
        </div>

        {/* Note */}
        {booking.note && (
          <>
            <div
              className="border-t border-dashed border-gray-400 my-2"
              style={{ borderTopWidth: "1px" }}
            />
            <div
              style={{
                fontSize: printSettings?.paper_size === "58mm" ? "9px" : "10px",
              }}
            >
              <p className="text-gray-600">Catatan: {booking.note}</p>
            </div>
          </>
        )}

        {/* Divider */}
        <div
          className="border-t border-dashed border-gray-400 my-2"
          style={{ borderTopWidth: "1px" }}
        />

        {/* Manager Signature */}
        {printSettings?.show_manager_signature && printSettings?.manager_name && (
          <div
            className="text-center my-4"
            style={{
              fontSize: printSettings?.paper_size === "58mm" ? "9px" : "11px",
            }}
          >
            <p className="mb-8">Hormat Kami,</p>
            <p className="border-t border-gray-400 pt-1 inline-block px-4">
              {printSettings.manager_name}
            </p>
            <p className="text-gray-600 text-xs">Manager</p>
          </div>
        )}

        {/* Footer */}
        {printSettings?.footer_text && (
          <div
            className="text-center text-gray-600 mt-3"
            style={{
              fontSize: printSettings?.paper_size === "58mm" ? "8px" : "10px",
            }}
          >
            <p>{printSettings.footer_text}</p>
          </div>
        )}

        {/* Powered by */}
        <div
          className="text-center text-gray-400 mt-2"
          style={{
            fontSize: printSettings?.paper_size === "58mm" ? "7px" : "8px",
          }}
        >
          <p>Powered by ANKA PMS</p>
        </div>
      </div>

      {/* Print Styles */}
      <style>{`
        @media print {
          @page {
            size: ${getPaperWidth()} auto;
            margin: 0;
          }
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            background: #fff !important;
            height: auto !important;
            min-height: 0 !important;
          }
          body * { visibility: hidden !important; }
          [data-receipt], [data-receipt] * { visibility: visible !important; }
          [data-receipt] {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: ${getPaperWidth()} !important;
            max-width: ${getPaperWidth()} !important;
            box-shadow: none !important;
            margin: 0 !important;
          }
          * {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
            color-adjust: exact !important;
          }
          .print\\:hidden { display: none !important; }
        }
      `}</style>
    </div>
  );
}
