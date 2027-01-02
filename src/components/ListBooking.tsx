import AnkaLoadingIcon from "@/components/AnkaLoadingIcon";
import { useEffect, useState, useMemo, Fragment } from "react";
import { useNavigate } from "@/lib/router-compat";
import { supabase } from "@/integrations/supabase/client";
import { getDateRange } from "./reports/ReportDateFilter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CalendarIcon, Eye, Edit, XCircle, LogIn, LogOut, Trash2, Undo, ChevronDown, ChevronLeft, ChevronRight, List, Printer, ImageIcon, Search, Copy, Infinity, Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { printBookingReceipt } from "@/lib/directPrint";
import { format, addDays, subDays, startOfMonth, endOfMonth, subMonths } from "date-fns";
import TransactionBidPopup from "@/components/transaction/TransactionBidPopup";
import { DateRange } from "react-day-picker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { id as idLocale } from "date-fns/locale";
import { toast } from "sonner";
import { useWhatsAppMessages } from "@/hooks/useWhatsAppMessages";
import { bookingWhatsAppLink } from "@/utils/bookingWhatsApp";
import { WhatsAppIcon } from "@/components/booking/BookingWhatsAppPhone";
import { useStore } from "@/contexts/StoreContext";
import { logActivity } from "@/utils/activityLogger";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import BookingDetailPopup from "./BookingDetailPopup";
import CancelledBookings from "./CancelledBookings";
import AddOrderModal from "./booking-orders/AddOrderModal";
import { fetchCurrentUserPermissionAccess } from "@/utils/permissionCache";
import CancelBookingDialog from "@/components/booking/CancelBookingDialog";

interface ListBookingProps {
  userRole: string | null;
  onEditBooking: (booking: any) => void;
  onAddBooking?: (() => void) | undefined;
  timeRange?: "today" | "yesterday" | "thisMonth" | "lastMonth" | "allTime" | "custom" | undefined;
  customDateRange?: DateRange | undefined;
  searchQuery?: string | undefined;
}

interface BookingWithRoom {
  id: string;
  bid: string | null;
  customer_name: string;
  phone: string;
  date: string;
  start_time: string;
  end_time: string;
  duration: number;
  status: string | null;
  room_id: string;
  room_name: string;
  price: number;
  created_at: string;
  payment_proof_url: string | null;
  payment_proof_url_2: string | null;
  payment_status: string;
}

interface BookingOrderRow {
  id: string;
  bid: string | null;
  booking_id: string | null;
  date: string;
  total_amount: number;
  payment_status: string;
  process_status?: string | undefined;
  payment_method: string | null;
  note: string | null;
  created_at: string;
  items?: { product_name: string; quantity: number; unit_price: number; subtotal: number }[] | undefined;
}

export default function ListBooking({ userRole, onEditBooking, onAddBooking, timeRange: externalTimeRange, customDateRange: externalCustomDateRange, searchQuery: externalSearchQuery }: ListBookingProps) {
  const isMobile = useIsMobile();
  const { currentStore } = useStore();
  const { data: whatsAppMessages } = useWhatsAppMessages(currentStore?.id);
  const openBookingWhatsApp = (booking: BookingWithRoom) => {
    if (!booking.phone) { toast.error("Nomor WhatsApp pelanggan tidak tersedia."); return; }
    if (!whatsAppMessages) { toast.error("Pesan WhatsApp sedang dimuat. Coba kembali."); return; }
    const href = bookingWhatsAppLink(booking, currentStore?.name || "", whatsAppMessages, currentStore?.calendar_type === "pms");
    if (!href) { toast.error("Nomor WhatsApp tidak valid atau booking dibatalkan."); return; }
    window.open(href, "_blank", "noopener,noreferrer");
  };
  const [activeSubTab, setActiveSubTab] = useState("proses");
  const [bookings, setBookings] = useState<BookingWithRoom[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const dateFilter = externalTimeRange || "today";
  const customDateRange = externalCustomDateRange;
  const searchQuery = externalSearchQuery || "";
  const [userPermissions, setUserPermissions] = useState<string[]>([]);
  const [statusColors, setStatusColors] = useState<Record<string, string>>({
    BO: "#87CEEB",
    CI: "#90EE90",
    CO: "#6B7280",
    BATAL: "#9CA3AF",
  });
  const [detailPopupOpen, setDetailPopupOpen] = useState(false);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [previewBooking, setPreviewBooking] = useState<any>(null);
  const [pageSize, setPageSize] = useState<number>(30);
  const [currentPage, setCurrentPage] = useState(1);
  const [ordersByBooking, setOrdersByBooking] = useState<Record<string, BookingOrderRow[]>>({});
  const [posOrders, setPosOrders] = useState<BookingOrderRow[]>([]);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [orderItemsById, setOrderItemsById] = useState<Record<string, BookingOrderRow["items"]>>({});
  const [editingPosOrder, setEditingPosOrder] = useState<any | null>(null);
  const [cancelBooking, setCancelBooking] = useState<{ bookingId: string; currentStatus: string | null; customerName?: string | undefined } | null>(null);

  const navigate = useNavigate();
  const openPosOrder = (orderId: string) => {
    navigate(`/pos-order/${orderId}`);
  };

  const toggleExpand = async (key: string, orderIds: string[]) => {
    const next = new Set(expandedIds);
    if (next.has(key)) {
      next.delete(key);
    } else {
      next.add(key);
      // Lazy-load items for orders not yet fetched
      const missing = orderIds.filter((id) => !orderItemsById[id]);
      if (missing.length > 0) {
        const { data } = await supabase
          .from("booking_order_items")
          .select("booking_order_id, product_name, quantity, unit_price, subtotal")
          .in("booking_order_id", missing);
        const grouped: Record<string, any[]> = {};
        (data || []).forEach((it: any) => {
          if (!grouped[it.booking_order_id]) grouped[it.booking_order_id] = [];
          grouped[it.booking_order_id]!.push(it);
        });
        setOrderItemsById((prev) => ({ ...prev, ...grouped }));
      }
    }
    setExpandedIds(next);
  };

  useEffect(() => {
    if (!currentStore) return;
    fetchStatusColors();
    fetchUserPermissions();
  }, [currentStore]);

  const fetchUserPermissions = async () => {
    try {
      const { names } = await fetchCurrentUserPermissionAccess(userRole);
      setUserPermissions(Array.from(names));
    } catch (error) {
      console.error("Error fetching user permissions:", error);
    }
  };

  const hasPermission = (permissionName: string) => {
    return userPermissions.includes(permissionName) || userRole === "admin" || userRole === "owner" || userRole === "akuntan";
  };

  useEffect(() => {
    if (!currentStore) return;
    fetchBookings();

    // Realtime subscription - silent refresh (debounced 600ms to batch bursts)
    let debounceTimer: ReturnType<typeof setTimeout>;
    const channel = supabase
      .channel(`list-bookings-${currentStore.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'bookings',
          filter: `store_id=eq.${currentStore.id}`,
        },
        () => {
          clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => fetchBookings(true), 600);
        }
      )
      .subscribe();

    // Listen for booking changes - silent refresh (debounced)
    const handleBookingChange = () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => fetchBookings(true), 300);
    };
    window.addEventListener("booking-changed", handleBookingChange);

    return () => {
      clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
      window.removeEventListener("booking-changed", handleBookingChange);
    };
  }, [dateFilter, customDateRange, currentStore]);

  const fetchStatusColors = async () => {
    try {
      if (!currentStore) return;

      const { data, error } = await supabase
        .from("status_colors")
        .select("*")
        .eq("store_id", currentStore.id);

      if (error) throw error;

      if (data && data.length > 0) {
        const colors: Record<string, string> = {};
        data.forEach((sc) => {
          colors[sc.status] = sc.color;
        });
        setStatusColors((prev) => ({ ...prev, ...colors }));
      }
    } catch (error) {
      console.error("Error fetching status colors:", error);
    }
  };

  const fetchBookings = async (silent = false) => {
    try {
      if (!currentStore) return;
      if (!silent) setIsLoading(true);

      let query = supabase
        .from("bookings")
        .select(`
          id,
          bid,
          customer_name,
          phone,
          date,
          start_time,
          end_time,
          duration,
          status,
          room_id,
          price,
          created_at,
          payment_proof_url,
          payment_proof_url_2,
          payment_status,
          rooms (name)
        `)
        .eq("store_id", currentStore.id);

      // Apply date filter based on current filter type
      if (dateFilter === "allTime") {
        // No date filter - fetch all bookings
      } else {
        const { startDate: sd, endDate: ed } = getDateRange(dateFilter, customDateRange);
        const startStr = format(sd, "yyyy-MM-dd");
        const endStr = format(ed, "yyyy-MM-dd");
        if (startStr === endStr) {
          query = query.eq("date", startStr);
        } else {
          query = query.gte("date", startStr).lte("date", endStr);
        }
      }

      const { data, error } = await query.order("date", { ascending: false }).order("start_time");

      if (error) throw error;

      const mappedBookings: BookingWithRoom[] = (data || []).map((b: any) => ({
        id: b.id,
        bid: b.bid,
        customer_name: b.customer_name,
        phone: b.phone,
        date: b.date,
        start_time: b.start_time,
        end_time: b.end_time,
        duration: b.duration,
        status: b.status,
        room_id: b.room_id,
        room_name: b.rooms?.name || "Unknown",
        price: b.price,
        created_at: b.created_at,
        payment_proof_url: b.payment_proof_url,
        payment_proof_url_2: b.payment_proof_url_2,
        payment_status: b.payment_status || "belum_lunas",
      }));

      setBookings(mappedBookings);

      // Fetch booking_orders (POS + additional orders) for the same date range
      let ordersQuery = supabase
        .from("booking_orders")
        .select("id, bid, booking_id, date, total_amount, payment_status, process_status, payment_method, note, created_at")
        .eq("store_id", currentStore.id);
      if (dateFilter !== "allTime") {
        const { startDate: sd, endDate: ed } = getDateRange(dateFilter, customDateRange);
        const startStr = format(sd, "yyyy-MM-dd");
        const endStr = format(ed, "yyyy-MM-dd");
        if (startStr === endStr) ordersQuery = ordersQuery.eq("date", startStr);
        else ordersQuery = ordersQuery.gte("date", startStr).lte("date", endStr);
      }
      const { data: orderData } = await ordersQuery.order("created_at", { ascending: false });
      const grouped: Record<string, BookingOrderRow[]> = {};
      const pos: BookingOrderRow[] = [];
      (orderData || []).forEach((o: any) => {
        const row: BookingOrderRow = {
          id: o.id,
          bid: o.bid,
          booking_id: o.booking_id,
          date: o.date,
          total_amount: Number(o.total_amount || 0),
          payment_status: o.payment_status || "belum_lunas",
          process_status: o.process_status || "proses",
          payment_method: o.payment_method,
          note: o.note,
          created_at: o.created_at,
        };
        if (o.booking_id) {
          if (!grouped[o.booking_id]) grouped[o.booking_id] = [];
          grouped[o.booking_id]!.push(row);
        } else {
          pos.push(row);
        }
      });
      setOrdersByBooking(grouped);
      setPosOrders(pos);
    } catch (error) {
      console.error("Error fetching bookings:", error);
      toast.error("Gagal memuat data booking");
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopyBid = (bid: string | null) => {
    if (!bid) return;
    navigator.clipboard.writeText(bid);
    toast.success("BID berhasil disalin");
  };

  const handleStatusChange = async (bookingId: string, newStatus: string, currentStatus: string | null, cancelReason?: string) => {
    if (newStatus === "BATAL" && !cancelReason) {
      const selectedBooking = bookings.find((booking) => booking.id === bookingId);
      window.setTimeout(
        () => setCancelBooking({ bookingId, currentStatus, customerName: selectedBooking?.customer_name }),
        150,
      );
      return;
    }

    try {
      // Check permission first (for non-BATAL status changes)
      if (newStatus !== "BATAL" && !hasPermission("edit_bookings")) {
        toast.error("Anda tidak memiliki izin untuk mengubah status booking");
        return;
      }

      // Check if user is trying to restore from BATAL - requires admin/owner/akuntan
      if (currentStatus === "BATAL" && userRole !== "admin" && userRole !== "owner" && userRole !== "akuntan") {
        toast.error("Anda tidak memiliki izin untuk memulihkan booking yang dibatalkan");
        return;
      }
      
      // All users can cancel bookings - no permission check for BATAL

      // Get booking details for logging
      const { data: bookingData } = await supabase
        .from("bookings")
        .select(`
          customer_name,
          note,
          rooms (name)
        `)
        .eq("id", bookingId)
        .single();

      // Prepare update data
      const updateData: any = { status: newStatus };
      if (newStatus === "BATAL" && cancelReason) {
        const reasonLine = `Alasan pembatalan: ${cancelReason}`;
        updateData.note = (bookingData as any)?.note ? `${(bookingData as any).note}\n\n${reasonLine}` : reasonLine;
      }

      // Get current user
      const { data: { user } } = await supabase.auth.getUser();

      // Get room_id from booking for room status update
      const { data: bookingForRoom } = await supabase
        .from("bookings")
        .select("room_id")
        .eq("id", bookingId)
        .single();

      if (newStatus === "CI") {
        updateData.checked_in_by = user?.id;
        updateData.checked_in_at = new Date().toISOString();
      } else if (newStatus === "CO") {
        updateData.checked_out_by = user?.id;
        updateData.checked_out_at = new Date().toISOString();

        // Mark room as "Kotor" for TODAY (the actual checkout date)
        if (bookingForRoom?.room_id) {
          const todayStr = format(new Date(), "yyyy-MM-dd");

          const { error: dailyError } = await supabase
            .from("room_daily_status")
            .upsert(
              {
                room_id: bookingForRoom.room_id,
                date: todayStr,
                status: "Kotor",
                updated_by: user?.id,
              },
              { onConflict: "room_id,date" }
            );

          if (dailyError) throw dailyError;
        }
      } else if (newStatus === "BATAL") {
        // BATAL: Set room to ready (Aktif) directly, not Kotor
        if (bookingForRoom?.room_id) {
          const dateStr = format(selectedDate, "yyyy-MM-dd");

          await supabase
            .from("room_daily_status")
            .upsert(
              {
                room_id: bookingForRoom.room_id,
                date: dateStr,
                status: "Aktif",
                updated_by: null,
              },
              { onConflict: "room_id,date" }
            );
        }
      }

      const { error } = await supabase
        .from("bookings")
        .update(updateData)
        .eq("id", bookingId);

      if (error) throw error;

      if (bookingData) {
        const roomName = (bookingData as any).rooms?.name || 'Unknown';
        const actionType = newStatus === 'CI' ? 'check-in' : newStatus === 'CO' ? 'check-out' : 'updated';
        await logActivity({
          actionType,
          entityType: 'Booking',
          entityId: bookingId,
          description: `Mengubah status booking ${bookingData.customer_name} di kamar ${roomName} dari ${currentStatus || 'BO'} menjadi ${newStatus}${cancelReason ? `. Alasan: ${cancelReason}` : ""}`,
          storeId: currentStore?.id,
        });
      }

      toast.success(`Status berhasil diubah ke ${getStatusLabel(newStatus)}`);
      fetchBookings();
      window.dispatchEvent(new CustomEvent("booking-changed"));
    } catch (error: any) {
      toast.error("Gagal mengubah status");
      console.error(error);
    }
  };

  const handleDeleteBooking = async (bookingId: string) => {
    try {
      if (!hasPermission("delete_bookings")) {
        toast.error("Anda tidak memiliki izin untuk menghapus booking");
        return;
      }

      const { data: bookingData } = await supabase
        .from("bookings")
        .select(`customer_name, bid, rooms (name)`)
        .eq("id", bookingId)
        .single();

      // Soft delete - change status to DIHAPUS
      const { error } = await supabase
        .from("bookings")
        .update({ status: "DIHAPUS" })
        .eq("id", bookingId);

      if (error) throw error;

      if (bookingData) {
        const roomName = (bookingData as any).rooms?.name || 'Unknown';
        await logActivity({
          actionType: 'deleted',
          entityType: 'Booking',
          entityId: bookingId,
          description: `Menghapus booking ${bookingData.bid || ''} - ${bookingData.customer_name} di kamar ${roomName}`,
        });
      }

      toast.success("Booking berhasil dihapus");
      fetchBookings();
      window.dispatchEvent(new CustomEvent("booking-changed"));
    } catch (error: any) {
      toast.error("Gagal menghapus booking");
      console.error(error);
    }
  };

  const getStatusLabel = (status: string | null) => {
    switch (status) {
      case "BO": return "Reservasi";
      case "CI": return "Check In";
      case "CO": return "Check Out";
      case "BATAL": return "BATAL";
      case "DIHAPUS": return "DIHAPUS";
      default: return "Reservasi";
    }
  };

  const getStatusColor = (status: string | null) => {
    const color = statusColors[status || "BO"] || "#87CEEB";
    return color;
  };

  const isStatusBatal = (status: string | null) => status === "BATAL";

  const canChangeStatus = (booking: BookingWithRoom) => {
    if (isStatusBatal(booking.status) && userRole !== "admin" && userRole !== "owner" && userRole !== "akuntan") {
      return false;
    }
    return true;
  };

  const canEdit = (booking: BookingWithRoom) => {
    if (isStatusBatal(booking.status) && userRole !== "admin" && userRole !== "owner" && userRole !== "akuntan") {
      return false;
    }
    return true;
  };

  const isPMSMode = (currentStore as any)?.calendar_type === "pms";

  // Filter bookings based on active process tab
  const activeBookings = bookings.filter(b => {
    if (activeSubTab === "proses") return b.status === "BO" || b.status === "CI";
    if (activeSubTab === "selesai") return b.status === "CO";
    if (activeSubTab === "batal") return b.status === "BATAL";
    return b.status !== "BATAL" && b.status !== "DIHAPUS";
  });

  // Search filter for active bookings
  const filteredActiveBookings = activeBookings.filter((booking) => {
    if (!searchQuery) return true;
    const query = searchQuery.toLowerCase();
    const nestedOrders = ordersByBooking[booking.id] || [];
    return (
      booking.customer_name.toLowerCase().includes(query) ||
      booking.phone.includes(query) ||
      booking.bid?.toLowerCase().includes(query) ||
      booking.room_name.toLowerCase().includes(query) ||
      nestedOrders.some((o) => (o.bid || "").toLowerCase().includes(query))
    );
  });

  // Standalone POS orders (booking_id null) for the current sub-tab
  const filteredPosOrders = posOrders.filter((o) => {
    const ps = o.process_status || "proses";
    if (activeSubTab === "proses") { if (ps !== "proses") return false; }
    else if (activeSubTab === "selesai") { if (ps !== "selesai") return false; }
    else if (activeSubTab === "batal") { if (ps !== "batal") return false; }
    else return false;
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (o.bid || "").toLowerCase().includes(q);
  });

  // Pagination
  const totalItems = filteredActiveBookings.length;
  const totalPages = Math.ceil(totalItems / pageSize);
  const paginatedBookings = filteredActiveBookings.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, dateFilter, customDateRange, pageSize]);

  // Auto-expand bookings whose nested POS/order BID matches the search
  useEffect(() => {
    if (!searchQuery) return;
    const q = searchQuery.toLowerCase();
    const toExpand: string[] = [];
    Object.entries(ordersByBooking).forEach(([bookingId, orders]) => {
      if (orders.some((o) => (o.bid || "").toLowerCase().includes(q))) {
        toExpand.push(bookingId);
      }
    });
    if (toExpand.length === 0) return;
    setExpandedIds((prev) => {
      const next = new Set(prev);
      toExpand.forEach((id) => next.add(id));
      return next;
    });
    // Lazy-load items for those orders
    const missing: string[] = [];
    toExpand.forEach((bid) => {
      (ordersByBooking[bid] || []).forEach((o) => {
        if (!orderItemsById[o.id]) missing.push(o.id);
      });
    });
    if (missing.length > 0) {
      supabase
        .from("booking_order_items")
        .select("booking_order_id, product_name, quantity, unit_price, subtotal")
        .in("booking_order_id", missing)
        .then(({ data }) => {
          const grouped: Record<string, any[]> = {};
          (data || []).forEach((it: any) => {
            if (!grouped[it.booking_order_id]) grouped[it.booking_order_id] = [];
            grouped[it.booking_order_id]!.push(it);
          });
          setOrderItemsById((prev) => ({ ...prev, ...grouped }));
        });
    }
  }, [searchQuery, ordersByBooking]);

  return (
    <div className="space-y-4">
      <Tabs value={activeSubTab} onValueChange={setActiveSubTab}>
        <TabsList className="grid w-full max-w-lg grid-cols-3">
          <TabsTrigger value="proses">Proses</TabsTrigger>
          <TabsTrigger value="selesai">Selesai</TabsTrigger>
          <TabsTrigger value="batal">Batal</TabsTrigger>
        </TabsList>

        {/* Shared Date Filter & Search - visible for all tabs except batal */}
        {activeSubTab !== "batal" && (
          <div className="mt-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="flex items-center gap-2">
                  <CalendarIcon className="h-5 w-5" />
                  Penjualan - {activeSubTab === "proses" ? "Proses" : "Selesai"}
                </CardTitle>
                {activeSubTab === "proses" && onAddBooking && (
                  <Button onClick={onAddBooking} size="sm">
                    <Plus className="h-4 w-4 mr-1" />
                    Tambah Booking
                  </Button>
                )}
              </CardHeader>
              <CardContent className="space-y-4">

                {/* Booking Table */}
                {isLoading ? (
                  <div className="flex justify-center py-8">
                    <AnkaLoadingIcon className="h-8 w-8" />
                  </div>
                ) : filteredActiveBookings.length === 0 && filteredPosOrders.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    {searchQuery ? "Tidak ada booking yang cocok dengan pencarian" : "Tidak ada data"}
                  </div>
                ) : (
                  <div className="rounded-md border overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-8"></TableHead>
                          <TableHead className="w-10"></TableHead>
                          <TableHead>BID</TableHead>
                          <TableHead>Sumber</TableHead>
                          <TableHead>Nama Customer</TableHead>
                          <TableHead>Kamar</TableHead>
                          <TableHead>Tanggal</TableHead>
                          <TableHead>{isPMSMode ? "Durasi" : "Jam"}</TableHead>
                          <TableHead>Bukti Bayar</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead className="w-10"></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {paginatedBookings.map((booking) => {
                          const bookingChildOrders = ordersByBooking[booking.id] || [];
                          const isExpanded = expandedIds.has(booking.id);
                          return (
                          <Fragment key={booking.id}>
                          <TableRow
                            key={booking.id}
                            className={cn(
                              isStatusBatal(booking.status) && "opacity-60 bg-muted/30"
                            )}
                          >
                            <TableCell className="p-1">
                              {bookingChildOrders.length > 0 && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-6 w-6 p-0"
                                  onClick={() => toggleExpand(booking.id, bookingChildOrders.map((o) => o.id))}
                                  title={`${bookingChildOrders.length} order tambahan`}
                                >
                                  <ChevronDown className={cn("h-4 w-4 transition-transform", isExpanded && "rotate-180")} />
                                </Button>
                              )}
                            </TableCell>
                            <TableCell>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  setSelectedBookingId(booking.id);
                                  setDetailPopupOpen(true);
                                }}
                              >
                                <Eye className="h-4 w-4" />
                              </Button>
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-1">
                                {booking.bid ? (
                                  <>
                                    <button
                                      onClick={() => {
                                        setPreviewBooking(booking);
                                      }}
                                      className={cn(
                                        "font-mono text-sm hover:underline",
                                        "cursor-pointer text-primary",
                                      )}
                                      title="Lihat preview"
                                    >
                                      {booking.bid}
                                    </button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="h-6 w-6 p-0"
                                      onClick={() => handleCopyBid(booking.bid)}
                                      title="Salin BID"
                                    >
                                      <Copy className="h-3 w-3" />
                                    </Button>
                                  </>
                                ) : (
                                  <span className="text-muted-foreground">-</span>
                                )}
                              </div>
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline" className="text-xs">Kamar{bookingChildOrders.length > 0 ? ` +${bookingChildOrders.length}` : ""}</Badge>
                            </TableCell>
                            <TableCell className="font-medium">
                              {booking.customer_name}
                            </TableCell>
                            <TableCell>{booking.room_name}</TableCell>
                            <TableCell>
                              {format(new Date(booking.date), "d MMM yyyy", { locale: idLocale })}
                            </TableCell>
                            <TableCell>
                              <div>
                                {isPMSMode 
                                  ? `${booking.duration} malam`
                                  : `${booking.start_time.slice(0, 5)} - ${booking.end_time.slice(0, 5)}`
                                }
                                {' '}
                                <span className={`font-bold text-xs ${booking.payment_status === "lunas" ? "text-emerald-700" : "text-red-600"}`}>
                                  ({booking.payment_status === "lunas" ? "LUNAS" : "BELUM LUNAS"})
                                </span>
                              </div>
                            </TableCell>
                            <TableCell>
                              {(booking.payment_proof_url || booking.payment_proof_url_2) ? (
                                <div className="flex items-center gap-1">
                                  {booking.payment_proof_url && (
                                    <a
                                      href={booking.payment_proof_url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center justify-center w-8 h-8 rounded-md hover:bg-accent transition-colors"
                                      title="Lihat Bukti Bayar Pertama"
                                    >
                                      <img
                                        src={booking.payment_proof_url}
                                        alt="Bukti Bayar 1"
                                        className="w-6 h-6 rounded object-cover border"
                                      />
                                    </a>
                                  )}
                                  {booking.payment_proof_url_2 && (
                                    <a
                                      href={booking.payment_proof_url_2}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center justify-center w-8 h-8 rounded-md hover:bg-accent transition-colors"
                                      title="Lihat Bukti Bayar Kedua"
                                    >
                                      <img
                                        src={booking.payment_proof_url_2}
                                        alt="Bukti Bayar 2"
                                        className="w-6 h-6 rounded object-cover border"
                                      />
                                    </a>
                                  )}
                                </div>
                              ) : (
                                <span className="text-muted-foreground text-sm">-</span>
                              )}
                            </TableCell>
                            <TableCell>
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button 
                                    variant="ghost" 
                                    size="sm"
                                    className="gap-1 h-7 px-2"
                                    disabled={!canChangeStatus(booking) && !hasPermission("edit_bookings")}
                                  >
                                    <Badge 
                                      style={{ 
                                        backgroundColor: getStatusColor(booking.status),
                                        color: booking.status === "CO" || booking.status === "BATAL" ? "#fff" : "#1F2937"
                                      }}
                                    >
                                      {getStatusLabel(booking.status)}
                                    </Badge>
                                    <ChevronDown className="h-3 w-3" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="bg-popover">
                                  {hasPermission("edit_bookings") && (
                                    <DropdownMenuItem 
                                      onClick={() => onEditBooking(booking)}
                                      disabled={!canEdit(booking)}
                                    >
                                      <Edit className="mr-2 h-4 w-4" />
                                      Edit
                                    </DropdownMenuItem>
                                  )}
                                  
                                  {hasPermission("edit_bookings") && canChangeStatus(booking) && booking.status !== "BO" && (
                                    <DropdownMenuItem onClick={() => handleStatusChange(booking.id, "BO", booking.status)}>
                                      <Badge 
                                        className="mr-2"
                                        style={{ backgroundColor: statusColors["BO"], color: "#1F2937" }}
                                      >
                                        BO
                                      </Badge>
                                      Reservasi
                                    </DropdownMenuItem>
                                  )}
                                  
                                  {hasPermission("edit_bookings") && canChangeStatus(booking) && booking.status !== "CI" && !isStatusBatal(booking.status) && (
                                    <DropdownMenuItem onClick={() => handleStatusChange(booking.id, "CI", booking.status)}>
                                      <Badge 
                                        className="mr-2"
                                        style={{ backgroundColor: statusColors["CI"], color: "#1F2937" }}
                                      >
                                        CI
                                      </Badge>
                                      Check In
                                    </DropdownMenuItem>
                                  )}
                                  
                                  {hasPermission("edit_bookings") && canChangeStatus(booking) && booking.status !== "CO" && !isStatusBatal(booking.status) && (
                                    <DropdownMenuItem onClick={() => handleStatusChange(booking.id, "CO", booking.status)}>
                                      <Badge 
                                        className="mr-2"
                                        style={{ backgroundColor: statusColors["CO"], color: "#fff" }}
                                      >
                                        CO
                                      </Badge>
                                      Check Out
                                    </DropdownMenuItem>
                                  )}
                                  
                                  {(userRole === "admin" || hasPermission("cancel_bookings") || (hasPermission("cancel_checkout_bookings") && booking.status === "CO")) && 
                                    booking.status !== "BATAL" && (
                                    <DropdownMenuItem 
                                      onClick={() => handleStatusChange(booking.id, "BATAL", booking.status)}
                                      className="text-destructive"
                                    >
                                      <XCircle className="mr-2 h-4 w-4" />
                                      Batalkan
                                    </DropdownMenuItem>
                                  )}
                                  
                                  {(userRole === "admin" || userRole === "owner" || userRole === "akuntan") && booking.status === "BATAL" && (
                                    <DropdownMenuItem onClick={() => handleStatusChange(booking.id, "BO", booking.status)}>
                                      <Undo className="mr-2 h-4 w-4" />
                                      Pulihkan ke Reservasi
                                    </DropdownMenuItem>
                                  )}

                                </DropdownMenuContent>
                              </DropdownMenu>
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-1">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => openBookingWhatsApp(booking)}
                                  title="Hubungi via WhatsApp"
                                  aria-label={`WhatsApp ${booking.customer_name}`}
                                  className="text-[#25D366] hover:text-[#25D366]"
                                >
                                  <WhatsAppIcon className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => void printBookingReceipt({ storeId: currentStore?.id, bookingId: booking.id })}
                                  title="Print Nota"
                                >
                                  <Printer className="h-4 w-4" />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                          {isExpanded && bookingChildOrders.length > 0 && (
                            <TableRow key={`${booking.id}-orders`} className="bg-muted/40">
                              <TableCell colSpan={11} className="py-2">
                                <div className="text-xs font-semibold mb-1 text-muted-foreground">Order tambahan / POS terkait booking</div>
                                <div className="rounded border bg-background">
                                  <table className="w-full text-sm">
                                    <thead className="text-xs text-muted-foreground">
                                      <tr>
                                        <th className="text-left px-2 py-1">BID Order</th>
                                        <th className="text-left px-2 py-1">Tanggal</th>
                                        <th className="text-left px-2 py-1">Metode</th>
                                        <th className="text-right px-2 py-1">Total</th>
                                        <th className="text-left px-2 py-1">Status</th>
                                        <th className="text-left px-2 py-1">Item</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {bookingChildOrders.map((o) => (
                                        <tr key={o.id} className="border-t">
                                          <td className="px-2 py-1 font-mono text-xs">
                                            {o.bid ? (
                                              <button
                                                type="button"
                                                onClick={() => openPosOrder(o.id)}
                                                className="text-primary hover:underline font-medium"
                                                title="Buka detail transaksi POS"
                                              >
                                                {o.bid}
                                              </button>
                                            ) : "-"}
                                          </td>
                                          <td className="px-2 py-1">{format(new Date(o.date), "d MMM yyyy", { locale: idLocale })}</td>
                                          <td className="px-2 py-1">{o.payment_method || "-"}</td>
                                          <td className="px-2 py-1 text-right tabular-nums">Rp {o.total_amount.toLocaleString("id-ID")}</td>
                                          <td className="px-2 py-1">
                                            <span className={cn("text-xs font-semibold", o.payment_status === "lunas" ? "text-emerald-700" : "text-red-600")}>
                                              {o.payment_status === "lunas" ? "LUNAS" : "BELUM LUNAS"}
                                            </span>
                                          </td>
                                          <td className="px-2 py-1 text-xs text-muted-foreground">
                                            {(orderItemsById[o.id] || []).map((it) => `${it.product_name} x${it.quantity}`).join(", ") || "-"}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </TableCell>
                            </TableRow>
                          )}
                          </Fragment>
                          );
                        })}
                        {/* Standalone POS orders */}
                        {filteredPosOrders.map((o) => {
                          const isExpanded = expandedIds.has(`pos-${o.id}`);
                          return (
                            <Fragment key={`pos-${o.id}`}>
                              <TableRow key={`pos-${o.id}`}>
                                <TableCell className="p-1">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-6 w-6 p-0"
                                    onClick={() => toggleExpand(`pos-${o.id}`, [o.id])}
                                  >
                                    <ChevronDown className={cn("h-4 w-4 transition-transform", isExpanded && "rotate-180")} />
                                  </Button>
                                </TableCell>
                                <TableCell></TableCell>
                                <TableCell className="font-mono text-sm">
                                  {o.bid ? (
                                    <button
                                      type="button"
                                      onClick={() => openPosOrder(o.id)}
                                      className="text-primary hover:underline font-medium"
                                      title="Buka detail transaksi POS"
                                    >
                                      {o.bid}
                                    </button>
                                  ) : "-"}
                                </TableCell>
                                <TableCell><Badge variant="secondary" className="text-xs">POS</Badge></TableCell>
                                <TableCell className="text-muted-foreground italic">Walk-in POS</TableCell>
                                <TableCell>-</TableCell>
                                <TableCell>{format(new Date(o.date), "d MMM yyyy", { locale: idLocale })}</TableCell>
                                <TableCell className="tabular-nums">Rp {o.total_amount.toLocaleString("id-ID")}
                                  {' '}
                                  <span className={cn("font-bold text-xs", o.payment_status === "lunas" ? "text-emerald-700" : "text-red-600")}>
                                    ({o.payment_status === "lunas" ? "LUNAS" : "BELUM LUNAS"})
                                  </span>
                                </TableCell>
                                <TableCell>-</TableCell>
                                <TableCell>
                                  {hasPermission("edit_bookings") ? (
                                    <Select
                                      value={o.process_status || "proses"}
                                      onValueChange={async (val) => {
                                        const { error } = await supabase
                                          .from("booking_orders")
                                          .update({ process_status: val })
                                          .eq("id", o.id);
                                        if (error) toast.error("Gagal ubah status");
                                        else {
                                          toast.success("Status diperbarui");
                                          fetchBookings();
                                        }
                                      }}
                                    >
                                      <SelectTrigger className="h-7 w-28 text-xs">
                                        <SelectValue />
                                      </SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="proses">Proses</SelectItem>
                                        <SelectItem value="selesai">Selesai</SelectItem>
                                        <SelectItem value="batal">Batal</SelectItem>
                                      </SelectContent>
                                    </Select>
                                  ) : (
                                    <Badge variant="outline">
                                      {(o.process_status || "proses") === "selesai"
                                        ? "Selesai"
                                        : (o.process_status || "proses") === "batal"
                                        ? "Batal"
                                        : "Proses"}
                                    </Badge>
                                  )}
                                </TableCell>
                                <TableCell></TableCell>
                              </TableRow>
                              {isExpanded && (
                                <TableRow key={`pos-${o.id}-items`} className="bg-muted/40">
                                  <TableCell colSpan={11} className="py-2">
                                    <div className="rounded border bg-background p-2 text-xs">
                                      {(orderItemsById[o.id] || []).length === 0
                                        ? <span className="text-muted-foreground">Tidak ada item</span>
                                        : (orderItemsById[o.id] || []).map((it, idx) => (
                                            <div key={idx} className="flex justify-between border-b last:border-0 py-0.5">
                                              <span>{it.product_name} × {it.quantity}</span>
                                              <span className="tabular-nums">Rp {Number(it.subtotal).toLocaleString("id-ID")}</span>
                                            </div>
                                          ))}
                                    </div>
                                  </TableCell>
                                </TableRow>
                              )}
                            </Fragment>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                )}

                {/* Pagination Controls */}
                {filteredActiveBookings.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <span>Tampilkan</span>
                      <Select value={String(pageSize)} onValueChange={(v) => setPageSize(Number(v))}>
                        <SelectTrigger className="w-[70px] h-8">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="30">30</SelectItem>
                          <SelectItem value="50">50</SelectItem>
                          <SelectItem value="100">100</SelectItem>
                        </SelectContent>
                      </Select>
                      <span>dari {totalItems} data</span>
                    </div>
                    {totalPages > 1 && (
                      <div className="flex items-center gap-1">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                          disabled={currentPage === 1}
                          className="h-8 w-8 p-0"
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </Button>
                        {Array.from({ length: totalPages }, (_, i) => i + 1)
                          .filter(p => p === 1 || p === totalPages || Math.abs(p - currentPage) <= 1)
                          .map((page, idx, arr) => (
                            <span key={page} className="flex items-center">
                              {idx > 0 && arr[idx - 1] !== page - 1 && (
                                <span className="px-1 text-muted-foreground">...</span>
                              )}
                              <Button
                                variant={currentPage === page ? "default" : "outline"}
                                size="sm"
                                onClick={() => setCurrentPage(page)}
                                className="h-8 w-8 p-0"
                              >
                                {page}
                              </Button>
                            </span>
                          ))}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                          disabled={currentPage === totalPages}
                          className="h-8 w-8 p-0"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </Button>
                      </div>
                    )}
                  </div>
                )}

                {detailPopupOpen && selectedBookingId && (
                  <BookingDetailPopup
                    isOpen={detailPopupOpen}
                    onClose={() => {
                      setDetailPopupOpen(false);
                      setSelectedBookingId(null);
                    }}
                    bookingId={selectedBookingId}
                    statusColors={statusColors}
                    onStatusChange={() => fetchBookings()}
                  />
                )}
              </CardContent>
            </Card>
          </div>
        )}

        {/* Batal tab uses its own component */}
        {activeSubTab === "batal" && (
          <div className="mt-4">
            <CancelledBookings userRole={userRole} onEditBooking={onEditBooking} timeRange={dateFilter} customDateRange={customDateRange} searchQuery={searchQuery} />
          </div>
        )}
    </Tabs>
    <CancelBookingDialog
      open={Boolean(cancelBooking)}
      bookingName={cancelBooking?.customerName}
      onOpenChange={(open) => !open && setCancelBooking(null)}
      onConfirm={async (reason) => {
        if (!cancelBooking) return;
        await handleStatusChange(cancelBooking.bookingId, "BATAL", cancelBooking.currentStatus, reason);
      }}
    />
    <TransactionBidPopup
      open={!!previewBooking}
      onClose={() => setPreviewBooking(null)}
      type="booking"
      data={previewBooking}
      onEdit={() => {
        if (previewBooking && hasPermission("edit_bookings") && canEdit(previewBooking)) {
          const b = previewBooking;
          setPreviewBooking(null);
          onEditBooking(b);
        } else {
          setPreviewBooking(null);
        }
      }}
    />
    {editingPosOrder && (
      <AddOrderModal
        open={!!editingPosOrder}
        onOpenChange={(o) => { if (!o) setEditingPosOrder(null); }}
        booking={null}
        order={editingPosOrder}
        posMode
        onSaved={() => { setEditingPosOrder(null); fetchBookings(true); }}
      />
    )}
  </div>
  );
}
