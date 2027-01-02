import AnkaLoadingIcon from "@/components/AnkaLoadingIcon";
import { fetchGroupBilling, billingRoomTotal, type BillingRoom } from "@/utils/groupBookingBilling";
import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { User, Clock, LogIn, LogOut, CheckCircle, AlertCircle, Edit, Trash2, Plus, ChevronDown, Printer } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { useStore } from "@/contexts/StoreContext";
import { logActivity } from "@/utils/activityLogger";
import { formatDokuPaidAt } from "@/utils/dokuTransactions";
import CheckInDepositPopup from "@/components/deposit/CheckInDepositPopup";
import CheckOutDepositPopup from "@/components/deposit/CheckOutDepositPopup";
import CancelBookingDialog from "@/components/booking/CancelBookingDialog";
import BookingPaymentDialog from "@/components/booking/BookingPaymentDialog";
import { usePermissions } from "@/hooks/usePermissions";
import { printBookingReceipt } from "@/lib/directPrint";
import { CreditCard } from "lucide-react";

interface BookingDetailPopupProps {
  isOpen: boolean;
  onClose: () => void;
  bookingId: string | null;
  statusColors: Record<string, string>;
  onStatusChange?: (() => void) | undefined;
  onEdit?: (() => void) | undefined;
}

interface BookingDetail {
  id: string;
  bid: string | null;
  customer_name: string;
  phone: string;
  date: string;
  start_time: string;
  end_time: string;
  duration: number;
  status: string | null;
  price: number;
  note: string | null;
  created_at: string;
  created_by: string;
  checked_in_at: string | null;
  checked_in_by: string | null;
  checked_out_at: string | null;
  checked_out_by: string | null;
  confirmed_at: string | null;
  confirmed_by: string | null;
  room_name: string;
  room_id: string;
  store_id: string | null;
  variant_name?: string | undefined;
  variant_id?: string | null | undefined;
  discount_type?: string | null | undefined;
  discount_value?: number | null | undefined;
  discount_applies_to?: string | null | undefined;
  payment_method?: string | null | undefined;
  payment_method_2?: string | null | undefined;
  reference_no?: string | null | undefined;
  reference_no_2?: string | null | undefined;
  dual_payment?: boolean | null | undefined;
  price_2?: number | null | undefined;
  payment_status?: string | null | undefined;
  variant_price?: number | undefined;
  variant_duration_type?: string | null | undefined;
  variant_duration_value?: number | null | undefined;
}

interface ActivityLogEntry {
  id: string;
  action_type: string;
  description: string;
  user_name: string;
  created_at: string;
}

interface TrackingEntry {
  action: string;
  user_name: string;
  timestamp: string;
  description: string;
  icon: React.ReactNode;
  isPayment?: boolean | undefined;
}

export default function BookingDetailPopup({
  isOpen,
  onClose,
  bookingId,
  statusColors,
  onStatusChange,
  onEdit,
}: BookingDetailPopupProps) {
  const { currentStore } = useStore();
  const [booking, setBooking] = useState<BookingDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [profiles, setProfiles] = useState<Record<string, string>>({});
  const [sharedBilling, setSharedBilling] = useState<Awaited<ReturnType<typeof fetchGroupBilling>> | null>(null);
  const [products, setProducts] = useState<any[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLogEntry[]>([]);
  const [dokuPayments, setDokuPayments] = useState<Array<{ id: string; invoice_number: string; amount: number; channel: string | null; paid_at: string }>>([]);
  const [roomDeposits, setRoomDeposits] = useState<Set<string>>(new Set());
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const { hasPermission } = usePermissions(isOpen);
  
  // Check-in deposit popup state
  const [checkInDepositPopup, setCheckInDepositPopup] = useState<{
    open: boolean;
    onConfirmCallback: (() => Promise<void>) | null;
  }>({ open: false, onConfirmCallback: null });

  // Check-out deposit popup state
  const [checkOutDepositPopup, setCheckOutDepositPopup] = useState<{
    open: boolean;
    onConfirmCallback: (() => Promise<void>) | null;
  }>({ open: false, onConfirmCallback: null });

  useEffect(() => {
    if (isOpen && bookingId) {
      fetchBookingDetail();
      fetchRoomDeposits();
    }
  }, [isOpen, bookingId]);

  const fetchRoomDeposits = async () => {
    if (!currentStore) return;
    try {
      const { data, error } = await supabase
        .from("room_deposits")
        .select("room_id")
        .eq("store_id", currentStore.id)
        .eq("status", "active");

      if (error) throw error;
      setRoomDeposits(new Set(data?.map(d => d.room_id) || []));
    } catch (error) {
      console.error("Error fetching room deposits:", error);
    }
  };

  const fetchBookingDetail = async () => {
    if (!bookingId) return;
    setLoading(true);

    try {
      // Fetch booking detail
      const { data: bookingData, error: bookingError } = await supabase
        .from("bookings")
        .select(`
          *,
          rooms (name)
        `)
        .eq("id", bookingId)
        .single();

      if (bookingError) throw bookingError;

      // Collect all user IDs to fetch
      const userIds = [
        bookingData.created_by,
        bookingData.checked_in_by,
        bookingData.checked_out_by,
        bookingData.confirmed_by,
      ].filter((id): id is string => typeof id === "string" && id.length > 0);

      // Fetch profiles for users
      if (userIds.length > 0) {
        const { data: profilesData } = await supabase
          .from("profiles")
          .select("id, name")
          .in("id", userIds);

        const profileMap: Record<string, string> = {};
        profilesData?.forEach((p) => {
          profileMap[p.id] = p.name;
        });
        setProfiles(profileMap);
      }

      // Fetch booking products
      const { data: productsData } = await supabase
        .from("booking_products")
        .select("*")
        .eq("booking_id", bookingId);

      const shared = await fetchGroupBilling(bookingData);
      setSharedBilling(shared);
      setProducts(shared?.products || productsData || []);

      // Fetch activity and DOKU receipt history for this booking or its billing group.
      const bookingIds = shared?.rooms.length ? shared.rooms.map(room => room.id) : [bookingId];
      const [logsResult, paymentsResult] = await Promise.all([
        supabase.from("activity_logs")
          .select("*")
          .eq("entity_type", "Booking")
          .eq("entity_id", bookingId)
          .order("created_at", { ascending: true }),
        supabase.from("doku_booking_attempts")
          .select("id, invoice_number, amount, channel, paid_at")
          .in("booking_id", bookingIds)
          .eq("status", "success")
          .not("paid_at", "is", null)
          .order("paid_at", { ascending: true }),
      ]);

      setActivityLogs(logsResult.data || []);
      setDokuPayments((paymentsResult.data || []).filter(payment => payment.paid_at) as Array<{ id: string; invoice_number: string; amount: number; channel: string | null; paid_at: string }>);

      // Fetch variant name and price if variant_id exists
      let variantName = undefined;
      let variantPrice = undefined;
      let variantDurationType: string | null = null;
      let variantDurationValue: number | null = null;
      if (bookingData.variant_id) {
        const { data: variantData } = await supabase
          .from("room_variants")
          .select("variant_name, price, booking_duration_type, booking_duration_value")
          .eq("id", bookingData.variant_id)
          .single();
        variantName = variantData?.variant_name;
        variantPrice = variantData?.price;
        if ((bookingData as any).variant_price_override != null) {
          variantPrice = Number((bookingData as any).variant_price_override);
        }
        variantDurationType = (bookingData as any).booking_duration_type || variantData?.booking_duration_type || "hours";
        variantDurationValue = Number((bookingData as any).booking_duration_value ?? variantData?.booking_duration_value ?? 1);
      }

      setBooking({
        ...bookingData,
        room_name: bookingData.rooms?.name || "Unknown",
        variant_name: variantName,
        variant_price: variantPrice,
        variant_duration_type: variantDurationType,
        variant_duration_value: variantDurationValue,
      });
    } catch (error) {
      console.error("Error fetching booking detail:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleStatusChange = async (newStatus: string) => {
    if (!booking || !bookingId) return;
    if (newStatus === "BATAL") {
      window.setTimeout(() => setCancelDialogOpen(true), 150);
      return;
    }
    
    // If changing to Check In, show deposit popup only if no active deposit exists
    if (newStatus === "CI") {
      const hasActiveDeposit = roomDeposits.has(booking.room_id);
      
      // Skip deposit popup if room already has active deposit
      if (!hasActiveDeposit) {
        setCheckInDepositPopup({
          open: true,
          onConfirmCallback: async () => {
            await executeStatusChange(newStatus);
          },
        });
        return;
      }
    }
    
    // If changing to Check Out, check for active deposits first
    if (newStatus === "CO") {
      const hasActiveDeposit = roomDeposits.has(booking.room_id);
      
      if (hasActiveDeposit) {
        setCheckOutDepositPopup({
          open: true,
          onConfirmCallback: async () => {
            await executeStatusChange(newStatus);
          },
        });
        return;
      }
    }
    
    await executeStatusChange(newStatus);
  };

  const executeStatusChange = async (newStatus: string, cancelReason?: string) => {
    if (!booking || !bookingId) return;
    
    setUpdatingStatus(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        toast({
          title: "Error",
          description: "Anda harus login untuk mengubah status",
          variant: "destructive",
        });
        return;
      }

      const updateData: any = {
        status: newStatus,
        updated_at: new Date().toISOString(),
      };
      if (newStatus === "BATAL" && cancelReason) {
        const reasonLine = `Alasan pembatalan: ${cancelReason}`;
        updateData.note = booking.note ? `${booking.note}\n\n${reasonLine}` : reasonLine;
      }

      // Add timestamp and user for specific status changes
      if (newStatus === "CI") {
        updateData.checked_in_at = new Date().toISOString();
        updateData.checked_in_by = user.id;
      } else if (newStatus === "CO") {
        updateData.checked_out_at = new Date().toISOString();
        updateData.checked_out_by = user.id;
      } else if (newStatus === "BO") {
        updateData.confirmed_at = new Date().toISOString();
        updateData.confirmed_by = user.id;
      }

      const { error } = await supabase
        .from("bookings")
        .update(updateData)
        .eq("id", bookingId);

      if (error) throw error;

      // Log activity
      const statusLabels: Record<string, string> = {
        BO: "Reservasi",
        CI: "Check In",
        CO: "Check Out",
        BATAL: "Batal",
      };

      await logActivity({
        actionType: "updated",
        entityType: "Booking",
        entityId: bookingId,
        description: `Mengubah status booking ${booking.customer_name} ke ${statusLabels[newStatus] || newStatus}${cancelReason ? `. Alasan: ${cancelReason}` : ""}`,
        storeId: booking.store_id || currentStore?.id,
      });

      // Update room_daily_status for CO status - use TODAY as the checkout date
      if (newStatus === "CO" && booking.room_id) {
        const todayStr = format(new Date(), "yyyy-MM-dd");
        await supabase
          .from("room_daily_status")
          .upsert({
            room_id: booking.room_id,
            date: todayStr,
            status: "Kotor",
            updated_by: user.id,
            updated_at: new Date().toISOString(),
          }, { onConflict: "room_id,date" });
      }

      toast({
        title: "Berhasil",
        description: `Status berhasil diubah ke ${statusLabels[newStatus] || newStatus}`,
      });

      // Refresh booking data and deposits
      await fetchBookingDetail();
      await fetchRoomDeposits();
      
      // Notify parent component
      onStatusChange?.();
    } catch (error: any) {
      console.error("Error updating status:", error);
      toast({
        title: "Gagal",
        description: error.message || "Gagal mengubah status",
        variant: "destructive",
      });
    } finally {
      setUpdatingStatus(false);
    }
  };

  const getAvailableStatuses = () => {
    const currentStatus = booking?.status || "BO";
    // Define valid status transitions
    const transitions: Record<string, string[]> = {
      BO: ["CI", "BATAL"],
      CI: ["CO", "BATAL"],
      CO: [], // Cannot change from CO
      BATAL: [], // Cannot change from BATAL
    };
    return transitions[currentStatus] || [];
  };

  const getStatusLabel = (status: string | null) => {
    switch (status) {
      case "BO":
        return "Reservasi";
      case "CI":
        return "Check In";
      case "CO":
        return "Check Out";
      case "BATAL":
        return "BATAL";
      default:
        return "Reservasi";
    }
  };

  const getStatusColor = (status: string | null) => {
    return statusColors[status || "BO"] || "#87CEEB";
  };

  const getActionIcon = (actionType: string, description: string) => {
    if (actionType === "created") {
      return <Plus className="h-4 w-4 text-blue-500" />;
    } else if (actionType === "updated") {
      if (description.toLowerCase().includes("check in") || description.toLowerCase().includes("ci")) {
        return <LogIn className="h-4 w-4 text-emerald-500" />;
      } else if (description.toLowerCase().includes("check out") || description.toLowerCase().includes("co")) {
        return <LogOut className="h-4 w-4 text-orange-500" />;
      } else if (description.toLowerCase().includes("batal")) {
        return <AlertCircle className="h-4 w-4 text-red-500" />;
      } else if (description.toLowerCase().includes("konfirmasi") || description.toLowerCase().includes("bo")) {
        return <CheckCircle className="h-4 w-4 text-green-500" />;
      }
      return <Edit className="h-4 w-4 text-yellow-500" />;
    } else if (actionType === "deleted") {
      return <Trash2 className="h-4 w-4 text-red-500" />;
    } else if (actionType === "check-in") {
      return <LogIn className="h-4 w-4 text-emerald-500" />;
    } else if (actionType === "check-out") {
      return <LogOut className="h-4 w-4 text-orange-500" />;
    } else if (actionType === "confirm") {
      return <CheckCircle className="h-4 w-4 text-green-500" />;
    }
    return <User className="h-4 w-4 text-gray-500" />;
  };

  const getTrackingHistory = (): TrackingEntry[] => {
    const activities = activityLogs.map((log) => ({
      action: log.action_type === "created" ? "Dibuat" : 
              log.action_type === "updated" ? "Diubah" : 
              log.action_type === "deleted" ? "Dihapus" :
              log.action_type === "check-in" ? "Check In" :
              log.action_type === "check-out" ? "Check Out" :
              log.action_type === "confirm" ? "Dikonfirmasi" : log.action_type,
      user_name: log.user_name,
      timestamp: log.created_at,
      description: log.description,
      icon: getActionIcon(log.action_type, log.description),
    }));
    const receipts: TrackingEntry[] = dokuPayments.map(payment => ({
      action: "Uang Diterima",
      user_name: "DOKU",
      timestamp: payment.paid_at,
      description: `${payment.channel || "QRIS"} • Rp ${new Intl.NumberFormat("id-ID").format(Number(payment.amount))} • ${payment.invoice_number}`,
      icon: <CheckCircle className="h-4 w-4 text-success" />,
      isPayment: true,
    }));
    return [...activities, ...receipts].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      minimumFractionDigits: 0,
    }).format(amount);
  };

  const formatDateTime = (dateString: string) => {
    return format(new Date(dateString), "d MMM yyyy HH:mm", { locale: idLocale });
  };

  const handlePrintReceipt = () => {
    if (booking) {
      void printBookingReceipt({
        storeId: booking.store_id || currentStore?.id,
        bookingId: booking.id,
      });
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              Detail Booking
              {booking?.bid && (
                <Badge variant="outline" className="font-mono">
                  {booking.bid}
                </Badge>
              )}
            </div>
            {booking && (
              <div className="flex items-center gap-2">
                {onEdit && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => { onEdit(); onClose(); }}
                    className="gap-1"
                  >
                    <Edit className="h-4 w-4" />
                    Edit
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handlePrintReceipt}
                  className="gap-1"
                >
                  <Printer className="h-4 w-4" />
                  Print
                </Button>
              </div>
            )}
          </DialogTitle>
        </DialogHeader>

        {loading ? (
          <div className="flex justify-center py-8">
            <AnkaLoadingIcon className="h-8 w-8" />
          </div>
        ) : booking ? (
          <div className="space-y-4">
            {/* Status */}
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Status</span>
              {getAvailableStatuses().length > 0 ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={updatingStatus}
                      className="gap-1 font-semibold"
                      style={{
                        backgroundColor: getStatusColor(booking.status),
                        color: booking.status === "CO" || booking.status === "BATAL" ? "#fff" : "#1F2937",
                        borderColor: getStatusColor(booking.status),
                      }}
                    >
                      {updatingStatus ? (
                        <AnkaLoadingIcon className="h-3 w-3" />
                      ) : (
                        <>
                          {getStatusLabel(booking.status)}
                          <ChevronDown className="h-3 w-3" />
                        </>
                      )}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {getAvailableStatuses().map((status) => (
                      <DropdownMenuItem
                        key={status}
                        onClick={() => handleStatusChange(status)}
                        className="cursor-pointer"
                      >
                        <div
                          className="w-3 h-3 rounded-full mr-2"
                          style={{ backgroundColor: getStatusColor(status) }}
                        />
                        {getStatusLabel(status)}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <Badge
                  style={{
                    backgroundColor: getStatusColor(booking.status),
                    color: booking.status === "CO" || booking.status === "BATAL" ? "#fff" : "#1F2937",
                  }}
                >
                  {getStatusLabel(booking.status)}
                </Badge>
              )}
            </div>

            <Separator />

            {/* Customer Info */}
            <div className="space-y-2">
              <h4 className="font-semibold text-sm">Informasi Pelanggan</h4>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <span className="text-muted-foreground">Nama</span>
                <span>{booking.customer_name}</span>
                <span className="text-muted-foreground">Telepon</span>
                <span>{booking.phone}</span>
              </div>
            </div>

            <Separator />

            {/* Booking Info */}
            <div className="space-y-2">
              <h4 className="font-semibold text-sm">Informasi Booking</h4>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <span className="text-muted-foreground">Ruangan</span>
                <span>{booking.room_name}</span>
                {booking.variant_name && (
                  <>
                    <span className="text-muted-foreground">Varian</span>
                    <span>{booking.variant_name}</span>
                  </>
                )}
                <span className="text-muted-foreground">Tanggal</span>
                <span>{format(new Date(booking.date), "d MMMM yyyy", { locale: idLocale })}</span>
                <span className="text-muted-foreground">Waktu</span>
                <span>{booking.start_time.slice(0, 5)} - {booking.end_time.slice(0, 5)}</span>
                <span className="text-muted-foreground">Durasi</span>
                <span>{booking.duration} jam</span>
              </div>
            </div>

            <Separator />

            {/* Payment Details */}
            <div className="space-y-3">
              <h4 className="font-semibold text-sm">Detail Pembayaran</h4>
              
              {/* Price Breakdown */}
              <div className="bg-muted/50 rounded-lg p-3 space-y-2 text-sm">
                {(() => {
                  // Calculate room subtotal - for monthly/weekly variants, use duration_value not days
                  const financial = sharedBilling?.totals.owner || booking;
                  const roomSubtotal = sharedBilling ? sharedBilling.totals.roomTotal : booking.variant_price 
                    ? (booking.variant_duration_type === "months" || booking.variant_duration_type === "weeks")
                      ? booking.variant_price * (booking.variant_duration_value || 1)
                      : booking.variant_price * booking.duration
                    : booking.price; // fallback for OTA
                  const productTotal = products.reduce((sum, p) => sum + p.subtotal, 0);
                  let discountAmount = 0;
                  if (booking.discount_value && booking.discount_value > 0) {
                    if (booking.discount_type === "percentage" || booking.discount_type === "percent") {
                      const base = booking.discount_applies_to === "product" ? productTotal : roomSubtotal;
                      discountAmount = Math.round(base * (booking.discount_value / 100));
                    } else {
                      discountAmount = booking.discount_value;
                    }
                  }
                  if (sharedBilling) discountAmount = sharedBilling.totals.discount;
                  const grandTotal = roomSubtotal + productTotal - discountAmount;
                  const totalPaid = sharedBilling?.totals.paid ?? ((booking.price || 0) + (booking.dual_payment && booking.price_2 ? booking.price_2 : 0));
                  const remaining = grandTotal - totalPaid;
                  const isLunas = totalPaid >= grandTotal && grandTotal > 0;

                  return (
                    <>
                      {sharedBilling?.rooms.map((room, index) => <div key={room.id} className="flex justify-between gap-3"><span>Kamar {index + 1} · {room.rooms?.name}</span><span>{formatCurrency(billingRoomTotal(room))}</span></div>)}
                      {/* Room Price */}
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">
                          Harga Kamar {booking.variant_name ? `(${booking.variant_name})` : ""}
                        </span>
                        <span>{formatCurrency(roomSubtotal)}</span>
                      </div>
                      
                      {/* Products */}
                      {products.length > 0 && (
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Total Produk</span>
                          <span>{formatCurrency(productTotal)}</span>
                        </div>
                      )}

                      {/* Discount */}
                      {financial.discount_value && financial.discount_value > 0 && (
                        <div className="flex justify-between text-red-600">
                          <span>Diskon {financial.discount_type === "percentage" ? `(${financial.discount_value}%)` : ""}</span>
                          <span>- {formatCurrency(discountAmount)}</span>
                        </div>
                      )}

                      <Separator />

                      {/* Grand Total */}
                      <div className="flex justify-between font-semibold">
                        <span>Total Keseluruhan</span>
                        <span>{formatCurrency(grandTotal)}</span>
                      </div>

                      <Separator />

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
                          <span>{financial.payment_method} {financial.reference_no && financial.reference_no !== "-" ? `(${financial.reference_no})` : ""}</span>
                        </div>
                      )}

                      {/* Payment 2 */}
                      {financial.dual_payment && (
                        <>
                          <div className="flex justify-between mt-1">
                            <span className="text-muted-foreground">Pembayaran 2</span>
                            <span>{financial.price_2 ? formatCurrency(financial.price_2) : formatCurrency(0)}</span>
                          </div>
                          {financial.payment_method_2 && (
                            <div className="flex justify-between text-xs">
                              <span className="text-muted-foreground">Metode</span>
                              <span>{financial.payment_method_2} {financial.reference_no_2 ? `(${financial.reference_no_2})` : ""}</span>
                            </div>
                          )}

                          <Separator />

                          {/* Total Paid (only show for dual payment, otherwise it's same as payment 1) */}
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

                      {/* Payment Status */}
                      <div className={`text-center py-2 mt-2 rounded-md font-bold text-sm ${
                        isLunas 
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400" 
                          : "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
                      }`}>
                        {isLunas ? "✓ LUNAS" : "✕ BELUM LUNAS"}
                      </div>
                      {booking.status !== "BATAL" && hasPermission("edit_bookings") && <Button type="button" className="w-full gap-2" disabled={isLunas} onClick={() => setPaymentOpen(true)}><CreditCard className="h-4 w-4" />Pembayaran</Button>}
                    </>
                  );
                })()}
              </div>
            </div>

            {/* Products */}
            {products.length > 0 && (
              <>
                <Separator />
                <div className="space-y-2">
                  <h4 className="font-semibold text-sm">Produk</h4>
                  <div className="space-y-1">
                    {products.map((product) => (
                      <div key={product.id} className="flex justify-between text-sm">
                        <span>{product.product_name} x{product.quantity}</span>
                        <span>{formatCurrency(product.subtotal)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* Notes */}
            {booking.note && (
              <>
                <Separator />
                <div className="space-y-2">
                  <h4 className="font-semibold text-sm">Catatan</h4>
                  <p className="text-sm text-muted-foreground">{booking.note}</p>
                </div>
              </>
            )}

            <Separator />

            {/* Tracking History */}
            <div className="space-y-2">
              <h4 className="font-semibold text-sm flex items-center gap-2">
                <Clock className="h-4 w-4" />
                Riwayat Tracking
              </h4>
              {getTrackingHistory().length === 0 ? (
                <p className="text-sm text-muted-foreground">Belum ada riwayat aktivitas</p>
              ) : (
                <div className="space-y-3">
                  {getTrackingHistory().map((entry, index) => (
                    <div key={index} className="flex items-start gap-3 text-sm border-l-2 border-muted pl-3 py-1">
                      <div className="mt-0.5">{entry.icon}</div>
                      <div className="flex-1">
                        <div className="font-medium">{entry.action}</div>
                        <div className="text-muted-foreground text-xs">
                          {entry.description}
                        </div>
                        <div className="text-xs text-muted-foreground mt-1">
                          oleh <span className="font-medium">{entry.user_name}</span> • {entry.isPayment ? formatDokuPaidAt(entry.timestamp) : formatDateTime(entry.timestamp)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="text-center py-8 text-muted-foreground">
            Booking tidak ditemukan
          </div>
        )}
      </DialogContent>

      {/* Check-In Deposit Popup */}
      {booking && <BookingPaymentDialog open={paymentOpen} onOpenChange={setPaymentOpen} bookingId={booking.id} onPaid={async () => { await fetchBookingDetail(); onStatusChange?.(); }} onComplete={onClose} />}
      <CancelBookingDialog
        open={cancelDialogOpen}
        bookingName={booking?.customer_name}
        onOpenChange={setCancelDialogOpen}
        onConfirm={async (reason) => executeStatusChange("BATAL", reason)}
      />

      {booking && checkInDepositPopup.open && (
        <CheckInDepositPopup
          open={checkInDepositPopup.open}
          onClose={() => setCheckInDepositPopup({ open: false, onConfirmCallback: null })}
          onConfirm={async () => {
            if (checkInDepositPopup.onConfirmCallback) {
              await checkInDepositPopup.onConfirmCallback();
            }
          }}
          bookingData={{
            id: booking.id,
            room_id: booking.room_id,
            room_name: booking.room_name,
            customer_name: booking.customer_name,
            store_id: booking.store_id || currentStore?.id || "",
          }}
        />
      )}

      {/* Check-Out Deposit Popup */}
      {booking && checkOutDepositPopup.open && (
        <CheckOutDepositPopup
          open={checkOutDepositPopup.open}
          onClose={() => setCheckOutDepositPopup({ open: false, onConfirmCallback: null })}
          onConfirm={async () => {
            if (checkOutDepositPopup.onConfirmCallback) {
              await checkOutDepositPopup.onConfirmCallback();
            }
          }}
          bookingData={{
            id: booking.id,
            room_id: booking.room_id,
            room_name: booking.room_name,
            customer_name: booking.customer_name,
            store_id: booking.store_id || currentStore?.id || "",
          }}
        />
      )}
    </Dialog>
  );
}
