import { useEffect, useMemo, useState } from "react";
import { useTransactionCancellation, appendCancellationReason } from "@/hooks/useTransactionCancellation";
import { useNavigate, useParams, useLocation } from "@/lib/router-compat";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  ArrowLeft, Printer, Pencil, Bell, ChevronDown, Trash2, Plus, Calendar, Check, X,
  StickyNote, CheckCircle2, XCircle, Search,
} from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import AnkaLoader from "@/components/AnkaLoader";
import { toast } from "sonner";
import { Copy as CopyIcon } from "lucide-react";
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import PaymentDialog, { PaymentDialogResult } from "@/components/purchase/PaymentDialog";
import DiscountDialog from "@/components/purchase/DiscountDialog";
import { usePaymentMethods } from "@/hooks/usePaymentMethods";
import { logActivity } from "@/utils/activityLogger";
import { printBookingReceipt } from "@/lib/directPrint";
import { computeServiceCharge } from "@/utils/posOrderCharges";

const fmt = (n: number) => new Intl.NumberFormat("id-ID").format(Math.round(n || 0));
const money = (n: any) => `Rp ${new Intl.NumberFormat("id-ID").format(Math.round(Number(n) || 0))}`;
const txt = (v: any) => (v === null || v === undefined || v === "" ? "(kosong)" : String(v));

const FIELD_LABELS: Record<string, string> = {
  customer_name: "Nama pelanggan",
  customer_phone: "Telepon pelanggan",
  customer_email: "Email pelanggan",
  attendant_name: "Pelayan POS",
  due_date: "Jatuh tempo",
  invoice_footer: "Invoice footer",
  note: "Catatan pesanan",
  date: "Tanggal pembayaran",
  payment_method: "Metode pembayaran",
  reference_no: "Referensi pembayaran",
  amount: "Nominal bayar",
  payment_status: "Status pembayaran",
  process_status: "Status proses",
  shipping_amount: "Biaya pengiriman",
  admin_fee: "Biaya admin",
  rounding: "Pembulatan",
  tax_amount: "Pajak",
  service_charge: "Service charge",
  total_amount: "Total tagihan",
};
const MONEY_FIELDS = new Set([
  "amount", "shipping_amount", "admin_fee", "rounding", "tax_amount", "service_charge", "total_amount",
]);

type SectionKey = "customer" | "attendant" | "due_date" | "footer" | "note_card";

interface OrderItem {
  id: string;
  product_id: string | null;
  product_name: string;
  quantity: number;
  unit_price: number;
  discount: number;
  discount_mode: string;
  discount_value: number;
  subtotal: number;
}

export default function PosOrderDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [loading, setLoading] = useState(true);
  const [order, setOrder] = useState<any | null>(null);
  const { requestCancellation, cancellationDialog } = useTransactionCancellation("Penjualan");
  const [items, setItems] = useState<OrderItem[]>([]);
  const [creatorName, setCreatorName] = useState<string>("-");
  const [customerName, setCustomerName] = useState<string>("-");
  const [customerPhone, setCustomerPhone] = useState<string>("-");
  const [stays, setStays] = useState<any[]>([]);
  const [customerEmail, setCustomerEmail] = useState<string>("-");
  const [payOpen, setPayOpen] = useState(false);
  const [payMode, setPayMode] = useState<"edit" | "add">("edit");
  const { methods: paymentMethods } = usePaymentMethods();

  // Per-section inline edit mode
  const [editingSection, setEditingSection] = useState<SectionKey | null>(null);

  // Customer edit state
  const [cName, setCName] = useState("");
  const [cPhone, setCPhone] = useState("");
  const [cEmail, setCEmail] = useState("");
  const [customerSuggestions, setCustomerSuggestions] = useState<any[]>([]);
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [confirmSaveCustomer, setConfirmSaveCustomer] = useState<null | { patch: Record<string, any> }>(null);

  // Attendant edit state
  const [attendantDraft, setAttendantDraft] = useState("");
  const [staffOptions, setStaffOptions] = useState<{ id: string; name: string }[]>([]);
  const [staffSearch, setStaffSearch] = useState("");

  // POS settings (for service charge percent/type)
  const [posSettings, setPosSettings] = useState<any | null>(null);

  // Generic adjustment dialog (shipping, tax, admin, rounding, service charge)
  type AdjustKind = "shipping" | "admin" | "rounding";
  const [adjustKind, setAdjustKind] = useState<AdjustKind | null>(null);
  const [adjustValue, setAdjustValue] = useState<number>(0);
  const [adjustMode, setAdjustMode] = useState<"rp" | "pct">("rp");

  // Store tax settings (mirrors service charge behavior)
  const [storeTax, setStoreTax] = useState<{ enabled: boolean; rate: number } | null>(null);

  // Due date edit state
  const [dueDateDraft, setDueDateDraft] = useState("");

  // Footer edit state
  const [footerDraft, setFooterDraft] = useState("");

  // Note card edit state (bottom-right card)
  const [noteCardDraft, setNoteCardDraft] = useState("");

  // Editing / adding / discount
  const [editItem, setEditItem] = useState<OrderItem | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [productSearch, setProductSearch] = useState("");
  const [products, setProducts] = useState<any[]>([]);
  const [discountOpen, setDiscountOpen] = useState(false);
  const [orderDiscountMode, setOrderDiscountMode] = useState<"rp" | "pct">("rp");
  const [orderDiscountValue, setOrderDiscountValue] = useState<number>(0);

  // Order note (editable) + quick-edit state
  const [noteDraft, setNoteDraft] = useState<string>("");
  const [noteDirty, setNoteDirty] = useState(false);
  const [savingNote, setSavingNote] = useState(false);

  // CRM info for this order's customer
  const [crm, setCrm] = useState<any | null>(null);
  const [crmLoading, setCrmLoading] = useState(false);

  // Change history (audit log) for this order
  const [history, setHistory] = useState<any[]>([]);
  const [historyAll, setHistoryAll] = useState(false);

  const fetchHistory = async () => {
    if (!id) return;
    const { data } = await supabase
      .from("activity_logs")
      .select("id, user_name, user_role, action_type, description, created_at")
      .eq("entity_id", id)
      .order("created_at", { ascending: false })
      .limit(200);
    setHistory(data || []);
  };

  const logChange = async (description: string, actionType: "created" | "updated" | "deleted" = "updated") => {
    if (!id) return;
    const ok = await logActivity({
      actionType,
      entityType: "pos_order",
      entityId: id,
      description,
      storeId: order?.store_id,
    });
    if (!ok) toast.error("Gagal mencatat riwayat perubahan");
    fetchHistory();
  };

  // Compare a patch against the current order and log every changed field
  const logPatchDiff = async (patch: Record<string, any>, base?: any) => {
    const src = base ?? order ?? {};
    // Displayed customer values may come from the linked booking, not the order row
    const fallback: Record<string, any> = {
      customer_name: customerName === "-" ? "" : customerName,
      customer_phone: customerPhone === "-" ? "" : customerPhone,
      customer_email: customerEmail === "-" ? "" : customerEmail,
    };
    const parts: string[] = [];
    Object.entries(patch).forEach(([k, v]) => {
      const label = FIELD_LABELS[k];
      if (!label) return;
      const oldV = (src as any)[k] ?? fallback[k];
      const norm = (x: any) => (x === null || x === undefined ? "" : String(x));
      if (norm(oldV) === norm(v)) return;
      const f = MONEY_FIELDS.has(k) ? money : txt;
      parts.push(`${label}: ${f(oldV)} → ${f(v)}`);
    });
    if (parts.length === 0) return;
    await logChange(parts.join("; "));
  };

  useEffect(() => {
    if (order) {
      setNoteDraft(String(order.note || ""));
      setNoteDirty(false);
    }
  }, [order?.id]);

  const goBack = () => {
    // react-router sets location.key to "default" only on the very first entry.
    // Using window.history.length is unreliable inside embedded/iframe previews.
    if (location.key && location.key !== "default") {
      navigate(-1);
    } else {
      navigate("/dashboard?tab=list-booking");
    }
  };

  const saveNote = async () => {
    setSavingNote(true);
    const prevNote = String(order?.note || "");
    const { error } = await supabase
      .from("booking_orders").update({ note: noteDraft }).eq("id", id!);
    setSavingNote(false);
    if (error) { toast.error("Gagal menyimpan catatan"); return; }
    setNoteDirty(false);
    toast.success("Catatan disimpan");
    if (prevNote !== noteDraft) logChange(`Catatan pesanan: ${txt(prevNote)} → ${txt(noteDraft)}`);
    load({ silent: true });
  };

  const load = async (opts: { silent?: boolean | undefined } = {}) => {
    if (!id) return;
    if (!opts.silent) setLoading(true);
    const { data: o } = await supabase
      .from("booking_orders")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (!o) { if (!opts.silent) setLoading(false); return; }
    setOrder(o);

    const { data: its } = await supabase
      .from("booking_order_items")
      .select("*")
      .eq("booking_order_id", id)
      .order("created_at", { ascending: true });
    setItems((its as any) || []);

    if ((o as any).created_by) {
      const { data: p } = await supabase
        .from("profiles").select("name").eq("id", (o as any).created_by).maybeSingle();
      if (p?.name) setCreatorName(p.name);
    }

    // If order references a customer through the linked booking
    if ((o as any).booking_id) {
      const { data: b } = await supabase
        .from("bookings")
        .select("customer_name, customer_phone, customer_email")
        .eq("id", (o as any).booking_id)
        .maybeSingle();
      if (b) {
        setCustomerName((b as any).customer_name || "-");
        setCustomerPhone((b as any).customer_phone || "-");
        setCustomerEmail((b as any).customer_email || "-");
      }
    }
    // Overrides on the order itself win
    if ((o as any).customer_name) setCustomerName((o as any).customer_name);
    if ((o as any).customer_phone) setCustomerPhone((o as any).customer_phone);
    if ((o as any).customer_email) setCustomerEmail((o as any).customer_email);
    if (!(o as any).booking_id && !(o as any).customer_name) {
      // Try to parse customer info from note (POS stores "Nama - 0812..." optionally)
      const note = (o as any).note as string | null;
      if (note) {
        const m = note.match(/Pelanggan:\s*([^|]+?)(?:\s*\|\s*([0-9+\-\s]+))?$/i);
        if (m) {
          setCustomerName((m[1] || "-").trim());
          if (m[2]) setCustomerPhone(m[2].trim());
        }
      }
    }
    if (!opts.silent) setLoading(false);
  };

  useEffect(() => { load(); fetchHistory(); /* eslint-disable-next-line */ }, [id]);

  // Load products for "Tambah Produk"
  useEffect(() => {
    if (!order?.store_id) return;
    (async () => {
      const { data } = await supabase
        .from("products")
        .select("id, name, price")
        .eq("store_id", order.store_id)
        .order("name", { ascending: true });
      setProducts(data || []);
    })();
  }, [order?.store_id]);

  const isLunas = order?.payment_status === "lunas";

  const grossSubtotal = useMemo(
    () => items.reduce((s, it) => s + Number(it.unit_price || 0) * Number(it.quantity || 0), 0),
    [items]
  );
  const totalDiscount = useMemo(
    () => items.reduce((s, it) => s + Number(it.discount || 0) * Number(it.quantity || 0), 0),
    [items]
  );
  const grand = Number(order?.total_amount || 0);
  const paid = isLunas ? grand : Number(order?.amount || 0) + Number(order?.amount_2 || 0);
  const outstanding = Math.max(0, grand - paid);

  // Base total BEFORE rounding (used to derive rounding suggestions)
  const preRoundTotal = useMemo(() => {
    const sub = items.reduce((s, it) => s + Number(it.subtotal || 0), 0);
    const tax = Number(order?.tax_amount || 0);
    const svc = Number(order?.service_charge || 0);
    const ship = Number((order as any)?.shipping_amount || 0);
    const admin = Number((order as any)?.admin_fee || 0);
    return sub + tax + svc + ship + admin;
  }, [items, order?.tax_amount, order?.service_charge, (order as any)?.shipping_amount, (order as any)?.admin_fee]);

  const roundingSuggestions = useMemo(() => {
    const base = preRoundTotal;
    if (!base) return [] as { label: string; target: number; delta: number; hint: string }[];
    const floor500 = Math.floor(base / 500) * 500;
    const floor100 = Math.floor(base / 100) * 100;
    const ceil100 = Math.ceil(base / 100) * 100;
    const ceil500 = Math.ceil(base / 500) * 500;
    const raw = [
      { target: floor500, hint: "bawah 500" },
      { target: floor100, hint: "bawah 100" },
      { target: ceil100, hint: "atas 100" },
      { target: ceil500, hint: "atas 500" },
    ];
    const seen = new Set<number>();
    return raw
      .filter((r) => r.target !== base && !seen.has(r.target) && (seen.add(r.target), true))
      .map((r) => ({
        label: new Intl.NumberFormat("id-ID").format(r.target),
        target: r.target,
        delta: r.target - base,
        hint: r.hint,
      }));
  }, [preRoundTotal]);

  // Recompute the order total after items change and persist
  const recomputeOrderTotal = async (nextItems: OrderItem[], overrides: Record<string, number> = {}) => {
    const sub = nextItems.reduce((s, it) => s + Number(it.subtotal || 0), 0);
    const tax = Number(overrides["tax_amount"] ?? order?.tax_amount ?? 0);
    let svc = Number(overrides["service_charge"] ?? order?.service_charge ?? 0);
    // Service charge persen mengikuti subtotal terbaru saat item berubah.
    const svcPct = (order as any)?.service_charge_type === "percent" ? Number((order as any)?.service_charge_value || 0) : 0;
    const svcRecomputed = overrides["service_charge"] === undefined && svc > 0 && svcPct > 0;
    if (svcRecomputed) {
      svc = computeServiceCharge(sub, { enabled: true, apply: true, type: "percent", value: svcPct });
    }
    const ship = Number(overrides["shipping_amount"] ?? (order as any)?.shipping_amount ?? 0);
    const admin = Number(overrides["admin_fee"] ?? (order as any)?.admin_fee ?? 0);
    const round = Number(overrides["rounding"] ?? (order as any)?.rounding ?? 0);
    const total = sub + tax + svc + ship + admin + round;
    await supabase
      .from("booking_orders")
      .update({ total_amount: total, ...(svcRecomputed ? { service_charge: svc } : {}) } as any)
      .eq("id", id!);
  };

  const saveItemEdit = async (patch: { quantity: number; unit_price: number; discount: number; discount_mode: "rp" | "pct"; discount_value: number }) => {
    if (!editItem) return;
    const subtotal = Math.max(0, (Number(patch.unit_price) - Number(patch.discount)) * Number(patch.quantity));
    const { error } = await supabase
      .from("booking_order_items")
      .update({ ...patch, subtotal })
      .eq("id", editItem.id);
    if (error) { toast.error("Gagal memperbarui"); return; }
    const next = items.map((it) => it.id === editItem.id ? { ...it, ...patch, subtotal } : it);
    setItems(next);
    await recomputeOrderTotal(next);
    toast.success("Item diperbarui");
    {
      const parts: string[] = [];
      if (Number(editItem.quantity) !== Number(patch.quantity)) parts.push(`qty ${editItem.quantity} → ${patch.quantity}`);
      if (Number(editItem.unit_price) !== Number(patch.unit_price)) parts.push(`harga ${money(editItem.unit_price)} → ${money(patch.unit_price)}`);
      if (Number(editItem.discount) !== Number(patch.discount)) parts.push(`diskon ${money(editItem.discount)} → ${money(patch.discount)}`);
      if (parts.length) logChange(`Ubah item "${editItem.product_name}": ${parts.join(", ")}`);
    }
    setEditItem(null);
    load({ silent: true });
  };

  const removeItem = async (itemId: string) => {
    const target = items.find((it) => it.id === itemId);
    const { error } = await supabase.from("booking_order_items").delete().eq("id", itemId);
    if (error) { toast.error("Gagal menghapus"); return; }
    const next = items.filter((it) => it.id !== itemId);
    setItems(next);
    await recomputeOrderTotal(next);
    toast.success("Item dihapus");
    logChange(`Hapus item "${target?.product_name || itemId}" (qty ${target?.quantity ?? "-"}, ${money(target?.subtotal)})`, "deleted");
    load({ silent: true });
  };

  const addProduct = async (p: any) => {
    const subtotal = Number(p.price || 0);
    const { data, error } = await supabase
      .from("booking_order_items")
      .insert({
        booking_order_id: id!,
        product_id: p.id,
        product_name: p.name,
        quantity: 1,
        unit_price: Number(p.price || 0),
        discount: 0,
        discount_mode: "rp",
        discount_value: 0,
        subtotal,
      })
      .select()
      .single();
    if (error || !data) { toast.error("Gagal menambah produk"); return; }
    const next = [...items, data as any];
    setItems(next);
    await recomputeOrderTotal(next);
    toast.success(`${p.name} ditambahkan`);
    logChange(`Tambah item "${p.name}" (qty 1, ${money(p.price)})`, "created");
    setAddOpen(false);
    setProductSearch("");
    load({ silent: true });
  };

  // Distribute an order-level discount across items proportionally
  const applyOrderDiscount = async (absolute: number, mode: "rp" | "pct" = "rp", value: number = absolute) => {
    setOrderDiscountMode(mode);
    setOrderDiscountValue(value);
    const sub = items.reduce((s, it) => s + Number(it.unit_price || 0) * Number(it.quantity || 0), 0);
    if (sub <= 0) { toast.error("Tidak ada item"); return; }
    const updates = items.map((it) => {
      const gross = Number(it.unit_price) * Number(it.quantity);
      const share = sub > 0 ? (gross / sub) * absolute : 0;
      const perUnit = Number(it.quantity) > 0 ? share / Number(it.quantity) : 0;
      const disc = Math.min(Number(it.unit_price), Math.round(perUnit));
      const subtotal = Math.max(0, (Number(it.unit_price) - disc) * Number(it.quantity));
      return { ...it, discount: disc, discount_mode: "rp", discount_value: disc, subtotal };
    });
    for (const u of updates) {
      await supabase.from("booking_order_items").update({
        discount: u.discount, discount_mode: u.discount_mode, discount_value: u.discount_value, subtotal: u.subtotal,
      }).eq("id", u.id);
    }
    setItems(updates as any);
    await recomputeOrderTotal(updates as any);
    toast.success("Diskon diterapkan");
    logChange(`Diskon order: ${money(totalDiscount)} → ${money(absolute)}${mode === "pct" ? ` (${value}%)` : ""}`);
    load({ silent: true });
  };

  const togglePayment = async () => {
    const next = isLunas ? "belum_lunas" : "lunas";
    const { error } = await supabase
      .from("booking_orders").update({ payment_status: next }).eq("id", id!);
    if (error) toast.error("Gagal mengubah status");
    else {
      toast.success("Status diperbarui");
      logChange(`Status pembayaran: ${isLunas ? "LUNAS" : "BELUM LUNAS"} → ${next === "lunas" ? "LUNAS" : "BELUM LUNAS"}`);
      load({ silent: true });
    }
  };

  const cancelOrder = async (reason?: string) => {
    if (!id || order?.process_status === "batal") return;
    if (!reason?.trim()) {
      requestCancellation(order?.bid, (cancelReason) => cancelOrder(cancelReason));
      return;
    }
    const { data, error: readError } = await supabase.from("booking_orders").select("note").eq("id", id).single();
    if (readError) throw readError;
    const { error } = await supabase
      .from("booking_orders").update({ process_status: "batal", note: appendCancellationReason(data.note, reason) }).eq("id", id);
    if (error) { toast.error("Gagal membatalkan"); throw error; }
    toast.success("Order dibatalkan");
    logChange(`Status proses: ${txt(order?.process_status || "proses")} → batal. Alasan pembatalan: ${reason}`);
    load({ silent: true });
  };

  const setStatus = async (label: "Proses" | "Selesai") => {
    const next = label === "Selesai" ? "selesai" : "proses";
    const prev = String(order?.process_status || "proses");
    const { error } = await supabase
      .from("booking_orders").update({ process_status: next } as any).eq("id", id!);
    if (error) toast.error("Gagal mengubah status");
    else {
      toast.success(`Status: ${label}`);
      if (prev !== next) logChange(`Status proses: ${prev} → ${next}`);
      load({ silent: true });
    }
  };

  const currentStatusLabel =
    order?.process_status === "batal" ? "Batal"
      : order?.process_status === "selesai" ? "Selesai"
      : "Proses";

  const applyPayment = async (r: PaymentDialogResult) => {
    const patch: any = {
      date: format(r.date, "yyyy-MM-dd"),
      payment_method: r.method,
      reference_no: r.reff || null,
    };
    if (payMode === "add") {
      const newTotal = Number(order?.amount || 0) + r.amount;
      patch.amount = newTotal;
    } else {
      patch.amount = r.amount;
    }
    if (patch.amount >= grand) patch.payment_status = "lunas";
    const { error } = await supabase.from("booking_orders").update(patch).eq("id", id!);
    if (error) toast.error("Gagal menyimpan pembayaran");
    else {
      toast.success("Pembayaran disimpan");
      logPatchDiff(patch);
      load({ silent: true });
    }
  };

  const doPrint = () => void printBookingReceipt({ storeId: order?.store_id, orderId: id });

  const formatIDR = (n: number) =>
    new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", minimumFractionDigits: 0 }).format(n);

  const buildReceiptMessage = () => {
    const lines: string[] = [];
    lines.push(`*Nota ${order?.bid || ""}*`.trim());
    lines.push(`Halo ${customerName !== "-" ? customerName : "Pelanggan"}, berikut detail pesanan Anda:`);
    lines.push("");
    items.forEach((it) => {
      lines.push(`• ${it.product_name} x${it.quantity} — ${formatIDR(Number(it.subtotal || 0))}`);
    });
    lines.push("");
    const sub = items.reduce((s, it) => s + Number(it.subtotal || 0), 0);
    lines.push(`Subtotal: ${formatIDR(sub)}`);
    if (Number(order?.tax_amount || 0)) lines.push(`Pajak: ${formatIDR(Number(order.tax_amount))}`);
    if (Number(order?.service_charge || 0)) lines.push(`Service Charge: ${formatIDR(Number(order.service_charge))}`);
    if (Number((order as any)?.shipping_amount || 0)) lines.push(`Pengiriman: ${formatIDR(Number((order as any).shipping_amount))}`);
    if (Number((order as any)?.admin_fee || 0)) lines.push(`Biaya Admin: ${formatIDR(Number((order as any).admin_fee))}`);
    if (Number((order as any)?.rounding || 0)) lines.push(`Pembulatan: ${formatIDR(Number((order as any).rounding))}`);
    lines.push(`*Total: ${formatIDR(Number(order?.total_amount || 0))}*`);
    lines.push("");
    lines.push(`Status Pembayaran: ${isLunas ? "LUNAS" : "BELUM LUNAS"}`);
    lines.push("");
    lines.push("Terima kasih! 🙏");
    return lines.join("\n");
  };

  const sendWhatsApp = () => {
    const raw = (customerPhone || "").replace(/[\s\-\(\)+]/g, "");
    let phone = raw;
    if (phone.startsWith("0")) phone = "62" + phone.slice(1);
    else if (!phone.startsWith("62")) phone = phone ? "62" + phone : "";
    const msg = encodeURIComponent(buildReceiptMessage());
    const url = phone ? `https://wa.me/${phone}?text=${msg}` : `https://wa.me/?text=${msg}`;
    window.open(url, "_blank");
  };

  const sendEmail = () => {
    const email = (order as any)?.customer_email || "";
    const subject = encodeURIComponent(`Nota ${order?.bid || ""}`);
    const body = encodeURIComponent(buildReceiptMessage());
    window.open(`mailto:${email}?subject=${subject}&body=${body}`, "_blank");
  };

  const savePatch = async (patch: Record<string, any>) => {
    const { error } = await supabase.from("booking_orders").update(patch).eq("id", id!);
    if (error) { toast.error("Gagal menyimpan"); return; }
    toast.success("Perubahan disimpan");
    logPatchDiff(patch);
    setEditingSection(null);
    // Optimistically merge so the UI updates immediately
    setOrder((prev: any) => (prev ? { ...prev, ...patch } : prev));
    if (patch["customer_name"] !== undefined) setCustomerName(patch["customer_name"] || "-");
    if (patch["customer_phone"] !== undefined) setCustomerPhone(patch["customer_phone"] || "-");
    if (patch["customer_email"] !== undefined) setCustomerEmail(patch["customer_email"] || "-");
    load({ silent: true });
  };

  // ---------- Section: Pelanggan ----------
  const openCustomerEdit = () => {
    setCName(customerName === "-" ? "" : customerName);
    setCPhone(customerPhone === "-" ? "" : customerPhone);
    setCEmail(customerEmail === "-" ? "" : customerEmail);
    setCustomerSuggestions([]);
    setEditingSection("customer");
  };

  // Debounced suggest from customers table for this store
  useEffect(() => {
    if (editingSection !== "customer" || !order?.store_id) return;
    const q = (cName || cPhone).trim();
    if (!q) { setCustomerSuggestions([]); return; }
    const t = setTimeout(async () => {
      const { data } = await supabase
        .from("customers")
        .select("id, name, phone, email")
        .eq("store_id", order.store_id)
        .or(`name.ilike.%${q}%,phone.ilike.%${q}%`)
        .limit(6);
      setCustomerSuggestions(data || []);
    }, 200);
    return () => clearTimeout(t);
  }, [cName, cPhone, editingSection, order?.store_id]);

  const submitCustomerEdit = async () => {
    const patch = {
      customer_name: cName.trim() || null,
      customer_phone: cPhone.trim() || null,
      customer_email: cEmail.trim() || null,
    };
    // Match against DB
    if (patch.customer_name || patch.customer_phone) {
      const filters: string[] = [];
      if (patch.customer_phone) filters.push(`phone.eq.${patch.customer_phone}`);
      if (patch.customer_name) filters.push(`name.ilike.${patch.customer_name}`);
      const { data: matches } = await supabase
        .from("customers")
        .select("id, name, phone")
        .eq("store_id", order.store_id)
        .or(filters.join(","))
        .limit(1);
      if (!matches || matches.length === 0) {
        // Not found — ask before saving to customer DB
        setConfirmSaveCustomer({ patch });
        return;
      }
    }
    await savePatch(patch);
  };

  const confirmYesSaveCustomer = async () => {
    if (!confirmSaveCustomer) return;
    const p = confirmSaveCustomer.patch;
    setSavingCustomer(true);
    const { data: userRes } = await supabase.auth.getUser();
    const uid = userRes?.user?.id;
    if (p["customer_name"] && p["customer_phone"] && uid) {
      const { error } = await supabase.from("customers").insert({
        name: p["customer_name"],
        phone: p["customer_phone"],
        email: p["customer_email"],
        store_id: order.store_id,
        created_by: uid,
      });
      if (error && !String(error.message).toLowerCase().includes("duplicate")) {
        toast.error("Gagal menyimpan pelanggan: " + error.message);
      } else {
        toast.success("Pelanggan disimpan ke database");
      }
    } else if (!p["customer_phone"]) {
      toast.info("Nomor telpon kosong — hanya menyimpan ke order");
    }
    setSavingCustomer(false);
    setConfirmSaveCustomer(null);
    await savePatch(p);
  };

  const confirmNoSaveCustomer = async () => {
    if (!confirmSaveCustomer) return;
    const p = confirmSaveCustomer.patch;
    setConfirmSaveCustomer(null);
    await savePatch(p);
  };

  const pickCustomerSuggestion = (c: any) => {
    setCName(c.name || "");
    setCPhone(c.phone || "");
    setCEmail(c.email || "");
    setCustomerSuggestions([]);
  };

  // ---------- Section: Pelayan POS (staff from user_store_access) ----------
  // NOTE: user_store_access.user_id references auth.users, not profiles, so no
  // PostgREST embed is possible. Fetch in two steps.
  useEffect(() => {
    if (!order?.store_id) return;
    (async () => {
      const { data: access } = await supabase
        .from("user_store_access")
        .select("user_id")
        .eq("store_id", order.store_id);
      const ids = Array.from(new Set((access || []).map((r: any) => r.user_id).filter(Boolean)));
      if (ids.length === 0) { setStaffOptions([]); return; }
      const { data: profs } = await supabase
        .from("profiles")
        .select("id, name, email")
        .in("id", ids);
      const opts = (profs || []).map((p: any) => ({ id: p.id, name: p.name || p.email || "-" }));
      opts.sort((a, b) => a.name.localeCompare(b.name));
      setStaffOptions(opts);
    })();
  }, [order?.store_id]);

  // Load POS settings (for service charge percent/type)
  useEffect(() => {
    if (!order?.store_id) return;
    (async () => {
      const { data } = await supabase
        .from("pos_settings")
        .select("*")
        .eq("store_id", order.store_id)
        .maybeSingle();
      setPosSettings(data || null);
    })();
    (async () => {
      const { data } = await supabase
        .from("stores")
        .select("tax_enabled, tax_rate")
        .eq("id", order.store_id)
        .maybeSingle();
      if (data) {
        setStoreTax({
          enabled: !!(data as any).tax_enabled,
          rate: Number((data as any).tax_rate) || 0,
        });
      }
    })();
  }, [order?.store_id]);

  // ---------- Adjustment dialog helpers ----------
  const openAdjust = (kind: AdjustKind) => {
    const map: Record<AdjustKind, number> = {
      shipping: Number((order as any)?.shipping_amount || 0),
      admin: Number((order as any)?.admin_fee || 0),
      rounding: Number((order as any)?.rounding || 0),
    };
    setAdjustValue(map[kind]);
    setAdjustMode("rp");
    setAdjustKind(kind);
  };
  const adjustLabels: Record<AdjustKind, string> = {
    shipping: "Biaya Pengiriman",
    admin: "Biaya Admin",
    rounding: "Pembulatan",
  };
  const saveAdjust = async () => {
    if (!adjustKind) return;
    const colMap: Record<AdjustKind, string> = {
      shipping: "shipping_amount",
      admin: "admin_fee",
      rounding: "rounding",
    };
    const col = colMap[adjustKind];
    let finalValue = adjustValue;
    if (adjustKind === "admin" && adjustMode === "pct") {
      const sub = items.reduce((s, it) => s + Number(it.subtotal || 0), 0);
      finalValue = Math.round((sub * adjustValue) / 100);
    }
    const patch: Record<string, any> = { [col]: finalValue };
    logPatchDiff(patch);
    setOrder((prev: any) => (prev ? { ...prev, ...patch } : prev));
    await supabase.from("booking_orders").update(patch as any).eq("id", id!);
    await recomputeOrderTotal(items, patch);
    setAdjustKind(null);
    toast.success(`${adjustLabels[adjustKind]} disimpan`);
    load({ silent: true });
  };

  // Toggle service charge on/off using percent from pos_settings
  const toggleServiceCharge = async () => {
    const currentlyOn = Number(order?.service_charge || 0) > 0;
    let newAmount = 0;
    let svcMeta: Record<string, any> = { service_charge_type: null, service_charge_value: null };
    if (!currentlyOn) {
      const type = posSettings?.service_charge_type || "percent";
      const val = Number(posSettings?.service_charge_value || 0);
      if (!posSettings?.service_charge_enabled || val <= 0) {
        toast.error("Aktifkan & atur nilai Service Charge di Pengaturan POS terlebih dahulu");
        return;
      }
      const sub = items.reduce((s, it) => s + Number(it.subtotal || 0), 0);
      newAmount = computeServiceCharge(sub, { enabled: true, apply: true, type: type === "percent" ? "percent" : "nominal", value: val });
      svcMeta = { service_charge_type: type, service_charge_value: val };
    }
    const patch = { service_charge: newAmount };
    logPatchDiff(patch);
    setOrder((prev: any) => (prev ? { ...prev, ...patch, ...svcMeta } : prev));
    await supabase.from("booking_orders").update({ ...patch, ...svcMeta } as any).eq("id", id!);
    await recomputeOrderTotal(items, patch);
    toast.success(newAmount > 0 ? "Service Charge diaktifkan" : "Service Charge dinonaktifkan");
    load({ silent: true });
  };

  // Toggle Pajak on/off using tax_rate from stores (mirrors service charge)
  const toggleTax = async () => {
    const currentlyOn = Number(order?.tax_amount || 0) > 0;
    let newAmount = 0;
    if (!currentlyOn) {
      if (!storeTax?.enabled || storeTax.rate <= 0) {
        toast.error("Aktifkan & atur tarif PPN di Pengaturan Pajak toko terlebih dahulu");
        return;
      }
      const sub = items.reduce((s, it) => s + Number(it.subtotal || 0), 0);
      newAmount = Math.round((sub * storeTax.rate) / 100);
    }
    const patch = { tax_amount: newAmount };
    logPatchDiff(patch);
    setOrder((prev: any) => (prev ? { ...prev, ...patch } : prev));
    await supabase.from("booking_orders").update(patch as any).eq("id", id!);
    await recomputeOrderTotal(items, patch);
    toast.success(newAmount > 0 ? "Pajak diaktifkan" : "Pajak dinonaktifkan");
    load({ silent: true });
  };

  const openAttendantEdit = () => {
    setAttendantDraft(order?.attendant_name || creatorName || "");
    setEditingSection("attendant");
  };

  // ---------- Section: Jatuh Tempo ----------
  const openDueEdit = () => {
    setDueDateDraft(
      order?.due_date
        ? String(order.due_date).slice(0, 10)
        : format(new Date(new Date(order?.date || new Date()).getTime() + 30 * 24 * 3600 * 1000), "yyyy-MM-dd")
    );
    setEditingSection("due_date");
  };
  const setDuePreset = (days: number) => {
    const base = new Date(order?.date || new Date());
    const d = new Date(base.getTime() + days * 24 * 3600 * 1000);
    setDueDateDraft(format(d, "yyyy-MM-dd"));
  };

  // ---------- Section: Footer / Note ----------
  const openFooterEdit = () => { setFooterDraft(order?.invoice_footer || ""); setEditingSection("footer"); };
  const openNoteCardEdit = () => { setNoteCardDraft(order?.note || ""); setEditingSection("note_card"); };

  // ---------- Stay (booking kamar) yang beririsan dengan tanggal BID ----------
  const [stayFallback, setStayFallback] = useState(false);
  useEffect(() => {
    const storeId = order?.store_id;
    const day = order?.date;
    const phone = customerPhone !== "-" ? customerPhone : "";
    const name = customerName !== "-" ? customerName : "";
    if (!storeId || !day || (!phone && !name)) { setStays([]); return; }
    let active = true;
    (async () => {
      const { data } = await supabase
        .from("bookings")
        .select("id, bid, date, start_time, end_time, duration, price, status, payment_status, phone, customer_name, rooms(name, room_number)")
        .eq("store_id", storeId)
        .not("status", "in", '("BATAL","batal")')
        .order("date", { ascending: false })
        .limit(400);
      if (!active) return;
      const norm = (p?: string | null) => (p || "").replace(/\D/g, "").replace(/^0/, "62");
      const target = norm(phone);
      const nm = name.trim().toLowerCase();
      const mine = (data || []).filter((b: any) =>
        (target && norm(b.phone) === target) ||
        (!!nm && (b.customer_name || "").trim().toLowerCase() === nm)
      );
      const dayMs = new Date(`${day}T00:00:00`).getTime();
      const overlapping = mine.filter((b: any) => {
        const start = new Date(`${b.date}T00:00:00`).getTime();
        const nights = Math.max(Number(b.duration) || 1, 1);
        const end = start + nights * 86400000;
        return dayMs >= start && dayMs <= end;
      });
      setStayFallback(false);
      setStays(overlapping);
    })();
    return () => { active = false; };
  }, [order?.store_id, order?.date, customerPhone, customerName]);

  // ---------- CRM lookup ----------
  useEffect(() => {
    const storeId = order?.store_id;
    const phone = customerPhone !== "-" ? customerPhone : "";
    const name = customerName !== "-" ? customerName : "";
    if (!storeId || (!phone && !name)) { setCrm(null); return; }
    let active = true;
    setCrmLoading(true);
    (async () => {
      const filters: string[] = [];
      if (phone) filters.push(`phone.eq.${phone}`);
      if (name) filters.push(`name.ilike.${name}`);
      const { data: custs } = await supabase
        .from("customers")
        .select("id, name, phone, email, birth_date, domicile, created_at")
        .eq("store_id", storeId)
        .or(filters.join(","))
        .limit(1);
      const cust = custs?.[0];
      if (!active) { return; }
      if (!cust) { setCrm(null); setCrmLoading(false); return; }

      const norm = (p?: string | null) => (p || "").replace(/\D/g, "").replace(/^0/, "62");
      const target = norm(cust.phone);

      const [ordersRes, setRes, ledgerRes] = await Promise.all([
        supabase.from("booking_orders").select("id, date, total_amount, customer_phone, customer_name").eq("store_id", storeId),
        supabase.from("loyalty_settings").select("*").eq("store_id", storeId).maybeSingle(),
        supabase.from("loyalty_transactions").select("points, type").eq("store_id", storeId).eq("customer_id", cust.id),
      ]);
      if (!active) return;
      const mine = (ordersRes.data || []).filter(
        (o: any) => (target && norm(o.customer_phone) === target) ||
          (!target && (o.customer_name || "").toLowerCase() === (cust.name || "").toLowerCase())
      );
      const visits = mine.length;
      const totalSpend = mine.reduce((s: number, o: any) => s + Number(o.total_amount || 0), 0);
      const lastVisit = mine.map((o: any) => o.date).sort().reverse()[0] || null;

      const st: any = setRes.data || {};
      const perAmount = Math.max(st.earn_per_amount || 10000, 1);
      const earned = Math.floor(totalSpend / perAmount) * (st.points_per_earn ?? 1) + visits * (st.points_per_visit ?? 0);
      let redeemed = 0, adjusted = 0;
      (ledgerRes.data || []).forEach((l: any) => {
        const p = Number(l.points) || 0;
        if (l.type === "redeem" || l.type === "expire") redeemed += Math.abs(p); else adjusted += p;
      });
      const balance = Math.max(earned + adjusted - redeemed, 0);
      const tier =
        balance >= (st.tier_platinum_points ?? 1000) ? "Platinum" :
        balance >= (st.tier_gold_points ?? 500) ? "Gold" :
        balance >= (st.tier_silver_points ?? 100) ? "Silver" : "Bronze";
      const segment = visits >= 10 ? "VIP" : visits >= 3 ? "Loyal" : visits >= 1 ? "Baru" : "Tidak Aktif";

      setCrm({ ...cust, visits, totalSpend, lastVisit, points: balance, tier, segment });
      setCrmLoading(false);
    })();
    return () => { active = false; };
  }, [order?.store_id, customerPhone, customerName]);

  if (loading) return <div className="min-h-screen flex items-center justify-center"><AnkaLoader /></div>;
  if (!order) return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4">
      <p className="text-muted-foreground">Data tidak ditemukan.</p>
      <Button onClick={goBack}><ArrowLeft className="h-4 w-4 mr-2" />Kembali</Button>
    </div>
  );

  return (
    <div className="min-h-screen bg-muted/30">
      {cancellationDialog}
      <div className="max-w-6xl mx-auto p-4 md:p-6 space-y-4">

        {/* Status bar */}
        <div className="bg-card rounded-lg border px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm">
            {isLunas ? (
              <><CheckCircle2 className="h-4 w-4 text-emerald-600" /><span className="text-emerald-700 font-medium">Lunas</span></>
            ) : (
              <><XCircle className="h-4 w-4 text-muted-foreground" /><span className="text-muted-foreground">Belum bayar</span></>
            )}
          </div>
          <Switch checked={isLunas} onCheckedChange={togglePayment} />
        </div>

        {/* Header */}
        <div className="bg-card rounded-lg border p-4 flex flex-col md:flex-row md:items-center gap-4">
          <Button variant="ghost" size="icon" onClick={goBack}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="flex items-center gap-3 flex-1">
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-1.5">
                <div className="font-mono text-lg font-semibold truncate">{order.bid || order.id.slice(0, 12)}</div>
                {order.bid && (
                  <button
                    type="button"
                    title="Salin BID"
                    aria-label="Salin BID"
                    onClick={async () => {
                      try { await navigator.clipboard.writeText(order.bid); toast.success("BID disalin"); }
                      catch { toast.error("BID tidak dapat disalin, silakan salin manual"); }
                    }}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    <CopyIcon className="h-4 w-4" />
                  </button>
                )}
              </div>
              <div className="text-xs text-muted-foreground truncate">Penjualan Oleh {creatorName}</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="gap-2">
                  <Bell className="h-4 w-4" /> Notifikasi <ChevronDown className="h-3 w-3" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={sendWhatsApp}>Kirim WhatsApp</DropdownMenuItem>
                <DropdownMenuItem onClick={sendEmail}>Kirim Email</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button variant="outline" size="sm" className="gap-2" onClick={doPrint}>
              <Printer className="h-4 w-4" /> Cetak
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="gap-2 font-medium">
                  {currentStatusLabel} <ChevronDown className="h-3 w-3" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setStatus("Proses")}>Proses</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setStatus("Selesai")}>Selesai</DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => void cancelOrder()}
                  className="text-destructive focus:text-destructive"
                >
                  Pembatalan
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <div className="px-3 py-1.5 rounded-md border bg-background text-sm flex items-center gap-2">
              <Calendar className="h-4 w-4 text-muted-foreground" />
              {format(new Date(order.date), "dd-MM-yyyy", { locale: idLocale })}
            </div>
          </div>
        </div>

        {/* Customer + Notes (left) | CRM + Payment (right) */}
        <div className="grid md:grid-cols-2 gap-4 items-stretch">
          <div className="space-y-4 flex flex-col">
          <SectionCard
            title="Pelanggan"
            onEdit={editingSection === "customer" ? undefined : openCustomerEdit}
          >
            {editingSection === "customer" ? (
              <div className="p-4 space-y-3">
                <div className="relative">
                  <Label className="text-xs text-muted-foreground">Nama</Label>
                  <Input value={cName} onChange={(e) => setCName(e.target.value)} placeholder="Nama pelanggan" />
                  {customerSuggestions.length > 0 && (
                    <div className="absolute z-20 left-0 right-0 mt-1 bg-popover border rounded-md shadow-md max-h-56 overflow-auto">
                      {customerSuggestions.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => pickCustomerSuggestion(c)}
                          className="w-full text-left px-3 py-2 text-sm hover:bg-muted flex justify-between"
                        >
                          <span className="font-medium">{c.name}</span>
                          <span className="text-muted-foreground">{c.phone}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <Label className="text-xs text-muted-foreground">Telpon</Label>
                  <Input value={cPhone} onChange={(e) => setCPhone(e.target.value)} placeholder="08xxxxxxxxxx" />
                </div>
                <div>
                  <Label className="text-xs text-muted-foreground">Email</Label>
                  <Input value={cEmail} onChange={(e) => setCEmail(e.target.value)} placeholder="email@contoh.com" />
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <Button size="sm" variant="ghost" onClick={() => setEditingSection(null)}>
                    <X className="h-4 w-4 mr-1" /> Batal
                  </Button>
                  <Button size="sm" onClick={submitCustomerEdit} disabled={savingCustomer}>
                    <Check className="h-4 w-4 mr-1" /> Simpan
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <InfoRow label="Nama" value={customerName} />
                <InfoRow label="Email" value={customerEmail} />
                <InfoRow label="Telpon" value={customerPhone} last />
              </>
            )}
          </SectionCard>
          <SectionCard title="Catatan Pesanan" className="flex flex-col">
            <div className="p-4 space-y-2 flex-1 flex flex-col">
              <Textarea
                value={noteDraft}
                onChange={(e) => { setNoteDraft(e.target.value); setNoteDirty(true); }}
                placeholder="Tulis catatan untuk pesanan ini (misal: permintaan khusus, alergi, request kemasan)..."
                className="flex-1 h-full min-h-[80px] resize-none text-sm"
              />
              <div className="flex justify-end">
                <Button size="sm" onClick={saveNote} disabled={!noteDirty || savingNote}>
                  {savingNote ? "Menyimpan..." : "Simpan Catatan"}
                </Button>
              </div>
            </div>
          </SectionCard>
          </div>
          <div className="space-y-4">
          <SectionCard
            title="CRM Pelanggan"
            onTitleClick={
              crm?.id
                ? () =>
                    navigate(
                      `/dashboard?tab=customers&customersSection=crm&crmCustomer=${crm.id}` +
                        `&crmPhone=${encodeURIComponent(crm.phone || customerPhone || "")}` +
                        `&crmName=${encodeURIComponent(crm.name || customerName || "")}`
                    )
                : undefined
            }
          >
            {crmLoading ? (
              <div className="p-4 text-sm text-muted-foreground">Memuat data CRM...</div>
            ) : !crm ? (
              <div className="p-4 text-sm text-muted-foreground">
                Pelanggan belum terdaftar di database CRM.
              </div>
            ) : (
              <>
                <div className="px-4 py-3 border-b flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{crm.segment}</Badge>
                  <Badge variant="outline">Tier {crm.tier}</Badge>
                  <Badge variant="outline">{fmt(crm.points)} poin</Badge>
                </div>
                <InfoRow label="Total Kunjungan" value={`${fmt(crm.visits)} transaksi`} />
                <InfoRow label="Total Belanja" value={`IDR ${fmt(crm.totalSpend)}`} />
                <InfoRow
                  label="Kunjungan Terakhir"
                  value={crm.lastVisit ? format(new Date(crm.lastVisit), "dd-MM-yyyy") : "-"}
                />
                <InfoRow
                  label="Tanggal Lahir"
                  value={crm.birth_date ? format(new Date(crm.birth_date), "dd-MM-yyyy") : "-"}
                />
                <InfoRow label="Domisili" value={crm.domicile || "-"} />
                <InfoRow
                  label="Terdaftar Sejak"
                  value={crm.created_at ? format(new Date(crm.created_at), "dd-MM-yyyy") : "-"}
                  last
                />
              </>
            )}
          </SectionCard>
          <SectionCard title="Detail Kamar">
            {stays.length === 0 ? (
              <div className="p-4 text-sm text-muted-foreground">
                Tidak ada pesanan kamar pada tanggal ini.
              </div>
            ) : (
              stays.map((s: any, idx: number) => (
                <div key={s.id}>
                  <div className="px-4 py-2 border-b flex flex-wrap items-center gap-2 bg-muted/30">
                    <Badge variant="outline" className="font-mono">{s.bid || "-"}</Badge>
                    <Badge variant="outline" className="uppercase">{s.status || "-"}</Badge>
                    <Badge variant="outline">
                      {s.payment_status === "lunas" ? "LUNAS" : "BELUM LUNAS"}
                    </Badge>
                  </div>
                  <InfoRow
                    label="Kamar"
                    value={
                      s.rooms
                        ? `${s.rooms.room_number ? `${s.rooms.room_number} · ` : ""}${s.rooms.name || "-"}`
                        : "-"
                    }
                  />
                  <InfoRow label="Tanggal Menginap" value={format(new Date(s.date), "dd-MM-yyyy")} />
                  <InfoRow
                    label="Jam"
                    value={`${(s.start_time || "").slice(0, 5) || "-"} - ${(s.end_time || "").slice(0, 5) || "-"}`}
                  />
                  <InfoRow label="Durasi" value={s.duration || "-"} />
                  <InfoRow
                    label="Tarif Kamar"
                    value={`IDR ${fmt(Number(s.price) || 0)}`}
                    last={idx === stays.length - 1}
                  />
                </div>
              ))
            )}
          </SectionCard>
          </div>
        </div>

        {/* Produk Pesanan */}
        <div className="bg-card rounded-lg border">
          <div className="px-4 py-3 border-b flex items-center justify-between">
            <div className="font-semibold">Produk Pesanan</div>
            <Button variant="outline" size="sm" className="gap-2" onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4" /> Tambah Produk
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-muted-foreground">
                <tr>
                  <th className="text-left px-4 py-2 font-medium">Deskripsi</th>
                  <th className="text-left px-4 py-2 font-medium">Seri</th>
                  <th className="text-left px-4 py-2 font-medium">Qty</th>
                  <th className="text-right px-4 py-2 font-medium">Harga (IDR)</th>
                  <th className="text-right px-4 py-2 font-medium">Diskon</th>
                  <th className="text-right px-4 py-2 font-medium">Total Harga (IDR)</th>
                  <th className="text-right px-4 py-2 font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.id} className="border-t">
                    <td className="px-4 py-2">
                      <span className="text-foreground font-medium">{it.product_name}</span>
                    </td>
                    <td className="px-4 py-2 text-muted-foreground">-</td>
                    <td className="px-4 py-2 text-foreground">{it.quantity}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{fmt(it.unit_price)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{fmt(Number(it.discount || 0) * Number(it.quantity || 0))}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{fmt(it.subtotal)}</td>
                    <td className="px-4 py-2 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-foreground" onClick={() => setEditItem(it)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => removeItem(it.id)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
                {items.length === 0 && (
                  <tr><td colSpan={7} className="px-4 py-6 text-center text-muted-foreground">Tidak ada produk</td></tr>
                )}
                <tr className="bg-muted/30 border-t">
                  <td className="px-4 py-2 text-right text-foreground" colSpan={2}>Total Pesanan</td>
                  <td className="px-4 py-2 text-foreground">{items.reduce((s, it) => s + Number(it.quantity || 0), 0)}</td>
                  <td colSpan={4}></td>
                </tr>
                <SummaryRow label="Subtotal" value={`IDR ${fmt(grossSubtotal)}`} />
                <SummaryRow
                  label="Diskon"
                  value={`IDR ${fmt(totalDiscount)} (${grossSubtotal ? ((totalDiscount / grossSubtotal) * 100).toFixed(2) : "0.00"}%)`}
                  action="Pengaturan Diskon"
                  onAction={() => setDiscountOpen(true)}
                />
                <SummaryRow
                  label="Biaya Layanan"
                  value={`IDR ${fmt(Number(order.service_charge || 0))}`}
                  action={Number(order.service_charge || 0) > 0 ? "Nonaktifkan" : "Aktifkan"}
                  onAction={toggleServiceCharge}
                />
                <SummaryRow
                  label="Pajak"
                  value={`IDR ${fmt(Number(order.tax_amount || 0))}`}
                  action={Number(order.tax_amount || 0) > 0 ? "Nonaktifkan" : "Aktifkan"}
                  onAction={toggleTax}
                />
                <SummaryRow
                  label="Pembulatan"
                  value={`IDR ${fmt(Number((order as any).rounding || 0))}`}
                  action="Pengaturan Pembulatan"
                  onAction={() => openAdjust("rounding")}
                />
                <SummaryRow
                  label="Biaya admin"
                  value={`IDR ${fmt(Number((order as any).admin_fee || 0))}`}
                  action="Pengaturan Biaya Admin"
                  onAction={() => openAdjust("admin")}
                />
                <SummaryRow
                  label="Biaya Pengiriman"
                  value={`IDR ${fmt(Number((order as any).shipping_amount || 0))}`}
                  action="Pengaturan Biaya Pengiriman"
                  onAction={() => openAdjust("shipping")}
                />
                <SummaryRow label="Total Ditagihkan" value={`IDR ${fmt(grand)}`} bold />
                <SummaryRow
                  label={`Pembayaran ${(order.payment_method || "").toUpperCase() || "-"}`}
                  value={`IDR ${fmt(paid)}`}
                  action="Pengaturan Pembayaran"
                  onAction={() => { setPayMode("edit"); setPayOpen(true); }}
                />
                <SummaryRow
                  label="Pembayaran yang belum lunas"
                  value={`IDR ${fmt(outstanding)}`}
                  action={outstanding > 0 ? "+ Pembayaran" : undefined}
                  onAction={outstanding > 0 ? () => { setPayMode("add"); setPayOpen(true); } : undefined}
                />
              </tbody>
            </table>
          </div>
          <div className="px-4 py-3 text-xs text-right space-y-1 text-muted-foreground border-t">
            <div><span className="font-medium">Pembayaran via {order.payment_method ? String(order.payment_method).toUpperCase() : "-"} :</span> -</div>
            <div><span className="font-medium">Tambahan Pembayaran :</span> 0.00</div>
            <div><span className="font-medium">Referensi Pembayaran :</span> {order.reference_no || "-"}</div>
            <div><span className="font-medium">Tanggal Pembayaran :</span> {format(new Date(order.date), "dd-MMM-yyyy", { locale: idLocale })}</div>
          </div>
        </div>

        {/* Pelayan POS + Jatuh tempo */}
        <div className="grid md:grid-cols-2 gap-4">
          <SectionCard
            title="Pelayan POS"
            onEdit={editingSection === "attendant" ? undefined : openAttendantEdit}
          >
            {editingSection === "attendant" ? (
              <div className="p-4 space-y-3">
                <Label className="text-xs text-muted-foreground">Cari pelayan (staff outlet)</Label>
                <div className="relative">
                  <Search className="h-4 w-4 absolute left-3 top-3 text-muted-foreground" />
                  <Input
                    value={staffSearch || attendantDraft}
                    onChange={(e) => { setStaffSearch(e.target.value); setAttendantDraft(e.target.value); }}
                    placeholder="Ketik nama pelayan..."
                    className="pl-9"
                    autoFocus
                  />
                </div>
                <div className="max-h-56 overflow-auto border rounded-md divide-y">
                  {staffOptions
                    .filter((s) => {
                      const q = (staffSearch || "").trim().toLowerCase();
                      if (!q) return true;
                      return s.name.toLowerCase().includes(q);
                    })
                    .slice(0, 50)
                    .map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => { setAttendantDraft(s.name); setStaffSearch(s.name); }}
                        className={`w-full text-left px-3 py-2 text-sm hover:bg-muted flex items-center justify-between ${attendantDraft === s.name ? "bg-muted" : ""}`}
                      >
                        <span>{s.name}</span>
                        {attendantDraft === s.name && <Check className="h-4 w-4 text-primary" />}
                      </button>
                    ))}
                  {staffOptions.length === 0 && (
                    <div className="px-3 py-2 text-sm text-muted-foreground">Belum ada staff untuk outlet ini</div>
                  )}
                </div>
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setEditingSection(null)}><X className="h-4 w-4 mr-1" />Batal</Button>
                  <Button size="sm" onClick={() => savePatch({ attendant_name: attendantDraft || null })}>
                    <Check className="h-4 w-4 mr-1" />Simpan
                  </Button>
                </div>
              </div>
            ) : (
              <div className="p-4 text-foreground">{order.attendant_name || creatorName}</div>
            )}
          </SectionCard>
          <SectionCard
            title="Jatuh Tempo Pembayaran"
            onEdit={editingSection === "due_date" ? undefined : openDueEdit}
          >
            {editingSection === "due_date" ? (
              <div className="p-4 space-y-3">
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => setDuePreset(3)}>3 hari</Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setDuePreset(7)}>7 hari</Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setDuePreset(30)}>30 hari</Button>
                </div>
                <div>
                  <Label className="text-xs text-muted-foreground">Custom Tanggal</Label>
                  <Input type="date" value={dueDateDraft} onChange={(e) => setDueDateDraft(e.target.value)} />
                </div>
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setEditingSection(null)}><X className="h-4 w-4 mr-1" />Batal</Button>
                  <Button size="sm" onClick={() => savePatch({ due_date: dueDateDraft || null })}>
                    <Check className="h-4 w-4 mr-1" />Simpan
                  </Button>
                </div>
              </div>
            ) : (
              <div className="p-6 text-center">
                {format(
                  order.due_date
                    ? new Date(order.due_date)
                    : new Date(new Date(order.date).getTime() + 30 * 24 * 3600 * 1000),
                  "dd-MMM-yyyy",
                  { locale: idLocale }
                )}
              </div>
            )}
          </SectionCard>
        </div>

        {/* Catatan + Invoice Footer */}
        <div className="grid md:grid-cols-2 gap-4">
          <SectionCard
            title="Catatan"
            onEdit={editingSection === "note_card" ? undefined : openNoteCardEdit}
            extra={
              <Badge variant="outline" className="text-foreground border-primary/40 gap-1">
                <StickyNote className="h-3 w-3" /> Pembeli
              </Badge>
            }
          >
            {editingSection === "note_card" ? (
              <div className="p-4 space-y-2">
                <Textarea value={noteCardDraft} onChange={(e) => setNoteCardDraft(e.target.value)} className="min-h-[120px]" />
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setEditingSection(null)}><X className="h-4 w-4 mr-1" />Batal</Button>
                  <Button size="sm" onClick={() => savePatch({ note: noteCardDraft })}>
                    <Check className="h-4 w-4 mr-1" />Simpan
                  </Button>
                </div>
              </div>
            ) : (
              <div className="p-4 bg-muted/30 min-h-[120px] text-muted-foreground text-sm">
                {order.note || "Tidak ada"}
              </div>
            )}
          </SectionCard>
          <SectionCard
            title="Invoice Footer"
            onEdit={editingSection === "footer" ? undefined : openFooterEdit}
          >
            {editingSection === "footer" ? (
              <div className="p-4 space-y-2">
                <Textarea value={footerDraft} onChange={(e) => setFooterDraft(e.target.value)} className="min-h-[120px]" />
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setEditingSection(null)}><X className="h-4 w-4 mr-1" />Batal</Button>
                  <Button size="sm" onClick={() => savePatch({ invoice_footer: footerDraft || null })}>
                    <Check className="h-4 w-4 mr-1" />Simpan
                  </Button>
                </div>
              </div>
            ) : (
            <div className="p-4 bg-muted/30 min-h-[120px] text-sm">
              <div className="text-foreground whitespace-pre-wrap">
                {order.invoice_footer || "Tidak ada"}
              </div>
              <div className="mt-6 text-muted-foreground">Untuk info lebih lanjut, bisa hubungi Tim Support kami</div>
            </div>
            )}
          </SectionCard>
        </div>

        {/* File Lampiran */}
        <div className="bg-card rounded-lg border">
          <div className="px-4 py-3 border-b flex items-center justify-between">
            <div className="font-semibold">File Lampiran</div>
            <Button variant="outline" size="sm" className="gap-2" onClick={() => toast.info("Belum tersedia")}>
              <Plus className="h-4 w-4" /> Tambah
            </Button>
          </div>
          <div className="p-4 flex flex-wrap gap-2">
            {(order.payment_proof_urls || []).length === 0 ? (
              <div className="text-sm text-muted-foreground">Tidak ada lampiran</div>
            ) : (
              (order.payment_proof_urls as string[]).map((u, i) => (
                <a key={i} href={u} target="_blank" rel="noreferrer"
                  className="block h-20 w-20 rounded border overflow-hidden bg-muted">
                  <img src={u} alt="lampiran" className="h-full w-full object-cover" />
                </a>
              ))
            )}
          </div>
        </div>

        {/* Batalkan orderan */}
        <div className="bg-card rounded-lg border">
          <Button variant="ghost"
            onClick={() => void cancelOrder()}
            className="w-full py-4 flex items-center justify-center gap-2 text-destructive font-medium hover:bg-destructive/5"
          >
            <Trash2 className="h-4 w-4" /> Batalkan orderan
          </Button>
        </div>

        {/* Log */}
        <div className="bg-card rounded-lg border">
          <div className="px-4 py-3 border-b font-semibold flex items-center justify-between">
            <span>Log</span>
            <span className="text-xs font-normal text-muted-foreground">{history.length} perubahan</span>
          </div>
          <div className="p-4 text-sm space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-foreground">Terakhir Diperbarui</span>
              <span>{creatorName}, {format(new Date(order.updated_at), "dd-MMM-yyyy HH:mm:ss", { locale: idLocale })}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-foreground">Waktu Pembuatan</span>
              <span>{creatorName}, {format(new Date(order.created_at), "dd-MMM-yyyy HH:mm:ss", { locale: idLocale })}</span>
            </div>

            <div className="pt-3 mt-2 border-t">
              <div className="font-medium mb-2">Riwayat Perubahan</div>
              {history.length === 0 ? (
                <p className="text-muted-foreground">Belum ada perubahan tercatat.</p>
              ) : (
                <ul className="space-y-2">
                  {(historyAll ? history : history.slice(0, 10)).map((h) => (
                    <li key={h.id} className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1">
                      <span className="text-foreground break-words">{h.description}</span>
                      <span className="text-muted-foreground whitespace-nowrap">
                        {h.user_name}, {format(new Date(h.created_at), "dd-MMM-yyyy HH:mm:ss", { locale: idLocale })}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {history.length > 10 && (
                <button
                  className="mt-3 text-primary hover:underline text-xs"
                  onClick={() => setHistoryAll((v) => !v)}
                >
                  {historyAll ? "Tampilkan lebih sedikit" : `Lihat semua (${history.length})`}
                </button>
              )}
            </div>
          </div>
        </div>

      </div>

      <PaymentDialog
        open={payOpen}
        onClose={() => setPayOpen(false)}
        remaining={payMode === "add" ? outstanding : grand}
        paymentMethods={paymentMethods.map((m) => ({ id: m.id, name: m.name }))}
        initialMethod={payMode === "edit" ? (order?.payment_method || "") : ""}
        initialReff={payMode === "edit" ? (order?.reference_no || "") : ""}
        initialAmount={payMode === "edit" ? Number(order?.amount || 0) : outstanding}
        initialDate={order?.date ? new Date(order.date) : new Date()}
        onApply={applyPayment}
      />

      <DiscountDialog
        key={discountOpen ? "disc-open" : "disc-closed"}
        open={discountOpen}
        onClose={() => setDiscountOpen(false)}
        baseAmount={items.reduce((s, it) => s + Number(it.unit_price || 0) * Number(it.quantity || 0), 0)}
        initialMode={orderDiscountMode}
        initialValue={orderDiscountValue || totalDiscount}
        onApply={(abs, mode, value) => applyOrderDiscount(abs, mode, value)}
        title="Pengaturan Diskon"
      />

      <EditItemDialog
        key={editItem?.id || "edit-closed"}
        item={editItem}
        onClose={() => setEditItem(null)}
        onSave={saveItemEdit}
      />

      <Dialog open={!!adjustKind} onOpenChange={(v) => !v && setAdjustKind(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{adjustKind ? adjustLabels[adjustKind] : ""}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            {adjustKind === "admin" && (
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={adjustMode === "rp" ? "default" : "outline"}
                  onClick={() => setAdjustMode("rp")}
                  className="flex-1"
                >
                  Rp
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={adjustMode === "pct" ? "default" : "outline"}
                  onClick={() => setAdjustMode("pct")}
                  className="flex-1"
                >
                  %
                </Button>
              </div>
            )}
            <Label className="text-xs text-muted-foreground">
              {adjustKind === "admin" && adjustMode === "pct" ? "Persentase (%)" : "Nominal (Rp)"}
            </Label>
            <Input
              inputMode="numeric"
              value={adjustValue ? new Intl.NumberFormat("id-ID").format(adjustValue) : ""}
              onChange={(e) => {
                const raw = e.target.value.replace(/[^\d-]/g, "");
                setAdjustValue(raw ? parseInt(raw, 10) : 0);
              }}
              placeholder="0"
              autoFocus
            />
            {adjustKind === "admin" && adjustMode === "pct" && (
              <p className="text-xs text-muted-foreground">
                Dihitung dari subtotal produk (sebelum diskon & biaya lain).
              </p>
            )}
            {adjustKind === "rounding" && (
              <>
                {roundingSuggestions.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <p className="text-xs text-muted-foreground">
                      Referensi pembulatan dari total {new Intl.NumberFormat("id-ID").format(preRoundTotal)}:
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {roundingSuggestions.map((s) => (
                        <Button
                          key={s.target}
                          type="button"
                          variant={adjustValue === s.delta ? "default" : "outline"}
                          size="sm"
                          onClick={() => setAdjustValue(s.delta)}
                          className="flex-col h-auto py-2"
                        >
                          <span className="font-semibold">{s.label}</span>
                          <span className="text-[10px] opacity-80">
                            ({s.delta >= 0 ? "+" : ""}
                            {new Intl.NumberFormat("id-ID").format(s.delta)})
                          </span>
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  Atau isi manual. Boleh negatif untuk pembulatan ke bawah.
                </p>
                <div className="rounded-md border bg-muted/40 p-3 space-y-1">
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>Total sebelum pembulatan</span>
                    <span className="tabular-nums">Rp {new Intl.NumberFormat("id-ID").format(preRoundTotal)}</span>
                  </div>
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>Pembulatan</span>
                    <span className="tabular-nums">
                      {adjustValue >= 0 ? "+" : "-"} Rp {new Intl.NumberFormat("id-ID").format(Math.abs(adjustValue))}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm font-semibold pt-1 border-t">
                    <span>Total dibayar customer</span>
                    <span className="tabular-nums">
                      Rp {new Intl.NumberFormat("id-ID").format(preRoundTotal + adjustValue)}
                    </span>
                  </div>
                </div>
              </>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAdjustKind(null)}>Batal</Button>
            <Button onClick={saveAdjust}>Simpan</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!confirmSaveCustomer} onOpenChange={(v) => !v && setConfirmSaveCustomer(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Pelanggan tidak ditemukan</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            Data pelanggan ini belum ada di database. Apakah Anda ingin menyimpannya sebagai pelanggan baru?
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={confirmNoSaveCustomer}>Tidak</Button>
            <Button onClick={confirmYesSaveCustomer} disabled={savingCustomer}>Ya, Simpan</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Tambah Produk</DialogTitle></DialogHeader>
          <div className="relative">
            <Search className="h-4 w-4 absolute left-3 top-3 text-muted-foreground" />
            <Input
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              placeholder="Cari produk..."
              className="pl-9"
              autoFocus
            />
          </div>
          <div className="max-h-80 overflow-auto divide-y border rounded-md">
            {products
              .filter((p) => !productSearch || p.name.toLowerCase().includes(productSearch.toLowerCase()))
              .slice(0, 100)
              .map((p) => (
                <button
                  key={p.id}
                  onClick={() => addProduct(p)}
                  className="w-full flex items-center justify-between px-3 py-2 hover:bg-muted text-left"
                >
                  <span className="text-sm">{p.name}</span>
                  <span className="text-sm tabular-nums text-muted-foreground">Rp {fmt(p.price)}</span>
                </button>
              ))}
            {products.length === 0 && (
              <div className="p-4 text-center text-sm text-muted-foreground">Tidak ada produk</div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function EditItemDialog({
  item, onClose, onSave,
}: {
  item: OrderItem | null;
  onClose: () => void;
  onSave: (patch: { quantity: number; unit_price: number; discount: number; discount_mode: "rp" | "pct"; discount_value: number }) => void;
}) {
  const [qty, setQty] = useState(1);
  const [price, setPrice] = useState(0);
  const [discMode, setDiscMode] = useState<"rp" | "pct">("rp");
  const [discValue, setDiscValue] = useState(0);

  useEffect(() => {
    if (item) {
      setQty(Number(item.quantity || 1));
      setPrice(Number(item.unit_price || 0));
      setDiscMode((item.discount_mode as "rp" | "pct") || "rp");
      setDiscValue(Number(item.discount_value || 0));
    }
  }, [item]);

  const discountAbs = discMode === "pct"
    ? Math.round((price * Math.min(100, Math.max(0, discValue))) / 100)
    : Math.max(0, discValue);
  const subtotal = Math.max(0, (price - discountAbs) * qty);

  return (
    <Dialog open={!!item} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Edit Item</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div>
            <Label className="text-xs text-muted-foreground">Produk</Label>
            <div className="text-sm font-medium">{item?.product_name}</div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs text-muted-foreground">Qty</Label>
              <Input type="number" min={1} value={qty || ""} onChange={(e) => setQty(parseInt(e.target.value) || 0)} />
            </div>
            <div>
              <Label className="text-xs text-muted-foreground">Harga (Rp)</Label>
              <Input
                inputMode="numeric"
                value={price ? new Intl.NumberFormat("id-ID").format(price) : ""}
                onChange={(e) => {
                  const raw = e.target.value.replace(/[^\d]/g, "");
                  setPrice(raw ? parseInt(raw, 10) : 0);
                }}
              />
            </div>
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">Diskon</Label>
            <div className="flex gap-2 mt-1">
              <div className="inline-flex rounded-md border p-0.5">
                <button
                  type="button"
                  onClick={() => setDiscMode("rp")}
                  className={`px-3 py-1 text-sm rounded ${discMode === "rp" ? "bg-primary text-foreground-foreground" : ""}`}
                >Rp</button>
                <button
                  type="button"
                  onClick={() => setDiscMode("pct")}
                  className={`px-3 py-1 text-sm rounded ${discMode === "pct" ? "bg-primary text-foreground-foreground" : ""}`}
                >%</button>
              </div>
              {discMode === "rp" ? (
                <Input
                  inputMode="numeric"
                  value={discValue ? new Intl.NumberFormat("id-ID").format(discValue) : ""}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/[^\d]/g, "");
                    setDiscValue(raw ? parseInt(raw, 10) : 0);
                  }}
                  className="flex-1 tabular-nums"
                />
              ) : (
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={discValue || ""}
                  onChange={(e) => setDiscValue(parseFloat(e.target.value) || 0)}
                  className="flex-1"
                />
              )}
            </div>
          </div>
          <div className="rounded-md bg-muted px-3 py-2 text-sm flex items-center justify-between">
            <span className="text-muted-foreground">Subtotal</span>
            <span className="font-semibold tabular-nums">Rp {new Intl.NumberFormat("id-ID").format(subtotal)}</span>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Batal</Button>
          <Button onClick={() => onSave({
            quantity: qty,
            unit_price: price,
            discount: discountAbs,
            discount_mode: discMode,
            discount_value: discValue,
          })}>Simpan</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SectionCard({
  title, extra, children, onEdit, onTitleClick, className,
}: {
  title: string;
  extra?: React.ReactNode | undefined;
  children: React.ReactNode;
  onEdit?: (() => void) | undefined;
  onTitleClick?: (() => void) | undefined;
  className?: string | undefined;
}) {
  return (
    <div className={`bg-card rounded-lg border ${className || ""}`}>
      <div className="px-4 py-3 border-b flex items-center justify-between">
        {onTitleClick ? (
          <button
            type="button"
            onClick={onTitleClick}
            className="font-semibold text-primary hover:underline underline-offset-2 cursor-pointer"
          >
            {title}
          </button>
        ) : (
          <div className="font-semibold">{title}</div>
        )}
        <div className="flex items-center gap-2">
          {extra}
          {onEdit && (
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-foreground"
              onClick={onEdit}
              aria-label={`Edit ${title}`}
            >
              <Pencil className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
      <div>{children}</div>
    </div>
  );
}

function InfoRow({ label, value, last }: { label: string; value: string; last?: boolean | undefined }) {
  return (
    <div className={`flex items-center justify-between px-4 py-3 ${last ? "" : "border-b"}`}>
      <span className="text-foreground text-sm">{label}</span>
      <span className="text-sm">{value}</span>
    </div>
  );
}

function SummaryRow({ label, value, action, bold, onAction, extraAction, onExtraAction }: { label: string; value: string; action?: string | undefined; bold?: boolean | undefined; onAction?: (() => void) | undefined; extraAction?: string | undefined; onExtraAction?: (() => void) | undefined }) {
  return (
    <tr className="border-t">
      <td colSpan={4} className={`px-4 py-2 text-right text-foreground ${bold ? "font-semibold" : ""}`}>{label}</td>
      <td></td>
      <td className={`px-4 py-2 text-right tabular-nums ${bold ? "font-semibold" : ""}`}>{value}</td>
      <td className="px-4 py-2 text-right text-foreground text-xs">
        <div className="flex justify-end gap-2">
          {action ? <button onClick={onAction} className="hover:underline whitespace-nowrap">⚙ {action}</button> : null}
          {extraAction ? <button onClick={onExtraAction} className="hover:underline whitespace-nowrap">⚙ {extraAction}</button> : null}
        </div>
      </td>
    </tr>
  );
}