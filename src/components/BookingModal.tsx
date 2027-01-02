import { useTransactionCancellation } from "@/hooks/useTransactionCancellation";
import { validateGroupRooms } from "@/utils/groupRoomEditing";
import AnkaLoadingIcon from "@/components/AnkaLoadingIcon";
import { useState, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { fetchGroupBilling, billingOwner, billingRoomTotal, type BillingRoom } from "@/utils/groupBookingBilling";
import { usePaymentMethods } from "@/hooks/usePaymentMethods";
import { useQuery } from "@tanstack/react-query";
import { bookingPaymentMethods } from "@/utils/dokuChannels";
import BookingDokuInline from "@/components/booking/BookingDokuDialog";
import { bookingPaymentProofMissing, bookingPaymentProofRequired, unpaidBookingQris, canFinishPreparedQris } from "@/utils/bookingDokuPayment";
import { matchesBookingDokuSettlement, type BookingDokuReceipt } from "@/utils/bookingDokuSettlement";
import { userFacingError } from "@/utils/userFacingError";
import { formatDokuPaidAt } from "@/utils/dokuTransactions";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle, CalendarIcon, Shield, Banknote, CreditCard, Trash2, History, X, Settings, Plus, Copy } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { logActivity } from "@/utils/activityLogger";
import CustomerTypeManager, { fetchCustomerTypes } from "@/components/crm/CustomerTypeManager";
import { createAutoHutang, handleHutangOnEdit } from "@/utils/autoHutang";
import { format, addDays, differenceInCalendarDays } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { useStore } from "@/contexts/StoreContext";
import { validateBookingInputs } from "@/utils/bookingValidation";
import { cn } from "@/lib/utils";
import PaymentProofUpload from "@/components/PaymentProofUpload";
import BookingCustomerCRMCard from "@/components/booking/BookingCustomerCRMCard";
import FeatureInactiveNotice from "@/components/FeatureInactiveNotice";
import { useStoreFeatures } from "@/hooks/useStoreFeatures";

interface BookingModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedDate: Date;
  selectedSlot: { roomId: string; time: string } | null;
  editingBooking: any;
  userId: string;
  fullscreen?: boolean | undefined;
}

interface Room {
  id: string;
  name: string;
  status: string;
  dynamic_variant_price?: boolean | undefined;
}

interface Customer {
  id: string;
  name: string;
  phone: string;
  customer_type?: string | null | undefined;
}

interface RoomVariant {
  id: string;
  room_id: string;
  variant_name: string;
  duration: number;
  price: number;
  visibility_type?: string | null | undefined;
  visible_days?: number[] | null | undefined;
  booking_duration_type?: string | null | undefined;
  booking_duration_value?: number | null | undefined;
}

interface Product {
  id: string;
  name: string;
  price: number;
}

interface SelectedProduct {
  product_id: string;
  name: string;
  price: number;
  quantity: number;
  subtotal: number;
  unit_cost?: number | null | undefined;
}

interface AdditionalRoomBooking {
  key: string;
  room_id: string;
  variant_id: string;
  price: string;
}

export default function BookingModal({
  isOpen,
  onClose,
  selectedDate,
  selectedSlot,
  editingBooking,
  userId,
  fullscreen = false,
}: BookingModalProps) {
  const { currentStore } = useStore();
  const { isFeatureEnabled, getFeatureInfo } = useStoreFeatures(currentStore?.id);
  const { activeMethodNames: paymentMethodOptions } = usePaymentMethods();
  const { data: dokuSettings, error: dokuSettingsError } = useQuery({
    queryKey: ["booking-doku-methods", currentStore?.id],
    enabled: isOpen && Boolean(currentStore?.id),
    staleTime: 0,
    queryFn: async () => {
      if (!currentStore?.id) return null;
      const { data, error } = await supabase.from("website_payment_settings")
        .select("doku_enabled,doku_channels").eq("store_id", currentStore.id).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  useEffect(() => {
    if (isOpen && dokuSettingsError) {
      toast.error("Pilihan pembayaran DOKU belum dapat dimuat. Tutup formulir lalu buka kembali.");
    }
  }, [isOpen, dokuSettingsError]);
  const [loading, setLoading] = useState(false);
  const [qrisBookingId, setQrisBookingId] = useState<string | null>(null);
  const [confirmedQrisReceipt, setConfirmedQrisReceipt] = useState<BookingDokuReceipt | null>(null);
  const qrisSaveRef = useRef(false);
  useEffect(() => {
    if (!isOpen) {
      setQrisBookingId(null);
      setConfirmedQrisReceipt(null);
    }
  }, [isOpen]);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [historyLogs, setHistoryLogs] = useState<Array<{ id: string; action_type: string; user_name: string; user_role: string; description: string; created_at: string }>>([]);
  const [dokuPayments, setDokuPayments] = useState<Array<{ id: string; invoice_number: string; amount: number; channel: string | null; paid_at: string }>>([]);
  const [creatorName, setCreatorName] = useState<string>("");
  const [rooms, setRooms] = useState<Room[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [roomVariants, setRoomVariants] = useState<RoomVariant[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedProducts, setSelectedProducts] = useState<SelectedProduct[]>([]);
  const [originalProducts, setOriginalProducts] = useState<SelectedProduct[]>([]);
  const [initialSnapshot, setInitialSnapshot] = useState<any>(null);
  const [editDataLoaded, setEditDataLoaded] = useState(false);
  const [groupRooms, setGroupRooms] = useState<BillingRoom[]>([]);
  const [removedGroupRooms, setRemovedGroupRooms] = useState<Record<string, string>>({});
  const { requestCancellation: requestRoomRemoval, cancellationDialog: roomRemovalDialog } = useTransactionCancellation("kamar booking grup");
  const [groupRoomVariants, setGroupRoomVariants] = useState<Record<string, RoomVariant[]>>({});
  const isGroupEdit = Boolean(editingBooking && groupRooms.length > 1);
  const [selectedProductId, setSelectedProductId] = useState("");
  const [productName, setProductName] = useState("");
  const [productPrice, setProductPrice] = useState("");
  const [productQuantity, setProductQuantity] = useState("1");
  const [showProductSuggestions, setShowProductSuggestions] = useState(false);
  const [showNameSuggestions, setShowNameSuggestions] = useState(false);
  const [nameSuggestionIndex, setNameSuggestionIndex] = useState(-1);
  const [phoneSuggestionIndex, setPhoneSuggestionIndex] = useState(-1);
  const [showPhoneSuggestions, setShowPhoneSuggestions] = useState(false);
  const [isPrice2ManuallyEdited, setIsPrice2ManuallyEdited] = useState(false);
  const isLoadingEditDataRef = useRef(false);
  const isPriceProtectedRef = useRef(false);
  const nameLookupSeq = useRef(0);
  const nameLookupTimer = useRef<number | undefined>(undefined);
  const [lastFetchedStoreId, setLastFetchedStoreId] = useState<string | null>(null);
  const activeStoreIdRef = useRef(currentStore?.id);
  activeStoreIdRef.current = currentStore?.id;
  const [checkInDate, setCheckInDate] = useState<Date | undefined>(undefined);
  const [checkOutDate, setCheckOutDate] = useState<Date | undefined>(undefined);
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [checkOutOpen, setCheckOutOpen] = useState(false);
  const [checkInMonth, setCheckInMonth] = useState<Date>(selectedDate);
  const [checkOutMonth, setCheckOutMonth] = useState<Date>(selectedDate);
  const [paymentProofUrl, setPaymentProofUrl] = useState<string | null>(null);
  const [paymentProofUrl2, setPaymentProofUrl2] = useState<string | null>(null);
  const [primaryRoomPrice, setPrimaryRoomPrice] = useState("");
  const [focusedPriceInput, setFocusedPriceInput] = useState<"ota" | "payment" | null>(null);
  const [priceInputDraft, setPriceInputDraft] = useState("");
  const priceCaretRef = useRef<{ input: HTMLInputElement; position: number } | null>(null);
  useLayoutEffect(() => {
    const caret = priceCaretRef.current;
    if (!caret) return;
    if (document.activeElement === caret.input) {
      caret.input.setSelectionRange(caret.position, caret.position);
    }
    priceCaretRef.current = null;
  }, [priceInputDraft]);
  const [additionalRooms, setAdditionalRooms] = useState<AdditionalRoomBooking[]>([]);
  const [additionalRoomVariants, setAdditionalRoomVariants] = useState<Record<string, RoomVariant[]>>({});
  const [bookingGroupId, setBookingGroupId] = useState<string | null>(null);
  const [bookingBid, setBookingBid] = useState("");
  const [bookingBidLoading, setBookingBidLoading] = useState(false);
  const savedBookingGroupRef = useRef<string | null>(null);
  
  // Deposit state
  const [enableDeposit, setEnableDeposit] = useState(false);
  const [depositType, setDepositType] = useState<"uang" | "identitas">("uang");
  const [depositAmount, setDepositAmount] = useState("");
  const [depositIdentityType, setDepositIdentityType] = useState("KTP");
  
  const [otaSources, setOtaSources] = useState<{ id: string; name: string }[]>([]);
  const [customerTypes, setCustomerTypes] = useState<{ id: string; name: string }[]>([]);
  const [typeManagerOpen, setTypeManagerOpen] = useState(false);
  const [formData, setFormData] = useState({
    customer_name: "",
    phone: "",
    customer_type: "Reguler",
    reference_no: "",
    room_id: "",
    variant_id: "",
    start_time: "",
    end_time: "",
    payment_method: "",
    price: "",
    note: "",
    dual_payment: false,
    payment_method_2: "",
    price_2: "",
    reference_no_2: "",
    status: "BO",
    discount_type: "percentage" as "percentage" | "amount",
    discount_value: "",
    has_discount: false,
    discount_applies_to: "variant" as "variant" | "product",
    booking_type: "walk_in" as "walk_in" | "ota",
    ota_booking_id: "",
    ota_source: "",
    variant_price_override: "",
  });

  // Check if PMS mode based on store calendar_type
  const isPMSMode = (currentStore as any)?.calendar_type === "pms";

  // Schedule slot settings (FunFury only) — jam mulai/selesai mengikuti tabel jadwal
  const isFunFury = /funfury/i.test(currentStore?.name || "");
  const displayedBid = editingBooking?.bid || bookingBid;
  const isMultiRoom = !editingBooking && !isFunFury && additionalRooms.length > 0;
  const [scheduleCfg, setScheduleCfg] = useState<{ start: string; end: string; slot: number } | null>(null);

  useEffect(() => {
    if (!isOpen || editingBooking || !currentStore?.id || !userId) {
      setBookingGroupId(null);
      setBookingBid("");
      setBookingBidLoading(false);
      return;
    }

    let cancelled = false;
    let preparedGroupId: string | null = null;
    savedBookingGroupRef.current = null;
    setBookingBidLoading(true);

    (async () => {
      const { data, error } = await supabase
        .from("booking_groups")
        .insert({
          store_id: currentStore.id,
          booking_date: format(selectedDate, "yyyy-MM-dd"),
          is_ota: formData.booking_type === "ota",
          created_by: userId,
        })
        .select("id, bid")
        .single();

      if (error) {
        if (!cancelled) {
          console.error("Error preparing booking BID:", error);
          toast.error("Gagal menyiapkan BID booking");
          setBookingBidLoading(false);
        }
        return;
      }

      preparedGroupId = data.id;
      if (cancelled) {
        await supabase.from("booking_groups").delete().eq("id", data.id);
        return;
      }

      setBookingGroupId(data.id);
      setBookingBid(data.bid || "");
      setBookingBidLoading(false);
    })();

    return () => {
      cancelled = true;
      if (preparedGroupId && savedBookingGroupRef.current !== preparedGroupId) {
        void supabase.from("booking_groups").delete().eq("id", preparedGroupId);
      }
    };
  }, [isOpen, editingBooking, currentStore?.id, selectedDate, formData.booking_type, userId]);

  useEffect(() => {
    if (!isOpen || !currentStore?.id || !isFunFury) {
      setScheduleCfg(null);
      return;
    }
    (async () => {
      const { data } = await (supabase as any)
        .from("stores")
        .select("schedule_start_time, schedule_end_time, schedule_slot_minutes")
        .eq("id", currentStore.id)
        .maybeSingle();
      setScheduleCfg({
        start: (data?.schedule_start_time || "09:00").slice(0, 5),
        end: (data?.schedule_end_time || "05:00").slice(0, 5),
        slot: Number(data?.schedule_slot_minutes) || 60,
      });
    })();
  }, [isOpen, currentStore?.id, isFunFury]);

  const scheduleTimes = (() => {
    if (!scheduleCfg) return null;
    const toMin = (t: string) => {
      const [h, m] = t.split(":").map(Number);
      return h! * 60 + (m || 0);
    };
    const fromMin = (m: number) => {
      const v = ((m % 1440) + 1440) % 1440;
      return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`;
    };
    const startMin = toMin(scheduleCfg.start);
    let endMin = toMin(scheduleCfg.end);
    if (endMin <= startMin) endMin += 1440;
    const step = scheduleCfg.slot > 0 ? scheduleCfg.slot : 60;
    const list: string[] = [];
    for (let m = startMin; m <= endMin; m += step) list.push(fromMin(m));
    return list;
  })();

  const isDirty = useMemo(() => {
    if (!editingBooking) return true;
    if (!editDataLoaded || !initialSnapshot) return false;
    // While a price input is focused its value lives in the draft, not in
    // formData yet; compare against the draft so typing marks the form dirty
    // immediately, without waiting for blur.
    const effectiveFormData = focusedPriceInput !== null
      ? { ...formData, price: priceInputDraft }
      : formData;
    const current = {
      formData: effectiveFormData,
      selectedProducts,
      paymentProofUrl,
      paymentProofUrl2,
      checkInDate: checkInDate ? checkInDate.toISOString() : null,
      checkOutDate: checkOutDate ? checkOutDate.toISOString() : null,
      groupRooms,
    };
    if (Object.keys(removedGroupRooms).length) return true;
    const dirty = JSON.stringify(initialSnapshot) !== JSON.stringify(current);
    return dirty;
  }, [editingBooking, editDataLoaded, initialSnapshot, formData, selectedProducts, paymentProofUrl, paymentProofUrl2, checkInDate, checkOutDate, groupRooms, removedGroupRooms, focusedPriceInput, priceInputDraft]);

  // Radix Select resets its value (and fires onValueChange with "") when the
  // saved method is missing from the item list, which silently dirtied the
  // edit form. Keep the saved method selectable and ignore empty selections.
  const paymentMethodSelectOptions = [...new Set([
    ...bookingPaymentMethods(paymentMethodOptions, !dokuSettingsError && dokuSettings?.doku_enabled === true,
      Array.isArray(dokuSettings?.doku_channels) ? dokuSettings.doku_channels.filter((value): value is string => typeof value === "string") : []),
    ...(editingBooking && formData.payment_method ? [formData.payment_method] : []),
    ...(editingBooking && formData.payment_method_2 ? [formData.payment_method_2] : []),
  ])];


  // Fetch data when modal opens or store changes - always refetch rooms to ensure latest data
  useEffect(() => {
    if (!currentStore || !isOpen) return;
    
    // Always refetch rooms when modal opens to ensure the selected room is available
    fetchRooms();
    
    // Refetch other data if store changed or no data yet
    const storeChanged = lastFetchedStoreId !== currentStore.id;
    if (storeChanged || customers.length === 0) {
      fetchCustomers();
    }
    if (storeChanged || products.length === 0) {
      fetchProducts();
    }
    if (storeChanged || otaSources.length === 0) {
      fetchOtaSources();
    }
    if (storeChanged || customerTypes.length === 0) {
      fetchCustomerTypes(currentStore.id).then((rows) =>
        setCustomerTypes(rows.map((r) => ({ id: r.id, name: r.name }))),
      ).catch(() => {});
    }
    
    if (storeChanged) {
      setLastFetchedStoreId(currentStore.id);
    }
  }, [currentStore, isOpen]);

  // When rooms are loaded and we have a selectedSlot, ensure room_id is set
  useEffect(() => {
    if (isOpen && rooms.length > 0 && selectedSlot?.roomId && !editingBooking) {
      // Check if the selected room exists in the rooms list
      const roomExists = rooms.some(room => room.id === selectedSlot.roomId);
      if (roomExists && formData.room_id !== selectedSlot.roomId) {
        setFormData(prev => ({
          ...prev,
          room_id: selectedSlot.roomId,
        }));
      }
    }
  }, [isOpen, rooms, selectedSlot, editingBooking]);

  useEffect(() => {
    if (formData.room_id) {
      fetchRoomVariants(formData.room_id);
    } else {
      setRoomVariants([]);
    }
  }, [formData.room_id]);

  // Calculate room subtotal based on variant price and duration (for display only)
  const calculateRoomSubtotal = () => {
    // For OTA, return the manual price entered
    if (formData.booking_type === "ota") {
      return parseFloat(formData.price.replace(/\./g, '')) || 0;
    }

    const overrideRaw = parseFloat((formData.variant_price_override || "").replace(/\./g, ''));
    const overridePrice = !isNaN(overrideRaw) && overrideRaw >= 0 ? overrideRaw : null;

    if (isPMSMode) {
      // For PMS mode, calculate based on nights
      if (formData.variant_id && checkInDate && checkOutDate) {
        const selectedVariant = roomVariants.find(v => v.id === formData.variant_id);
        if (selectedVariant) {
          const unitPrice = overridePrice ?? selectedVariant.price;
          // If variant has monthly duration type, price is already for the full period - don't multiply by nights
          if (selectedVariant.booking_duration_type === "months") {
            return unitPrice;
          }
          
          const nights = differenceInCalendarDays(checkOutDate, checkInDate);
          if (nights > 0) {
            return unitPrice * nights;
          }
        }
      }
      return 0;
    } else {
      // For time-based mode
      if (formData.variant_id && formData.start_time && formData.end_time) {
        const selectedVariant = roomVariants.find(v => v.id === formData.variant_id);
        if (selectedVariant) {
          const unitPrice = overridePrice ?? selectedVariant.price;
          const currentDuration = calculateDuration(formData.start_time, formData.end_time);
          if (currentDuration > 0) {
            return unitPrice * currentDuration;
          }
        }
      }
      return 0;
    }
  };

  // Auto-fill Total Bayar with Grand Total for single-room bookings only.
  // Multi-room bookings accept the amount actually paid by the guest.
  useEffect(() => {
    // Skip auto-fill if dual payment is active - user should manually split the payment
    // Skip auto-fill if OTA - user inputs price manually
    // Skip auto-fill during edit data loading or when price is protected (edit mode until user changes variant/duration)
    if (editingBooking?.booking_group_id || formData.dual_payment || formData.booking_type === "ota" || isMultiRoom) return;
    if (isLoadingEditDataRef.current || isPriceProtectedRef.current) return;
    
    const grandTotal = calculateGrandTotal();
    if (grandTotal > 0) {
      setFormData(prev => ({
        ...prev,
        price: formatPrice(grandTotal.toString()),
      }));
    }
  }, [formData.variant_id, formData.start_time, formData.end_time, selectedProducts, formData.has_discount, formData.discount_value, formData.discount_type, formData.discount_applies_to, roomVariants, formData.dual_payment, checkInDate, checkOutDate, isPMSMode, formData.booking_type, formData.variant_price_override, rooms, formData.room_id, primaryRoomPrice, additionalRooms, isMultiRoom]);

  // Auto-fill Total Bayar Kedua when dual_payment is enabled
  useEffect(() => {
    if (isLoadingEditDataRef.current || isPriceProtectedRef.current) return;
    if (formData.dual_payment && !isPrice2ManuallyEdited) {
      const grandTotal = calculateGrandTotal();
      const price1 = parseFloat(formData.price.replace(/\./g, '')) || 0;
      const calculatedPrice2 = grandTotal - price1;
      
      if (calculatedPrice2 >= 0) {
        setFormData(prev => ({
          ...prev,
          price_2: formatPrice(calculatedPrice2.toString()),
        }));
      }
    } else if (!formData.dual_payment) {
      setFormData(prev => ({
        ...prev,
        price_2: "",
      }));
      setIsPrice2ManuallyEdited(false);
    }
  }, [formData.dual_payment, formData.price, formData.variant_id, formData.start_time, formData.end_time, selectedProducts, formData.has_discount, formData.discount_value, formData.discount_type, formData.discount_applies_to, roomVariants, isPrice2ManuallyEdited, checkInDate, checkOutDate, isPMSMode]);

  // Fetch activity history + creator name for editing booking
  useEffect(() => {
    if (!isOpen || !editingBooking?.id) {
      setHistoryLogs([]);
      setDokuPayments([]);
      setCreatorName("");
      return;
    }
    let cancelled = false;
    (async () => {
      let bookingIds = [editingBooking.id];
      if (editingBooking.booking_group_id) {
        let groupQuery = supabase.from("bookings").select("id").eq("booking_group_id", editingBooking.booking_group_id);
        if (editingBooking.store_id) groupQuery = groupQuery.eq("store_id", editingBooking.store_id);
        const { data: groupBookings } = await groupQuery;
        if (groupBookings?.length) bookingIds = groupBookings.map(booking => booking.id);
      }
      const [logsResult, paymentsResult, profileResult] = await Promise.all([
        supabase.from('activity_logs')
          .select('id, action_type, user_name, user_role, description, created_at')
          .in('entity_type', ['booking', 'Booking'])
          .eq('entity_id', editingBooking.id)
          .order('created_at', { ascending: false })
          .limit(50),
        supabase.from('doku_booking_attempts')
          .select('id, invoice_number, amount, channel, paid_at')
          .in('booking_id', bookingIds)
          .eq('status', 'success')
          .not('paid_at', 'is', null)
          .order('paid_at', { ascending: false }),
        editingBooking.created_by
          ? supabase.from('profiles').select('name').eq('id', editingBooking.created_by).maybeSingle()
          : Promise.resolve({ data: null }),
      ]);
      if (cancelled) return;
      setHistoryLogs(logsResult.data || []);
      setDokuPayments((paymentsResult.data || []).filter(payment => payment.paid_at) as Array<{ id: string; invoice_number: string; amount: number; channel: string | null; paid_at: string }>);
      setCreatorName(profileResult.data?.name || '');
    })();
    return () => { cancelled = true; };
  }, [isOpen, editingBooking?.id, editingBooking?.booking_group_id, editingBooking?.store_id, editingBooking?.created_by]);

  // Initialize form when modal opens or data changes
  useEffect(() => {
    if (!isOpen || !currentStore) return; // Wait for the outlet before loading grouped billing.
    setGroupRooms([]);
    
    if (editingBooking) {
      setEditDataLoaded(false);
      // Format time from "HH:MM:SS" or "HH:MM" to "HH:MM"
      const formatTime = (time: string) => {
        if (!time) return "";
        const parts = time.split(":");
        return `${parts[0]!.padStart(2, "0")}:${parts[1]!.padStart(2, "0")}`;
      };

      // The transaction list used to send a partial row without variant/payment
      // fields, which made Walk-in bookings look like OTA bookings. Editing now
      // receives the complete row; explicit OTA data remains the primary marker.
      const isOTA = Boolean(
        editingBooking.booking_type === "ota" ||
        editingBooking.ota_booking_id ||
        editingBooking.ota_source
      );

      isLoadingEditDataRef.current = true;
      isPriceProtectedRef.current = true;
      const matchedCust = customers.find((c) => c.phone === editingBooking.phone);
      const loadedFormData = {
        customer_name: editingBooking.customer_name,
        phone: editingBooking.phone,
        customer_type: matchedCust?.customer_type || "Reguler",
        reference_no: editingBooking.reference_no,
        room_id: editingBooking.room_id,
        variant_id: editingBooking.variant_id || "",
        start_time: formatTime(editingBooking.start_time),
        end_time: formatTime(editingBooking.end_time),
        payment_method: editingBooking.payment_method || "",
        price: formatPrice(editingBooking.price.toString()),
        note: editingBooking.note || "",
        dual_payment: editingBooking.dual_payment || false,
        payment_method_2: editingBooking.payment_method_2 || "",
        status: editingBooking.status || "BO",
        price_2: editingBooking.price_2 ? formatPrice(editingBooking.price_2.toString()) : "",
        reference_no_2: editingBooking.reference_no_2 || "",
        discount_type: editingBooking.discount_type || "percentage",
        discount_value: editingBooking.discount_value ? editingBooking.discount_value.toString() : "",
        has_discount: !!editingBooking.discount_value && editingBooking.discount_value > 0,
        discount_applies_to: editingBooking.discount_applies_to || "variant",
        booking_type: isOTA ? "ota" : "walk_in",
        ota_booking_id: editingBooking.ota_booking_id || "",
        ota_source: editingBooking.ota_source || "",
        variant_price_override: editingBooking.variant_price_override != null
          ? formatPrice(String(editingBooking.variant_price_override))
          : "",
      };
      setFormData(loadedFormData as typeof formData);
      // Set payment proof URL from existing booking
      let loadedProof1 = editingBooking.payment_proof_url || null;
      let loadedProof2 = (editingBooking as any).payment_proof_url_2 || null;
      setPaymentProofUrl(loadedProof1);
      setPaymentProofUrl2(loadedProof2);
      setRemovedGroupRooms({});
      setPrimaryRoomPrice("");
      setAdditionalRooms([]);
      setAdditionalRoomVariants({});
      // If booking has price_2, treat it as manually edited
      setIsPrice2ManuallyEdited(!!editingBooking.price_2);

      // For PMS mode, set check-in/out dates from booking date and duration
      let loadedCheckInDate: Date | null = null;
      let loadedCheckOutDate: Date | null = null;
      if (isPMSMode && editingBooking.date) {
        const bookingDate = new Date(editingBooking.date);
        loadedCheckInDate = bookingDate;
        setCheckInDate(bookingDate);
        setCheckInMonth(bookingDate);
        if (editingBooking.duration) {
          loadedCheckOutDate = addDays(bookingDate, Math.ceil(editingBooking.duration));
          setCheckOutDate(loadedCheckOutDate);
          setCheckOutMonth(loadedCheckOutDate);
        } else {
          loadedCheckOutDate = addDays(bookingDate, 1);
          setCheckOutDate(loadedCheckOutDate);
          setCheckOutMonth(loadedCheckOutDate);
        }
      }

      // Fetch booking products then lock the initial snapshot
      let loadedGroupRooms: typeof groupRooms = [];
      (async () => {
        let products = await fetchBookingProducts(editingBooking.id);
        if (editingBooking.booking_group_id) {
          const shared = await fetchGroupBilling(editingBooking);
          if (shared.rooms.length > 1 && shared.totals.owner) {
            const owner = shared.totals.owner;
            loadedGroupRooms = shared.rooms;
            setGroupRooms(shared.rooms);
            const { fetchRoomVariantsByRoom } = await import("@/utils/roomVariantCache");
            const variantEntries = await Promise.all(shared.rooms.map(async room => [room.id, room.room_id ? await fetchRoomVariantsByRoom(currentStore.id, room.room_id, true) : []] as const));
            setGroupRoomVariants(Object.fromEntries(variantEntries));
            Object.assign(loadedFormData, {
              price: formatPrice(String(shared.totals.paid1)),
              price_2: shared.totals.paid2 ? formatPrice(String(shared.totals.paid2)) : "",
              dual_payment: Boolean(owner.dual_payment), payment_method: owner.payment_method || "",
              payment_method_2: owner.payment_method_2 || "", reference_no: owner.reference_no || "-",
              reference_no_2: owner.reference_no_2 || "", discount_type: owner.discount_type || "percentage",
              discount_value: owner.discount_value ? String(owner.discount_value) : "",
              has_discount: Boolean(owner.discount_value), discount_applies_to: owner.discount_applies_to || "variant",
            });
            loadedProof1 = owner.payment_proof_url || null;
            loadedProof2 = owner.payment_proof_url_2 || null;
            setPaymentProofUrl(loadedProof1); setPaymentProofUrl2(loadedProof2);
            setFormData({ ...loadedFormData } as typeof formData);
            products = shared.products.map(p => ({ product_id: p.product_id || p.id, name: p.product_name, price: p.product_price, quantity: p.quantity, subtotal: p.subtotal, unit_cost: p.unit_cost == null ? null : Number(p.unit_cost) }));
            setSelectedProducts(products); setOriginalProducts(products);
          }
        }
        setInitialSnapshot({
          formData: loadedFormData,
          selectedProducts: products,
          paymentProofUrl: loadedProof1,
          paymentProofUrl2: loadedProof2,
          checkInDate: loadedCheckInDate ? loadedCheckInDate.toISOString() : null,
          checkOutDate: loadedCheckOutDate ? loadedCheckOutDate.toISOString() : null,
          groupRooms: loadedGroupRooms,
        });
        setEditDataLoaded(true);
      })().catch(error => {
        console.error("Unable to load booking billing", error);
        toast.error("Gagal memuat billing booking. Tutup lalu buka kembali formulir.");
      });

      // Clear the initial loading flag after a delay
      // but keep price protected until user explicitly changes variant/duration
      setTimeout(() => {
        isLoadingEditDataRef.current = false;
      }, 500);
    } else if (selectedSlot && selectedSlot.roomId) {
      // New booking from slot click - auto-fill room_id
      setFormData({
        customer_name: "",
        phone: "",
        customer_type: "Reguler",
        reference_no: "",
        room_id: selectedSlot.roomId,
        variant_id: "",
        start_time: isPMSMode ? "" : selectedSlot.time,
        end_time: "",
        payment_method: "",
        price: "",
        note: "",
        dual_payment: false,
        payment_method_2: "",
        price_2: "",
        reference_no_2: "",
        status: "BO",
        discount_type: "percentage",
        discount_value: "",
        has_discount: false,
        discount_applies_to: "variant",
        booking_type: "walk_in",
        ota_booking_id: "",
        ota_source: "",
        variant_price_override: "",
      });
      setSelectedProducts([]);
      setOriginalProducts([]);
      setIsPrice2ManuallyEdited(false);
      setPaymentProofUrl(null);
      setPaymentProofUrl2(null);
      setPrimaryRoomPrice("");
      setAdditionalRooms([]);
      setAdditionalRoomVariants({});

      // For PMS mode, initialize check-in date from selected date
      if (isPMSMode) {
        // If selectedSlot.time is a date string (from PMSCalendar)
        const slotDate = new Date(selectedSlot.time);
        if (!isNaN(slotDate.getTime())) {
          setCheckInDate(slotDate);
          setCheckOutDate(addDays(slotDate, 1));
          setCheckInMonth(slotDate);
          setCheckOutMonth(addDays(slotDate, 1));
        } else {
          setCheckInDate(selectedDate);
          setCheckOutDate(addDays(selectedDate, 1));
          setCheckInMonth(selectedDate);
          setCheckOutMonth(addDays(selectedDate, 1));
        }
      }
    } else {
      // Reset form if no slot selected
      setFormData({
        customer_name: "",
        phone: "",
        customer_type: "Reguler",
        reference_no: "",
        room_id: "",
        variant_id: "",
        start_time: "",
        end_time: "",
        payment_method: "",
        price: "",
        note: "",
        dual_payment: false,
        payment_method_2: "",
        price_2: "",
        reference_no_2: "",
        status: "BO",
        discount_type: "percentage",
        discount_value: "",
        has_discount: false,
        discount_applies_to: "variant",
        booking_type: "walk_in",
        ota_booking_id: "",
        ota_source: "",
        variant_price_override: "",
      });
      setSelectedProducts([]);
      setOriginalProducts([]);
      setIsPrice2ManuallyEdited(false);
      setPaymentProofUrl(null);
      setPaymentProofUrl2(null);
      setPrimaryRoomPrice("");
      setAdditionalRooms([]);
      setAdditionalRoomVariants({});
      isPriceProtectedRef.current = false;
      
      // Reset check-in/out dates for PMS mode
      if (isPMSMode) {
        setCheckInDate(selectedDate);
        setCheckOutDate(addDays(selectedDate, 1));
      }
    }
  }, [isOpen, editingBooking, selectedSlot, isPMSMode, selectedDate, currentStore?.id]);

  const fetchRooms = async () => {
    try {
      if (!currentStore) return;

      // When editing, include inactive/occupied rooms so the saved room stays
      // selectable; Radix Select would otherwise reset it and dirty the form.
      let query = supabase
        .from("rooms")
        .select("id, name, status, dynamic_variant_price")
        .eq("store_id", currentStore.id)
        .order("name");
      if (!editingBooking) query = query.eq("status", "Aktif");

      const { data, error } = await query;
      if (error) throw error;
      setRooms(data || []);
    } catch (error) {
      console.error("Error fetching rooms:", error);
    }
  };

  const fetchCustomers = async () => {
    try {
      if (!currentStore) return;
      const requestedStoreId = currentStore.id;
      setCustomers([]);
      const { fetchCustomersCached } = await import("@/utils/customerCache");
      const data = await fetchCustomersCached(requestedStoreId);
      if (activeStoreIdRef.current !== requestedStoreId) return;
      setCustomers(data as any);
    } catch (error) {
      console.error("Error fetching customers:", error);
    }
  };

  const fetchProducts = async () => {
    try {
      if (!currentStore) return;
      
      const { data, error } = await supabase
        .from("products")
        .select("id, name, price")
        .eq("store_id", currentStore.id)
        .order("name");

      if (error) throw error;
      setProducts(data || []);
    } catch (error) {
      console.error("Error fetching products:", error);
    }
  };

  const fetchOtaSources = async () => {
    try {
      if (!currentStore) return;
      
      const { data, error } = await supabase
        .from("ota_sources")
        .select("id, name")
        .eq("store_id", currentStore.id)
        .eq("is_active", true)
        .order("name");

      if (error) throw error;
      setOtaSources(data || []);
    } catch (error) {
      console.error("Error fetching OTA sources:", error);
    }
  };

  const fetchBookingProducts = async (bookingId: string): Promise<SelectedProduct[]> => {
    try {
      const { data, error } = await supabase
        .from("booking_products")
        .select("*")
        .eq("booking_id", bookingId);

      if (error) throw error;

      const bookingProducts = (data || []).map(item => ({
        product_id: item.product_id,
        name: item.product_name,
        price: item.product_price,
        quantity: item.quantity,
        subtotal: item.subtotal,
        unit_cost: item.unit_cost == null ? null : Number(item.unit_cost),
      }));

      setSelectedProducts(bookingProducts);
      setOriginalProducts(bookingProducts);
      return bookingProducts;
    } catch (error) {
      console.error("Error fetching booking products:", error);
      return [];
    }
  };

  const fetchRoomVariants = async (roomId: string) => {
    try {
      if (!currentStore) return;
      const { fetchRoomVariantsByRoom } = await import("@/utils/roomVariantCache");
      const data = await fetchRoomVariantsByRoom(currentStore.id, roomId, true);
      setRoomVariants(data || []);
    } catch (error) {
      console.error("Error fetching room variants:", error);
    }
  };

  const fetchAdditionalRoomVariants = async (key: string, roomId: string) => {
    if (!currentStore || !roomId) return;
    try {
      const { fetchRoomVariantsByRoom } = await import("@/utils/roomVariantCache");
      const data = await fetchRoomVariantsByRoom(currentStore.id, roomId, true);
      setAdditionalRoomVariants((previous) => ({ ...previous, [key]: data || [] }));
    } catch (error) {
      console.error("Error fetching additional room variants:", error);
    }
  };

  // Filter variants based on selected date's day of week
  const getFilteredVariants = useMemo(() => {
    const bookingDate = isPMSMode ? checkInDate : selectedDate;
    if (!bookingDate) return roomVariants;

    const dayOfWeek = bookingDate.getDay(); // 0 = Sunday, 6 = Saturday

    return roomVariants.filter(variant => {
      const visibilityType = variant.visibility_type || "all";
      const visibleDays = variant.visible_days;

      if (visibilityType === "all" || !visibilityType) {
        return true;
      }

      if (visibilityType === "weekdays") {
        // Show only on weekdays (Mon-Fri: 1-5)
        return dayOfWeek >= 1 && dayOfWeek <= 5;
      }

      if (visibilityType === "weekends") {
        // Show only on weekends (Sat-Sun: 0, 6)
        return dayOfWeek === 0 || dayOfWeek === 6;
      }

      if (visibilityType === "specific_days" && visibleDays) {
        // Show only on specific days
        return visibleDays.includes(dayOfWeek);
      }

      return true;
    });
  }, [roomVariants, selectedDate, checkInDate, isPMSMode]);

  // Keep the saved variant visible in edit mode even when it is hidden by
  // day-visibility filters; Radix Select resets a value missing from its list.
  const variantSelectOptions = useMemo(() => {
    if (!formData.variant_id) return getFilteredVariants;
    if (getFilteredVariants.some((v) => v.id === formData.variant_id)) return getFilteredVariants;
    const saved = roomVariants.find((v) => v.id === formData.variant_id);
    return saved ? [saved, ...getFilteredVariants] : getFilteredVariants;
  }, [getFilteredVariants, roomVariants, formData.variant_id]);

  // Calculate booking end date based on variant duration settings
  const calculateBookingEndDate = (variant: RoomVariant, startDate: Date): Date => {
    const durationType = variant.booking_duration_type || "hours";
    const durationValue = variant.booking_duration_value || variant.duration || 1;

    const endDate = new Date(startDate);

    switch (durationType) {
      case "months":
        // Same date next month (not 30 days)
        endDate.setMonth(endDate.getMonth() + durationValue);
        break;
      case "weeks":
        endDate.setDate(endDate.getDate() + (durationValue * 7));
        break;
      case "days":
        endDate.setDate(endDate.getDate() + durationValue);
        break;
      case "hours":
      default:
        // For hours, we don't modify the date, just time calculation happens elsewhere
        endDate.setHours(endDate.getHours() + durationValue);
        break;
    }

    return endDate;
  };

  const handleVariantChange = (variantId: string) => {
    if (!variantId) return;
    // User explicitly changed variant - allow price auto-fill
    isPriceProtectedRef.current = false;
    const selectedVariant = roomVariants.find(v => v.id === variantId);
    const overrideInit = selectedVariant ? formatPrice(String(selectedVariant.price)) : "";
    if (selectedVariant) {
      if (isMultiRoom) {
        setPrimaryRoomPrice(formatPrice(String(selectedVariant.price)));
      }
      // For PMS mode with duration types (months, weeks, days), auto-set checkout date
      if (isPMSMode && checkInDate) {
        const durationType = selectedVariant.booking_duration_type || "hours";
        if (durationType !== "hours") {
          const newCheckoutDate = calculateBookingEndDate(selectedVariant, checkInDate);
          setCheckOutDate(newCheckoutDate);
        }
      }
      
      // Calculate end time based on start time and duration (for non-PMS mode)
      if (formData.start_time && !isPMSMode) {
        const [startHour, startMinute] = formData.start_time.split(":").map(Number);
        const totalMinutes = startHour! * 60 + startMinute! + selectedVariant.duration * 60;
        const endHour = Math.floor(totalMinutes / 60) % 24;
        const endMinute = totalMinutes % 60;
        const endTime = `${String(endHour).padStart(2, "0")}:${String(endMinute).padStart(2, "0")}`;
        
        setFormData({
          ...formData,
          variant_id: variantId,
          end_time: endTime,
          variant_price_override: overrideInit,
        });
      } else {
        setFormData({
          ...formData,
          variant_id: variantId,
          variant_price_override: overrideInit,
        });
      }
    } else {
      setFormData({ ...formData, variant_id: variantId, variant_price_override: "" });
    }
  };

  const handleNameChange = (value: string) => {
    setFormData({ ...formData, customer_name: value });
    setShowNameSuggestions(value.length > 0);
    
    // Auto-fill phone if exact match found
    const matchedCustomer = customers.find(
      c => (c.name || "").trim().toLowerCase() === value.trim().toLowerCase()
    );
    if (matchedCustomer) {
      setFormData({ ...formData, customer_name: value, phone: matchedCustomer.phone, customer_type: matchedCustomer.customer_type || "Reguler" });
      setShowNameSuggestions(false);
      return;
    }

    // Fallback: the local cache may not contain this customer (large stores /
    // stale cache). Look the name up in the database so the phone still fills.
    const term = value.trim();
    const sid = currentStore?.id;
    if (term.length >= 3 && sid) {
      const seq = ++nameLookupSeq.current;
      window.clearTimeout(nameLookupTimer.current);
      nameLookupTimer.current = window.setTimeout(async () => {
        const { data } = await supabase
          .from("customers")
          .select("id, name, phone, customer_type")
          .eq("store_id", sid)
          .ilike("name", term)
          .limit(1);
        const cust = data?.[0];
        if (!cust || seq !== nameLookupSeq.current) return;
        setFormData((prev: any) =>
          (prev.customer_name || "").trim().toLowerCase() !== term.toLowerCase() || prev.phone
            ? prev
            : {
                ...prev,
                phone: cust.phone || "",
                customer_type: cust.customer_type || prev.customer_type || "Reguler",
              }
        );
      }, 300);
    }
  };

  const handlePhoneChange = async (value: string) => {
    setFormData({ ...formData, phone: value });
    setShowPhoneSuggestions(value.length > 0);

    
    // Auto-fill name if phone matches — lookup from local state instead of
    // hitting the database on every keystroke (was a major source of load).
    if (value.length >= 10) {
      const match = customers.find((c) => c.phone === value);
      if (match) {
        setFormData({ ...formData, phone: value, customer_name: match.name, customer_type: match.customer_type || "Reguler" });
        setShowPhoneSuggestions(false);
      }
    }
  };

  const selectCustomer = (customer: Customer) => {
    setFormData({ ...formData, customer_name: customer.name, phone: customer.phone, customer_type: customer.customer_type || "Reguler" });
    setShowNameSuggestions(false);
    setShowPhoneSuggestions(false);
  };

  // Format number with dots as thousand separators
  const formatPrice = (value: string) => {
    // Remove all non-digit characters
    const numericValue = value.replace(/\D/g, '');
    // Add dots as thousand separators
    return numericValue.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  };

  // Parse formatted price back to number
  const parsePrice = (value: string) => {
    return value.replace(/\./g, '');
  };

  const numericPrice = (value: string) => parseFloat(parsePrice(value)) || 0;

  const getOtaRoomShares = (total: number, roomCount: number) => {
    if (roomCount <= 0) return [];
    const baseShare = Math.floor(total / roomCount);
    const remainder = total - (baseShare * roomCount);
    return Array.from({ length: roomCount }, (_, index) => baseShare + (index < remainder ? 1 : 0));
  };

  const filterVariantsForDate = (variants: RoomVariant[]) => {
    const bookingDate = isPMSMode ? checkInDate : selectedDate;
    if (!bookingDate) return variants;
    const dayOfWeek = bookingDate.getDay();
    return variants.filter((variant) => {
      const visibilityType = variant.visibility_type || "all";
      const visibleDays = variant.visible_days;
      if (visibilityType === "all" || !visibilityType) return true;
      if (visibilityType === "weekdays") return dayOfWeek >= 1 && dayOfWeek <= 5;
      if (visibilityType === "weekends") return dayOfWeek === 0 || dayOfWeek === 6;
      if (visibilityType === "specific_days" && visibleDays) return visibleDays.includes(dayOfWeek);
      return true;
    });
  };

  const calculateEnteredRoomTotal = (price: string, variantId: string) => {
    const unitPrice = numericPrice(price);
    if (formData.booking_type === "ota") return unitPrice;
    const variant = variantId
      ? [...roomVariants, ...Object.values(additionalRoomVariants).flat()].find((item) => item.id === variantId)
      : undefined;

    if (isPMSMode) {
      if (variant?.booking_duration_type === "months") return unitPrice;
      const nights = checkInDate && checkOutDate
        ? Math.max(1, differenceInCalendarDays(checkOutDate, checkInDate))
        : 1;
      return unitPrice * nights;
    }

    return unitPrice * Math.max(1, calculateDuration(formData.start_time, formData.end_time));
  };

  const addAnotherRoom = () => {
    if (!formData.room_id) {
      toast.error("Pilih kamar pertama terlebih dahulu");
      return;
    }
    if (!primaryRoomPrice) {
      const selectedVariant = roomVariants.find((variant) => variant.id === formData.variant_id);
      setPrimaryRoomPrice(formatPrice(String(selectedVariant?.price || calculateRoomSubtotal())));
    }
    setFormData((previous) => ({ ...previous, dual_payment: false, price_2: "", payment_method_2: "", reference_no_2: "" }));
    setPaymentProofUrl2(null);
    setAdditionalRooms((previous) => [
      ...previous,
      { key: crypto.randomUUID(), room_id: "", variant_id: "", price: "" },
    ]);
  };

  const updateAdditionalRoom = (key: string, patch: Partial<AdditionalRoomBooking>) => {
    setAdditionalRooms((previous) => previous.map((room) => room.key === key ? { ...room, ...patch } : room));
  };

  const removeAdditionalRoom = (key: string) => {
    setAdditionalRooms((previous) => previous.filter((room) => room.key !== key));
    setAdditionalRoomVariants((previous) => {
      const next = { ...previous };
      delete next[key];
      return next;
    });
  };

  useEffect(() => {
    if (editingBooking || formData.booking_type !== "ota" || !isMultiRoom) return;

    const shares = getOtaRoomShares(numericPrice(formData.price), additionalRooms.length + 1);
    const nextPrimaryPrice = formatPrice(String(shares[0] || 0));
    if (primaryRoomPrice !== nextPrimaryPrice) setPrimaryRoomPrice(nextPrimaryPrice);

    setAdditionalRooms((previous) => {
      const next = previous.map((room, index) => ({
        ...room,
        price: formatPrice(String(shares[index + 1] || 0)),
      }));
      return next.every((room, index) => room.price === previous[index]?.price) ? previous : next;
    });
  }, [editingBooking, formData.booking_type, formData.price, isMultiRoom, additionalRooms.length, primaryRoomPrice]);

  const handlePriceChange = (value: string) => {
    const formatted = formatPrice(value);
    setFormData((previous) => ({ ...previous, price: formatted }));
  };

  const handleSyncedPriceInput = (input: HTMLInputElement) => {
    const value = input.value;
    const digits = value.replace(/\D/g, "");
    const digitsBeforeCaret = value.slice(0, input.selectionStart ?? value.length).replace(/\D/g, "").length;
    const formatted = formatPrice(digits);
    let position = 0;
    let digitCount = 0;
    while (position < formatted.length && digitCount < digitsBeforeCaret) {
      if (/\d/.test(formatted[position]!)) digitCount += 1;
      position += 1;
    }
    priceCaretRef.current = { input, position };
    setPriceInputDraft(formatted);
    // Mirror the draft in both inputs, but only recalculate billing on blur.
    // Recalculating on each digit changes the dialog height and its centered position.
  };

  const handlePrice2Change = (value: string) => {
    const formatted = formatPrice(value);
    setFormData({ ...formData, price_2: formatted });
    setIsPrice2ManuallyEdited(true);
  };

  const handleAddProduct = () => {
    // User adding product - allow price recalculation
    isPriceProtectedRef.current = false;
    if (!productName || !productPrice || !productQuantity) {
      toast.error("Lengkapi data produk");
      return;
    }

    const qty = parseInt(productQuantity);
    const price = parseFloat(productPrice.replace(/\./g, ''));
    
    if (qty <= 0 || price <= 0) {
      toast.error("Jumlah dan harga harus lebih dari 0");
      return;
    }

    const product = products.find(p => p.name.toLowerCase() === productName.toLowerCase());
    const productId = product?.id || selectedProductId || crypto.randomUUID();

    // Check if product already added
    const existingIndex = selectedProducts.findIndex(p => p.product_id === productId);
    if (existingIndex >= 0) {
      const updated = [...selectedProducts];
      updated[existingIndex]!.quantity = qty;
      updated[existingIndex]!.price = price;
      updated[existingIndex]!.subtotal = price * qty;
      setSelectedProducts(updated);
    } else {
      setSelectedProducts([...selectedProducts, {
        product_id: productId,
        name: productName,
        price: price,
        quantity: qty,
        subtotal: price * qty,
      }]);
    }

    setProductName("");
    setProductPrice("");
    setSelectedProductId("");
    setProductQuantity("1");
  };

  const handleProductNameChange = (value: string) => {
    setProductName(value);
    setShowProductSuggestions(value.length > 0);
    
    const matchedProduct = products.find(p => p.name.toLowerCase() === value.toLowerCase());
    if (matchedProduct) {
      setSelectedProductId(matchedProduct.id);
      setProductPrice(matchedProduct.price.toLocaleString('id-ID'));
      setShowProductSuggestions(false);
    }
  };

  const selectProduct = (product: Product) => {
    setProductName(product.name);
    setProductPrice(product.price.toLocaleString('id-ID'));
    setSelectedProductId(product.id);
    setShowProductSuggestions(false);
  };

  const handleRemoveProduct = (productId: string) => {
    // User removing product - allow price recalculation
    isPriceProtectedRef.current = false;
    setSelectedProducts(selectedProducts.filter(p => p.product_id !== productId));
  };

  const calculateProductsTotal = () => {
    return selectedProducts.reduce((sum, p) => sum + p.subtotal, 0);
  };

  const currentGroupRooms = () => groupRooms.map(room => room.id === editingBooking?.id
    ? { ...room, variant_price_override: formData.booking_type === "ota"
        ? room.variant_price_override ?? billingRoomTotal(room) / Math.max(1, room.duration)
        : formData.variant_price_override !== "" ? Number(parsePrice(formData.variant_price_override)) : room.variant_price_override,
        duration: isPMSMode && checkInDate && checkOutDate ? Math.max(1, differenceInCalendarDays(checkOutDate, checkInDate)) : room.duration }
    : room).filter(room => !removedGroupRooms[room.id]);
  const activeGroupRooms = () => currentGroupRooms().filter(room => room.status !== "BATAL");
  const groupRoomSubtotal = () => currentGroupRooms().filter(room => room.status !== "BATAL").reduce((sum, room) => sum + billingRoomTotal(room), 0);

  const calculateDiscount = () => {
    if (!formData.has_discount || !formData.discount_value) return 0;

    const roomPrice = isGroupEdit ? groupRoomSubtotal() : isMultiRoom
      ? calculateEnteredRoomTotal(primaryRoomPrice, formData.variant_id)
        + additionalRooms.reduce((sum, room) => sum + calculateEnteredRoomTotal(room.price, room.variant_id), 0)
      : calculateRoomSubtotal();
    const productsTotal = calculateProductsTotal();
    
    // Determine which amount to apply discount to
    const targetAmount = formData.discount_applies_to === "variant" ? roomPrice : productsTotal;

    if (formData.discount_type === "percentage") {
      const percentage = parseFloat(formData.discount_value);
      return (targetAmount * percentage) / 100;
    } else {
      return parseFloat(formData.discount_value);
    }
  };

  const calculateGrandTotal = () => {
    const roomPrice = isGroupEdit ? groupRoomSubtotal() : isMultiRoom
      ? calculateEnteredRoomTotal(primaryRoomPrice, formData.variant_id)
        + additionalRooms.reduce((sum, room) => sum + calculateEnteredRoomTotal(room.price, room.variant_id), 0)
      : calculateRoomSubtotal();
    const productsTotal = calculateProductsTotal();
    const discount = calculateDiscount();
    return Math.max(0, roomPrice + productsTotal - discount);
  };

  const calculatePaymentDifference = () => {
    const grandTotal = calculateGrandTotal();
    const price1 = parseFloat(formData.price.replace(/\./g, '')) || 0;
    const price2 = formData.dual_payment ? (parseFloat(formData.price_2.replace(/\./g, '')) || 0) : 0;
    const totalPaid = price1 + price2;
    const difference = totalPaid - grandTotal;
    
    return {
      difference,
      isDifferent: Math.abs(difference) > 0,
      isOverpayment: difference > 0,
      isUnderpayment: difference < 0
    };
  };

  const filteredCustomersByName = customers.filter((c) => {
    const q = formData.customer_name.trim().toLowerCase();
    if (!q) return false;
    return (
      (c.name || "").toLowerCase().includes(q) ||
      (c.phone || "").toLowerCase().includes(q)
    );
  }).slice(0, 8);

  const filteredCustomersByPhone = customers.filter((c) => {
    const q = formData.phone.trim().toLowerCase();
    if (!q) return false;
    return (
      (c.phone || "").toLowerCase().includes(q) ||
      (c.name || "").toLowerCase().includes(q)
    );
  }).slice(0, 8);

  const calculateDuration = (start: string, end: string) => {
    if (!start || !end) return 0;
    let startHour = parseInt(start.split(":")[0]!);
    let endHour = parseInt(end.split(":")[0]!);
    const startMinute = parseInt(start.split(":")[1] || "0");
    const endMinute = parseInt(end.split(":")[1] || "0");
    
    // Handle overnight bookings (e.g., 23:00 to 02:00)
    if (endHour < startHour) {
      endHour += 24;
    }
    
    return (endHour - startHour) + (endMinute - startMinute) / 60;
  };

  // Calculate duration in nights/days for blocking calendar
  // For monthly variants, use the actual number of days between check-in and check-out
  const duration = isPMSMode 
    ? (checkInDate && checkOutDate ? differenceInCalendarDays(checkOutDate, checkInDate) : 0)
    : calculateDuration(formData.start_time, formData.end_time);
  
  // Ensure duration is at least 1 for valid bookings
  const finalDuration = duration > 0 ? duration : 1;

  // Nama outlet serta tanggal menginap ikut dikirim ke pelanggan lewat WhatsApp.
  const whatsappStay = isPMSMode
    ? { checkIn: checkInDate ?? null, checkOut: checkOutDate ?? null, withTime: false }
    : (() => {
        const start = new Date(`${format(selectedDate, "yyyy-MM-dd")}T${formData.start_time || "00:00"}`);
        const hours = calculateDuration(formData.start_time, formData.end_time) || 1;
        return { checkIn: start, checkOut: new Date(start.getTime() + hours * 3600000), withTime: true };
      })();

  const bookingFormData = formData;
  const handleSubmit = async (e: Pick<React.FormEvent, "preventDefault">, selectedPaymentMethod?: string) => {
    e.preventDefault();
    const formData = selectedPaymentMethod ? { ...bookingFormData, payment_method: selectedPaymentMethod } : bookingFormData;
    if (loading || qrisSaveRef.current) return;
    if (qrisBookingId) {
      if (!currentStore || !confirmedQrisReceipt || !canFinishPreparedQris(qrisBookingId, confirmedQrisReceipt)) return;
      setLoading(true);
      qrisSaveRef.current = true;
      try {
        const [fresh, attempt] = await Promise.all([
          fetchGroupBilling({ id: qrisBookingId, store_id: currentStore.id, booking_group_id: savedBookingGroupRef.current }),
          supabase.from("doku_booking_attempts").select("booking_id,store_id,invoice_number,amount,status")
            .eq("booking_id", qrisBookingId).eq("store_id", currentStore.id)
            .eq("invoice_number", confirmedQrisReceipt.invoiceNumber).single(),
        ]);
        if (attempt.error || !matchesBookingDokuSettlement({ bookingId: qrisBookingId, storeId: currentStore.id, invoiceNumber: confirmedQrisReceipt.invoiceNumber, amount: confirmedQrisReceipt.amount }, attempt.data, fresh.totals.owner)) {
          throw new Error("Pembayaran pertama belum terkonfirmasi. Silakan cek status pembayaran kembali.");
        }
        // The QR preparation already created this BID; never insert or credit it again.
        toast.success(fresh.totals.remaining > 0 ? "Booking tersimpan dengan status BELUM LUNAS." : "Booking berhasil tersimpan.");
        window.dispatchEvent(new CustomEvent("booking-changed"));
        onClose();
      } catch (error) {
        toast.error(userFacingError(error, "Booking belum dapat dikonfirmasi. Silakan coba lagi."));
      } finally {
        setLoading(false);
        qrisSaveRef.current = false;
      }
      return;
    }
    const automaticQris = !editingBooking && formData.payment_method === "QRIS DOKU";
    qrisSaveRef.current = true;
    setLoading(true);

    try {
      // Validate user inputs with zod schema
      const inputValidation = validateBookingInputs({
        customer_name: formData.customer_name,
        phone: formData.phone,
        reference_no: formData.reference_no,
        reference_no_2: formData.reference_no_2,
        note: formData.note,
      }, formData.booking_type === "ota");

      if (!inputValidation.success) {
        inputValidation.errors.forEach(error => toast.error(error));
        setLoading(false);
        return;
      }

      if (!formData.room_id) {
        toast.error("Silakan pilih ruangan terlebih dahulu");
        setLoading(false);
        return;
      }

      const roomSelections = isMultiRoom
        ? [
            { key: "primary", room_id: formData.room_id, variant_id: formData.variant_id, price: primaryRoomPrice },
            ...additionalRooms,
          ]
        : [];

      if (isMultiRoom) {
        if (roomSelections.some((room) => !room.room_id || numericPrice(room.price) <= 0 || (formData.booking_type === "walk_in" && !room.variant_id))) {
          toast.error("Lengkapi kamar, varian, dan harga pada setiap kamar");
          setLoading(false);
          return;
        }
        if (new Set(roomSelections.map((room) => room.room_id)).size !== roomSelections.length) {
          toast.error("Kamar yang sama tidak dapat dipilih lebih dari sekali");
          setLoading(false);
          return;
        }
      }

      if (isGroupEdit) {
        const error = validateGroupRooms(activeGroupRooms(), formData.booking_type === "walk_in");
        if (error) { toast.error(error); return; }
      }

      // Validate OTA fields
      if (formData.booking_type === "ota") {
        if (!formData.ota_booking_id.trim()) {
          toast.error("ID Booking OTA wajib diisi");
          setLoading(false);
          return;
        }
        if (!formData.ota_source) {
          toast.error("Sumber OTA wajib dipilih");
          setLoading(false);
          return;
        }
      }

      // Validate variant is selected (only for walk_in type)
      if (formData.booking_type === "walk_in" && !formData.variant_id) {
        toast.error("Varian kamar wajib dipilih untuk Walk-in");
        setLoading(false);
        return;
      }

      // Validate payment method is selected
      if (!formData.payment_method) {
        toast.error("Metode pembayaran wajib dipilih");
        setLoading(false);
        return;
      }

      // Bukti hanya wajib untuk pembayaran manual yang sudah memiliki nominal.
      if (bookingPaymentProofMissing(formData.payment_method, paymentProofUrl, numericPrice(formData.price))) {
        toast.error("Bukti bayar wajib diupload");
        setLoading(false);
        return;
      }

      // Validate dual payment
      if (formData.dual_payment) {
        if (!formData.payment_method_2) {
          toast.error("Metode Pembayaran Kedua wajib diisi saat Dual Payment aktif");
          setLoading(false);
          return;
        }
        if (bookingPaymentProofMissing(formData.payment_method_2, paymentProofUrl2, numericPrice(formData.price_2))) {
          toast.error("Bukti Bayar Kedua wajib diupload saat Dual Payment aktif");
          setLoading(false);
          return;
        }
      }

      // Validate duration/dates
      if (isPMSMode) {
        if (!checkInDate || !checkOutDate) {
          toast.error("Tanggal Check In dan Check Out wajib diisi");
          setLoading(false);
          return;
        }
        if (differenceInCalendarDays(checkOutDate, checkInDate) <= 0) {
          toast.error("Tanggal Check Out harus setelah Check In");
          setLoading(false);
          return;
        }
      } else {
        if (duration <= 0) {
          toast.error("Jam selesai harus lebih besar dari jam mulai");
          setLoading(false);
          return;
        }
      }

      // Check if room is active
      const selectedRoomIds = isGroupEdit ? activeGroupRooms().map(room => room.room_id) : isMultiRoom ? roomSelections.map((room) => room.room_id) : [formData.room_id];
      const { data: roomData, error: roomError } = await supabase
        .from("rooms")
        .select("id, status")
        .in("id", selectedRoomIds);

      if (roomError) throw roomError;

      if (!roomData || roomData.length !== selectedRoomIds.length || roomData.some((room) => room.status !== "Aktif")) {
        toast.error("Salah satu kamar sedang tidak tersedia. Silakan pilih kamar lain.");
        return;
      }

      // Check for overlapping bookings - ONLY if time or room changed (skip for PMS mode for now)
      const dateStr = isPMSMode && checkInDate 
        ? format(checkInDate, "yyyy-MM-dd") 
        : format(selectedDate, "yyyy-MM-dd");

      if (isPMSMode && isMultiRoom && checkInDate && checkOutDate) {
        const { data: existingBookings, error: checkError } = await supabase
          .from("bookings")
          .select("room_id, date, duration, status")
          .in("room_id", selectedRoomIds)
          .neq("status", "BATAL")
          .lt("date", format(checkOutDate, "yyyy-MM-dd"));
        if (checkError) throw checkError;
        const requestedStart = checkInDate.getTime();
        const requestedEnd = checkOutDate.getTime();
        const conflict = existingBookings?.find((booking) => {
          const existingStartDate = new Date(`${booking.date}T00:00:00`);
          const existingEndDate = addDays(existingStartDate, Math.ceil(Number(booking.duration) || 1));
          return requestedStart < existingEndDate.getTime() && requestedEnd > existingStartDate.getTime();
        });
        if (conflict) {
          const conflictRoom = rooms.find((room) => room.id === conflict.room_id)?.name || "Kamar";
          toast.error(`${conflictRoom} sudah dibooking pada tanggal tersebut`);
          return;
        }
      }
      
      // Skip overlap check for PMS mode - will implement date range overlap check later
      if (!isPMSMode && !isGroupEdit) {
        // Skip overlap check if editing and only status changed (no time/room change)
        const timeOrRoomChanged = !editingBooking || 
          editingBooking.room_id !== formData.room_id ||
          editingBooking.start_time?.substring(0, 5) !== formData.start_time ||
          editingBooking.end_time?.substring(0, 5) !== formData.end_time;
        
        if (timeOrRoomChanged) {
          let query = supabase
            .from("bookings")
            .select("*")
            .in("room_id", selectedRoomIds)
            .eq("date", dateStr);
          
          // Only exclude current booking if editing
          if (editingBooking?.id) {
            query = query.neq("id", editingBooking.id);
          }
          
          const { data: existingBookings, error: checkError } = await query;

          if (checkError) throw checkError;

          const hasOverlap = existingBookings?.some((booking) => {
            let existingStart = parseInt(booking.start_time.split(":")[0]!);
            let existingEnd = parseInt(booking.end_time.split(":")[0]!);
            let newStart = parseInt(formData.start_time.split(":")[0]!);
            let newEnd = parseInt(formData.end_time.split(":")[0]!);

            // Handle overnight bookings - convert hours after midnight to 24+ format
            // If end time is 00:00-08:00, treat it as next day (24-32)
            if (existingEnd >= 0 && existingEnd < 9 && existingStart >= 9) {
              existingEnd += 24;
            }
            if (newEnd >= 0 && newEnd < 9 && newStart >= 9) {
              newEnd += 24;
            }
            
            // If new booking starts in early morning (00:00-08:00), convert to 24+ format
            // to check against bookings that might extend past midnight
            if (newStart >= 0 && newStart < 9) {
              newStart += 24;
            }
            if (newEnd >= 0 && newEnd < 9) {
              newEnd += 24;
            }

            return (
              (newStart >= existingStart && newStart < existingEnd) ||
              (newEnd > existingStart && newEnd <= existingEnd) ||
              (newStart <= existingStart && newEnd >= existingEnd)
            );
          });

          if (hasOverlap) {
            const conflictRoom = rooms.find((room) => room.id === existingBookings?.find((booking) => {
              let existingStart = parseInt(booking.start_time.split(":")[0]!);
              let existingEnd = parseInt(booking.end_time.split(":")[0]!);
              let newStart = parseInt(formData.start_time.split(":")[0]!);
              let newEnd = parseInt(formData.end_time.split(":")[0]!);
              if (existingEnd < 9 && existingStart >= 9) existingEnd += 24;
              if (newEnd < 9 && newStart >= 9) newEnd += 24;
              if (newStart < 9) newStart += 24;
              if (newEnd < 9) newEnd += 24;
              return newStart < existingEnd && newEnd > existingStart;
            })?.room_id)?.name;
            toast.error(`${conflictRoom || "Ruangan"} sudah dibooking pada waktu tersebut`);
            return;
          }
        }
      }

      if (!currentStore) {
        toast.error("Pilih cabang terlebih dahulu");
        return;
      }

      const bookingData: any = {
        customer_name: formData.customer_name,
        phone: formData.phone,
        reference_no: formData.reference_no,
        room_id: formData.room_id,
        variant_id: formData.variant_id || null,
        start_time: isPMSMode ? "14:00" : formData.start_time,
        end_time: isPMSMode ? "12:00" : formData.end_time,
        payment_method: formData.payment_method || null,
        note: formData.note || null,
        dual_payment: formData.dual_payment,
        payment_method_2: formData.payment_method_2 || null,
        reference_no_2: formData.reference_no_2 || null,
        ota_booking_id: formData.booking_type === "ota" ? (formData.ota_booking_id || null) : null,
        ota_source: formData.booking_type === "ota" ? (formData.ota_source || null) : null,
        status: formData.status,
        date: dateStr,
        duration: finalDuration,
        price: isMultiRoom
          ? Math.max(0, calculateEnteredRoomTotal(primaryRoomPrice, formData.variant_id) + calculateProductsTotal() - calculateDiscount())
          : parseFloat(parsePrice(formData.price)),
        price_2: formData.price_2 ? parseFloat(parsePrice(formData.price_2)) : null,
        // Snapshot the selected room rate so later rate changes never alter this booking.
        variant_price_override: formData.booking_type === "walk_in" && formData.variant_id
          ? (() => {
              const raw = parseFloat((formData.variant_price_override || "").replace(/\./g, ''));
              const selectedVariant = roomVariants.find((variant) => variant.id === formData.variant_id);
              return !isNaN(raw) && raw >= 0 ? raw : (selectedVariant?.price ?? null);
            })()
          : null,
        discount_type: formData.has_discount ? formData.discount_type : null,
        discount_value: formData.has_discount && formData.discount_value ? parseFloat(formData.discount_value) : 0,
        discount_applies_to: formData.has_discount ? formData.discount_applies_to : null,
        store_id: currentStore.id,
        payment_proof_url: paymentProofUrl,
        payment_proof_url_2: formData.dual_payment ? paymentProofUrl2 : null,
        payment_status: (() => {
          const grandTotal = calculateGrandTotal();
          const totalPaid = parseFloat(parsePrice(formData.price)) + (formData.dual_payment && formData.price_2 ? parseFloat(parsePrice(formData.price_2)) : 0);
          return totalPaid >= grandTotal && grandTotal > 0 ? "lunas" : "belum_lunas";
        })(),
      };

      if (automaticQris) {
        Object.assign(bookingData, unpaidBookingQris(calculateRoomSubtotal(), finalDuration, formData.booking_type === "ota"));
      }
      // A QR amount is an invoice request, never received money. Keep the
      // confirmed slots from the billing owner when saving other edits.
      if (editingBooking && (formData.payment_method === "QRIS DOKU" || formData.payment_method_2 === "QRIS DOKU")) {
        const fresh = await fetchGroupBilling({ id: editingBooking.id, store_id: currentStore.id, booking_group_id: editingBooking.booking_group_id });
        const owner = fresh.totals.owner;
        if (!owner) throw new Error("Pembayaran booking belum dapat dibaca. Silakan coba lagi.");
        if (formData.payment_method === "QRIS DOKU") {
          bookingData.price = owner.price;
          bookingData.reference_no = owner.reference_no;
        }
        if (formData.payment_method_2 === "QRIS DOKU") {
          bookingData.price_2 = owner.price_2 || null;
          bookingData.reference_no_2 = owner.reference_no_2 || null;
          bookingData.dual_payment = Boolean(owner.dual_payment);
        }
        bookingData.payment_status = Number(bookingData.price || 0) + (bookingData.dual_payment ? Number(bookingData.price_2 || 0) : 0) >= calculateGrandTotal() ? "lunas" : "belum_lunas";
      }

      // Only set created_by for NEW bookings, never update it for existing bookings
      if (!editingBooking) {
        bookingData.created_by = userId;
      }

      // Track status changes for editing bookings
      if (editingBooking) {
        const previousStatus = editingBooking.status || 'BO';
        const newStatus = formData.status;

        // If status changed to CI, track check-in
        if (newStatus === 'CI' && previousStatus !== 'CI') {
          bookingData.checked_in_by = userId;
          bookingData.checked_in_at = new Date().toISOString();
        }

        // If status changed to CO, track check-out
        if (newStatus === 'CO' && previousStatus !== 'CO') {
          bookingData.checked_out_by = userId;
          bookingData.checked_out_at = new Date().toISOString();
        }

        // If status changed to BO, track confirmation
        if (newStatus === 'BO' && previousStatus !== 'BO') {
          bookingData.confirmed_by = userId;
          bookingData.confirmed_at = new Date().toISOString();
        }
      } else {
        // For new bookings with BO status, set confirmed_by
        if (formData.status === 'BO') {
          bookingData.confirmed_by = userId;
          bookingData.confirmed_at = new Date().toISOString();
        }
      }

      // Auto-save customer to database if new
      const existingCustomer = customers.find(
        c => c.phone === formData.phone
      );
      
      if (!existingCustomer && !editingBooking) {
        try {
          await supabase.from("customers").insert([{
            name: formData.customer_name,
            phone: formData.phone,
            customer_type: formData.customer_type || "Reguler",
            created_by: userId,
            store_id: currentStore.id,
          }]);
          // Invalidate cache and refresh list
          const { invalidateCustomerCache } = await import("@/utils/customerCache");
          invalidateCustomerCache(currentStore.id);
          fetchCustomers();
        } catch (error: any) {
          // If customer already exists (race condition), continue with booking
          if (error.code !== '23505') {
            console.error("Error saving customer:", error);
          }
        }
      } else if (existingCustomer && (existingCustomer.customer_type || "Reguler") !== (formData.customer_type || "Reguler")) {
        // Update existing customer's type if it changed
        try {
          await supabase.from("customers")
            .update({ customer_type: formData.customer_type || "Reguler" })
            .eq("id", existingCustomer.id)
            .eq("store_id", currentStore.id);
          const { invalidateCustomerCache } = await import("@/utils/customerCache");
          invalidateCustomerCache(currentStore.id);
          fetchCustomers();
        } catch (error) {
          console.error("Error updating customer type:", error);
        }
      }

      const roomName = rooms.find(r => r.id === formData.room_id)?.name || 'Unknown';
      const previousStatus = editingBooking?.status || "BO";
      const isCheckoutTransition = Boolean(editingBooking && formData.status === "CO" && previousStatus !== "CO");

      if (editingBooking) {
        // Log what we're updating for debugging
        console.log('Updating booking with data:', bookingData);
        
        if (isGroupEdit) {
          const { error: sharedError } = await supabase.rpc("edit_group_booking_rooms", {
            p_booking_id: editingBooking.id,
            p_payment: bookingData,
            p_rooms: activeGroupRooms().map(room => ({ id: room.id, room_id: room.room_id, variant_id: room.variant_id, rate: room.variant_price_override ?? (room.ota_source || room.ota_booking_id ? billingRoomTotal(room) / Math.max(1, room.duration) : room.room_variants?.price ?? 0) })),
            p_removed: Object.entries(removedGroupRooms).map(([id, reason]) => ({ id, reason })),
            p_products: selectedProducts.map(p => ({ product_id: p.product_id, product_name: p.name, product_price: p.price, quantity: p.quantity, subtotal: p.subtotal, unit_cost: p.unit_cost ?? null })),
          });
          if (sharedError) throw sharedError;
        }
        const operationalData = { ...bookingData };
        if (isGroupEdit) {
          for (const key of ["price", "price_2", "dual_payment", "payment_method", "payment_method_2", "reference_no", "reference_no_2", "payment_proof_url", "payment_proof_url_2", "discount_type", "discount_value", "discount_applies_to", "payment_status", "variant_price_override"]) delete operationalData[key];
        }
        const { error } = removedGroupRooms[editingBooking.id] ? { error: null } : await supabase
          .from("bookings")
          .update(operationalData)
          .eq("id", editingBooking.id);

        if (error) throw error;

        // If checked-out, mark room as "Kotor" for TODAY (the actual checkout date)
        if (isCheckoutTransition && !removedGroupRooms[editingBooking.id]) {
          const todayStr = format(new Date(), "yyyy-MM-dd");
          const { error: dailyError } = await supabase
            .from("room_daily_status")
            .upsert(
              {
                room_id: formData.room_id,
                date: todayStr,
                status: "Kotor",
                updated_by: userId,
              },
              { onConflict: "room_id,date" }
            );

          if (dailyError) throw dailyError;
        }

        if (!isGroupEdit) {
        // Delete existing products
        await supabase
          .from("booking_products")
          .delete()
          .eq("booking_id", editingBooking.id);

        // Insert new products
        if (selectedProducts.length > 0) {
          const bookingProducts = selectedProducts.map(p => ({
            booking_id: editingBooking.id,
            product_id: p.product_id,
            product_name: p.name,
            product_price: p.price,
            quantity: p.quantity,
            subtotal: p.subtotal,
            unit_cost: p.unit_cost ?? null,
          }));

          const { error: productsError } = await supabase
            .from("booking_products")
            .insert(bookingProducts);

          if (productsError) throw productsError;
        }
        
        }
        // Build detailed change description (singkat tapi jelas)
        const changes: string[] = [];

        const shortText = (value: string, max = 24) => {
          const v = (value || "").trim();
          if (!v) return "-";
          return v.length > max ? `${v.slice(0, max - 1)}…` : v;
        };

        const formatMoney = (value: number | null | undefined) => {
          const n = Number(value || 0);
          return `Rp ${n.toLocaleString("id-ID")}`;
        };

        const addChange = (label: string, from: string, to: string) => {
          const f = from || "-";
          const t = to || "-";
          if (f === t) return;
          changes.push(`${label} ${f}→${t}`);
        };

        const statusLabels: Record<string, string> = {
          BO: "Reservasi",
          CI: "Check In",
          CO: "Check Out",
          BATAL: "Batal",
        };

        addChange(
          "status",
          statusLabels[editingBooking.status] || editingBooking.status || "-",
          statusLabels[formData.status] || formData.status || "-"
        );

        if (editingBooking.room_id !== formData.room_id) {
          const prevRoomName = rooms.find((r) => r.id === editingBooking.room_id)?.name || "Unknown";
          addChange("kamar", prevRoomName, roomName);
        }

        addChange("tgl", editingBooking.date || "-", dateStr || "-");

        const prevTime = `${editingBooking.start_time?.substring(0, 5) || "-"}-${editingBooking.end_time?.substring(0, 5) || "-"}`;
        const newTime = `${formData.start_time || "-"}-${formData.end_time || "-"}`;
        addChange("waktu", prevTime, newTime);

        if ((editingBooking.variant_id || "") !== (formData.variant_id || "")) {
          const prevVariant =
            roomVariants.find((v) => v.id === editingBooking.variant_id)?.variant_name ||
            editingBooking.variant_id ||
            "-";
          const nextVariant =
            roomVariants.find((v) => v.id === formData.variant_id)?.variant_name ||
            formData.variant_id ||
            "-";
          addChange("varian", prevVariant, nextVariant);
        }

        const pay1Old = `${editingBooking.payment_method || "-"}${editingBooking.reference_no ? ` (${editingBooking.reference_no})` : ""}`;
        const pay1New = `${formData.payment_method || "-"}${formData.reference_no ? ` (${formData.reference_no})` : ""}`;
        addChange("bayar", pay1Old, pay1New);

        const dualOld = Boolean(editingBooking.dual_payment);
        const dualNew = Boolean(formData.dual_payment);
        if (dualOld !== dualNew) {
          changes.push(`split ${dualOld ? "ON" : "OFF"}→${dualNew ? "ON" : "OFF"}`);
        }

        const prevPrice1 = Number(editingBooking.price || 0);
        const newPrice1 = parseFloat(formData.price.replace(/\./g, "")) || 0;
        if (prevPrice1 !== newPrice1) {
          changes.push(`total1 ${formatMoney(prevPrice1)}→${formatMoney(newPrice1)}`);
        }

        const prevPrice2Num = editingBooking.price_2 == null ? null : Number(editingBooking.price_2);
        const newPrice2Num = formData.price_2 ? parseFloat(formData.price_2.replace(/\./g, "")) || 0 : null;
        const prevPrice2Str = prevPrice2Num == null ? "-" : formatMoney(prevPrice2Num);
        const newPrice2Str = newPrice2Num == null ? "-" : formatMoney(newPrice2Num);
        addChange("total2", prevPrice2Str, newPrice2Str);

        const pay2Old = `${editingBooking.payment_method_2 || "-"}${editingBooking.reference_no_2 ? ` (${editingBooking.reference_no_2})` : ""}`;
        const pay2New = `${formData.payment_method_2 || "-"}${formData.reference_no_2 ? ` (${formData.reference_no_2})` : ""}`;
        addChange("bayar2", pay2Old, pay2New);

        addChange("catatan", shortText(editingBooking.note || ""), shortText(formData.note || ""));

        const formatDiscount = (type: string | null | undefined, value: number | null | undefined) => {
          const v = Number(value || 0);
          if (!v) return "-";
          return type === "amount" ? formatMoney(v) : `${v}%`;
        };
        const prevDiscount = formatDiscount(editingBooking.discount_type, editingBooking.discount_value);
        const nextDiscount = formatDiscount(formData.discount_type, parseFloat(formData.discount_value) || 0);
        addChange("diskon", prevDiscount, nextDiscount);

        // Products diff
        const oldById = new Map(originalProducts.map((p) => [p.product_id, p] as const));
        const newById = new Map(selectedProducts.map((p) => [p.product_id, p] as const));
        const allIds = Array.from(new Set([...oldById.keys(), ...newById.keys()]));
        const productChanges: string[] = [];

        allIds.forEach((id) => {
          const oldP = oldById.get(id);
          const newP = newById.get(id);

          if (!oldP && newP) {
            productChanges.push(`+${newP.name} x${newP.quantity}`);
            return;
          }

          if (oldP && !newP) {
            productChanges.push(`-${oldP.name}`);
            return;
          }

          if (oldP && newP) {
            if (oldP.quantity !== newP.quantity) {
              productChanges.push(`${newP.name} x${oldP.quantity}→${newP.quantity}`);
              return;
            }
          }
        });

        if (productChanges.length > 0) {
          const shown = productChanges.slice(0, 3).join(", ");
          const extra = productChanges.length > 3 ? ` +${productChanges.length - 3} lagi` : "";
          changes.push(`produk ${shown}${extra}`);
        }

        const bookingContext = `${formData.customer_name} (${roomName}, ${dateStr})`;
        const description =
          changes.length === 0
            ? `Simpan booking ${bookingContext} (tanpa perubahan)`
            : `Ubah booking ${bookingContext}: ${changes.join("; ")}`;
        
        // Log activity
        await logActivity({
          actionType: 'updated',
          entityType: 'Booking',
          entityId: editingBooking.id,
          description,
          storeId: currentStore?.id,
        });
        
        // Handle hutang changes on edit
        await handleHutangOnEdit({
          previousPaymentMethod: isGroupEdit ? billingOwner(groupRooms)?.payment_method : editingBooking.payment_method,
          newPaymentMethod: formData.payment_method,
          amount: parseFloat(parsePrice(formData.price)),
          supplierName: formData.customer_name,
          description: `Penjualan - ${formData.customer_name} di kamar ${roomName}`,
          storeId: currentStore.id,
          userId,
          bid: editingBooking.bid,
        });

        // Handle dual payment hutang changes
        if (formData.dual_payment || editingBooking.dual_payment) {
          await handleHutangOnEdit({
            previousPaymentMethod: isGroupEdit ? billingOwner(groupRooms)?.payment_method_2 : editingBooking.payment_method_2,
            newPaymentMethod: formData.dual_payment ? formData.payment_method_2 : null,
            amount: formData.price_2 ? parseFloat(parsePrice(formData.price_2)) : 0,
            supplierName: formData.customer_name,
            description: `Penjualan (pembayaran ke-2) - ${formData.customer_name} di kamar ${roomName}`,
            storeId: currentStore.id,
            userId,
            bid: editingBooking.bid,
          });
        }

        toast.success("Booking berhasil diupdate");
      } else {
        if (!bookingGroupId || !bookingBid) {
          toast.error("BID belum siap. Tunggu sebentar lalu simpan kembali.");
          return;
        }

        const rowsToInsert = isMultiRoom
          ? roomSelections.map((room, index) => ({
              ...bookingData,
              booking_group_id: bookingGroupId,
              room_id: room.room_id,
              variant_id: formData.booking_type === "walk_in" ? room.variant_id : null,
              // OTA totals are distributed across all rooms. Walk-in payments
              // remain stored once on the primary row.
              price: automaticQris ? 0 : formData.booking_type === "ota"
                ? numericPrice(room.price)
                : (index === 0 ? parseFloat(parsePrice(formData.price)) : 0),
              price_2: !automaticQris && formData.payment_method_2 !== "QRIS DOKU" && index === 0 && formData.dual_payment && formData.price_2
                ? parseFloat(parsePrice(formData.price_2))
                : null,
              dual_payment: index === 0 ? formData.dual_payment : false,
              payment_method: formData.booking_type === "ota" || index === 0 ? (formData.payment_method || null) : null,
              payment_method_2: index === 0 && formData.dual_payment ? (formData.payment_method_2 || null) : null,
              reference_no: formData.booking_type === "ota" || index === 0 ? (formData.reference_no || "-") : "-",
              reference_no_2: index === 0 && formData.dual_payment ? (formData.reference_no_2 || null) : null,
              payment_proof_url: index === 0 ? paymentProofUrl : null,
              payment_proof_url_2: index === 0 && formData.dual_payment ? paymentProofUrl2 : null,
              discount_type: index === 0 && formData.has_discount ? formData.discount_type : null,
              discount_value: index === 0 && formData.has_discount && formData.discount_value ? parseFloat(formData.discount_value) : 0,
              discount_applies_to: index === 0 && formData.has_discount ? formData.discount_applies_to : null,
              variant_price_override: automaticQris && formData.booking_type === "ota" ? numericPrice(room.price) / finalDuration : formData.booking_type === "walk_in"
                ? numericPrice(room.price)
                : null,
              payment_status: bookingData.payment_status,
            }))
          : [{ ...bookingData, booking_group_id: bookingGroupId }];
        const { data: createdBookings, error } = await supabase
          .from("bookings")
          .insert(rowsToInsert)
          .select();

        if (error) throw error;
        const newBooking = createdBookings?.[0];
        if (!newBooking) throw new Error("Booking gagal dibuat");
        if (automaticQris) {
          // Lock retries to this saved booking even if follow-on work fails.
          savedBookingGroupRef.current = bookingGroupId;
          setQrisBookingId(newBooking.id);
        }

        // Insert products
        if (selectedProducts.length > 0) {
          const bookingProducts = selectedProducts.map(p => ({
            booking_id: newBooking.id,
            product_id: p.product_id,
            product_name: p.name,
            product_price: p.price,
            quantity: p.quantity,
            subtotal: p.subtotal,
            unit_cost: p.unit_cost ?? null,
          }));

          const { error: productsError } = await supabase
            .from("booking_products")
            .insert(bookingProducts);

          if (productsError) throw productsError;
        }
        
        // Create deposit if enabled
        if (enableDeposit && currentStore) {
          const depositData = {
            room_id: formData.room_id,
            store_id: currentStore.id,
            deposit_type: depositType,
            amount: depositType === "uang" ? parseFloat(depositAmount.replace(/\D/g, "")) : null,
            identity_type: depositType === "identitas" ? depositIdentityType : null,
            identity_owner_name: depositType === "identitas" ? formData.customer_name : null,
            created_by: userId,
            status: "active",
          };

          const { error: depositError } = await supabase
            .from("room_deposits")
            .insert(depositData);

          if (depositError) {
            console.error("Error creating deposit:", depositError);
            // Don't fail the booking, just log the error
          } else {
            const depositDescription = depositType === "uang" 
              ? `Rp ${depositAmount}` 
              : `Identitas (${depositIdentityType})`;
            
            await logActivity({
              actionType: "created",
              entityType: "Deposit",
              description: `Menambahkan deposit ${depositDescription} untuk kamar ${roomName} (Booking ${formData.customer_name})`,
            });
          }
        }
        
        // Log activity
        await Promise.all((createdBookings || []).map((booking) => {
          const createdRoomName = rooms.find((room) => room.id === booking.room_id)?.name || "Unknown";
          return logActivity({
            actionType: 'created',
            entityType: 'Booking',
            entityId: booking.id,
            description: `Membuat booking ${formData.customer_name} di kamar ${createdRoomName} pada ${dateStr}`,
            storeId: currentStore?.id,
          });
        }));
        
        // Auto-create hutang if payment method is Hutang
        await Promise.all((createdBookings || []).map((booking) => {
          const createdRoomName = rooms.find((room) => room.id === booking.room_id)?.name || "Unknown";
          return createAutoHutang({
            paymentMethod: formData.payment_method,
            amount: Number(booking.price || 0),
            supplierName: formData.customer_name,
            description: `Penjualan - ${formData.customer_name} di kamar ${createdRoomName}`,
            storeId: currentStore.id,
            userId,
            bid: booking.bid,
          });
        }));

        // Also check dual payment
        if (formData.dual_payment && formData.payment_method_2) {
          await createAutoHutang({
            paymentMethod: formData.payment_method_2,
            amount: parseFloat(parsePrice(formData.price_2)),
            supplierName: formData.customer_name,
            description: `Penjualan (pembayaran ke-2) - ${formData.customer_name} di kamar ${roomName}`,
            storeId: currentStore.id,
            userId,
            bid: newBooking.bid,
          });
        }

        savedBookingGroupRef.current = bookingGroupId;
        if (automaticQris) {
          toast.success(`Booking ${bookingBid} tersimpan. Silakan scan QRIS di formulir.`);
          window.dispatchEvent(new CustomEvent("booking-changed"));
          return;
        }
        toast.success(
          isMultiRoom
            ? `${createdBookings?.length || 0} kamar berhasil dibooking dalam BID ${bookingBid}`
            : `Booking ${bookingBid} berhasil ditambahkan`
        );
      }

      onClose();
      setSelectedProducts([]);
      setOriginalProducts([]);
      setSelectedProductId("");
      setProductName("");
      setProductPrice("");
      setProductQuantity("1");
      setPrimaryRoomPrice("");
      setAdditionalRooms([]);
      setAdditionalRoomVariants({});
      setFormData({
        customer_name: "",
        phone: "",
        customer_type: "Reguler",
        reference_no: "",
        room_id: "",
        variant_id: "",
        start_time: "",
        end_time: "",
        payment_method: "",
        price: "",
        note: "",
        dual_payment: false,
        payment_method_2: "",
        price_2: "",
        reference_no_2: "",
        status: "BO",
        discount_type: "percentage",
        discount_value: "",
        has_discount: false,
        discount_applies_to: "variant",
        booking_type: "walk_in",
        ota_booking_id: "",
        ota_source: "",
        variant_price_override: "",
      });
      // Reset deposit state
      setEnableDeposit(false);
      setDepositType("uang");
      setDepositAmount("");
      setDepositIdentityType("KTP");

      // Trigger refresh by dispatching a custom event
      window.dispatchEvent(new CustomEvent("booking-changed"));
    } catch (error: any) {
      toast.error(userFacingError(error, "Booking belum dapat disimpan. Periksa data lalu coba lagi."));
      console.error(error);
    } finally {
      setLoading(false);
      qrisSaveRef.current = false;
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent
        className={
          fullscreen || editingBooking
            ? "booking-dialog block max-w-none w-screen h-[100dvh] max-h-[100dvh] sm:rounded-none p-6 overflow-y-auto"
            : "booking-dialog block max-w-4xl w-[95vw] h-[92dvh] max-h-[92dvh] overflow-y-auto"
        }
      >
        <DialogHeader>
          <div className="flex items-start justify-between gap-2">
            <DialogTitle>
              {editingBooking ? "Ubah Booking" : "Tambah Booking"}
            </DialogTitle>
            <div className="flex min-w-0 flex-1 items-center justify-center px-3">
              <div className="flex min-h-9 min-w-[240px] items-center justify-center gap-2 rounded-md border bg-muted/40 px-3">
                <span className="text-xs text-muted-foreground">BID</span>
                {!editingBooking && bookingBidLoading ? (
                    <AnkaLoadingIcon className="h-4 w-4 text-muted-foreground" />
                  ) : (
                    <>
                      <span className="truncate font-mono text-sm font-bold text-primary">
                        {displayedBid || "Belum tersedia"}
                      </span>
                      {displayedBid && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 shrink-0"
                          title="Salin BID"
                          onClick={() => {
                            navigator.clipboard.writeText(displayedBid);
                            toast.success("BID berhasil disalin");
                          }}
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </>
                  )}
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              disabled={deleting}
              className="h-8 gap-1"
            >
              <X className="h-4 w-4" />
              Tutup
            </Button>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {/* Booking Type Selection */}
          <div className="space-y-2">
            <Label>Tipe Booking *</Label>
            <div className="flex gap-2">
              <Button
                type="button"
                variant={formData.booking_type === "walk_in" ? "default" : "outline"}
                className="flex-1"
                onClick={() => setFormData({ ...formData, booking_type: "walk_in", variant_id: "" })}
              >
                Walk-in
              </Button>
              <Button
                type="button"
                variant={formData.booking_type === "ota" ? "default" : "outline"}
                className="flex-1"
                onClick={() => setFormData({ ...formData, booking_type: "ota", variant_id: "" })}
              >
                OTA
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
           <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="customer_name">Nama Pelanggan</Label>
            <div className="relative">
              <Input
                id="customer_name"
                value={formData.customer_name}
                onChange={(e) => { setNameSuggestionIndex(-1); handleNameChange(e.target.value); }}
                onFocus={() => setShowNameSuggestions(formData.customer_name.length > 0)}
                onBlur={() => setTimeout(() => setShowNameSuggestions(false), 200)}
                onKeyDown={(e) => {
                  if (!showNameSuggestions || filteredCustomersByName.length === 0) return;
                  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                    e.preventDefault();
                    const delta = e.key === "ArrowDown" ? 1 : -1;
                    setNameSuggestionIndex((prev) => {
                      const next = prev < 0 ? (delta === 1 ? 0 : filteredCustomersByName.length - 1) : (prev + delta + filteredCustomersByName.length) % filteredCustomersByName.length;
                      document.getElementById(`name-suggestion-${next}`)?.scrollIntoView({ block: "nearest" });
                      return next;
                    });
                  } else if ((e.key === "Enter" || e.key === "Tab") && nameSuggestionIndex >= 0) {
                    e.preventDefault();
                    selectCustomer(filteredCustomersByName[nameSuggestionIndex]!);
                    setNameSuggestionIndex(-1);
                  } else if (e.key === "Escape") {
                    setShowNameSuggestions(false);
                    setNameSuggestionIndex(-1);
                  }
                }}
                placeholder="Ketik nama pelanggan..."
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                name="booking-customer-name"
                required
              />

              {showNameSuggestions && filteredCustomersByName.length > 0 && (
                <div className="absolute z-50 w-full mt-1 bg-white border rounded-lg shadow-lg max-h-48 overflow-y-auto">
                  {filteredCustomersByName.map((customer, index) => (
                    <div
                      key={customer.id}
                      id={`name-suggestion-${index}`}
                      className={`px-3 py-2 cursor-pointer ${index === nameSuggestionIndex ? "bg-gray-200" : "hover:bg-gray-100"}`}
                      onMouseDown={() => selectCustomer(customer)}
                      onMouseEnter={() => setNameSuggestionIndex(index)}
                    >
                      <div className="font-medium">{customer.name}</div>
                      <div className="text-sm text-gray-600">{customer.phone}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="phone">
              Nomor HP {formData.booking_type !== "ota" && "*"}
            </Label>
            <div className="relative">
              <Input
                id="phone"
                value={formData.phone}
                onChange={(e) => { setPhoneSuggestionIndex(-1); handlePhoneChange(e.target.value); }}
                onFocus={() => setShowPhoneSuggestions(formData.phone.length > 0)}
                onBlur={() => setTimeout(() => setShowPhoneSuggestions(false), 200)}
                onKeyDown={(e) => {
                  if (!showPhoneSuggestions || filteredCustomersByPhone.length === 0) return;
                  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                    e.preventDefault();
                    const delta = e.key === "ArrowDown" ? 1 : -1;
                    setPhoneSuggestionIndex((prev) => {
                      const next = prev < 0 ? (delta === 1 ? 0 : filteredCustomersByPhone.length - 1) : (prev + delta + filteredCustomersByPhone.length) % filteredCustomersByPhone.length;
                      document.getElementById(`phone-suggestion-${next}`)?.scrollIntoView({ block: "nearest" });
                      return next;
                    });
                  } else if ((e.key === "Enter" || e.key === "Tab") && phoneSuggestionIndex >= 0) {
                    e.preventDefault();
                    selectCustomer(filteredCustomersByPhone[phoneSuggestionIndex]!);
                    setPhoneSuggestionIndex(-1);
                  } else if (e.key === "Escape") {
                    setShowPhoneSuggestions(false);
                    setPhoneSuggestionIndex(-1);
                  }
                }}
                placeholder={formData.booking_type === "ota" ? "Opsional untuk OTA..." : "Ketik nomor HP..."}
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                name="booking-customer-phone"
                required={formData.booking_type !== "ota"}
              />

              {showPhoneSuggestions && filteredCustomersByPhone.length > 0 && (
                <div className="absolute z-50 w-full mt-1 bg-popover border rounded-lg shadow-lg max-h-48 overflow-y-auto">
                  {filteredCustomersByPhone.map((customer, index) => (
                    <div
                      key={customer.id}
                      id={`phone-suggestion-${index}`}
                      className={`px-3 py-2 cursor-pointer ${index === phoneSuggestionIndex ? "bg-accent" : "hover:bg-accent"}`}
                      onMouseDown={() => selectCustomer(customer)}
                      onMouseEnter={() => setPhoneSuggestionIndex(index)}
                    >
                      <div className="font-medium">{customer.phone || "-"}</div>
                      <div className="text-sm text-muted-foreground">{customer.name}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="customer_type">Tipe Pelanggan</Label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => setTypeManagerOpen(true)}
              >
                <Settings className="h-3.5 w-3.5 mr-1" /> Kelola Tipe
              </Button>
            </div>
            <Select
              value={formData.customer_type || "Reguler"}
              onValueChange={(v) => {
                if (!v) return;
                setFormData({ ...formData, customer_type: v });
              }}
            >
              <SelectTrigger id="customer_type">
                <SelectValue placeholder="Pilih tipe pelanggan" />
              </SelectTrigger>
              <SelectContent className="bg-popover z-50">
                {[...new Set([...customerTypes.map((t) => t.name), ...(formData.customer_type ? [formData.customer_type] : [])])].map((t) => (
                  <SelectItem key={t} value={t}>{t}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {formData.booking_type === "ota" && (
            <div className="space-y-2">
              <Label htmlFor="ota_total_price">Total Bayar OTA *</Label>
              <Input
                id="ota_total_price"
                type="text"
                inputMode="numeric"
                value={focusedPriceInput ? priceInputDraft : formData.price}
                onChange={(event) => handleSyncedPriceInput(event.currentTarget)}
                onFocus={(event) => {
                  setPriceInputDraft(formatPrice(event.currentTarget.value));
                  setFocusedPriceInput("ota");
                }}
                onBlur={() => {
                  handlePriceChange(priceInputDraft);
                  setFocusedPriceInput(null);
                }}
                placeholder="Masukkan total bayar OTA"
                required
                className="font-semibold tabular-nums"
              />
            </div>
          )}

          {isGroupEdit && (
            <div className="space-y-3 rounded-md border p-3">
              <div className="flex items-center justify-between gap-2">
                <Label>Semua Kamar (satu BID)</Label>
                <Button type="button" variant="outline" size="sm" className="gap-1" onClick={() => {
                  const base = groupRooms.find(room => room.id === editingBooking.id) || groupRooms[0];
                  setGroupRooms(previous => [...previous, { ...base, id: crypto.randomUUID(), room_id: "", variant_id: null, variant_price_override: null, room_variants: null, booking_duration_type: null, booking_duration_value: null, status: "BO", price: 0, price_2: null, dual_payment: false, payment_method: null, payment_method_2: null, reference_no: "-", reference_no_2: null, payment_proof_url: null, payment_proof_url_2: null, discount_value: 0 }]!);
                }}><Plus className="h-4 w-4" /> Tambah Kamar</Button>
              </div>
              {activeGroupRooms().map((room, index) => {
                const isActiveRoom = room.id === editingBooking?.id;
                const variants = filterVariantsForDate(groupRoomVariants[room.id] || []);
                const updateRoom = (patch: Partial<BillingRoom>) => {
                  if (isActiveRoom) {
                    setFormData(previous => ({
                      ...previous,
                      room_id: patch.room_id ?? previous.room_id,
                      variant_id: patch.variant_id ?? previous.variant_id,
                      variant_price_override: patch.variant_price_override != null ? formatPrice(String(patch.variant_price_override)) : previous.variant_price_override,
                    }));
                  }
                  setGroupRooms(previous => previous.map(item => item.id === room.id ? { ...item, ...patch } : item));
                };
                return (
                  <div key={room.id} className="space-y-3 border-t pt-3 first:border-t-0 first:pt-0">
                    <div className="flex items-center justify-between gap-2">
                      <Label>Kamar {index + 1}{isActiveRoom ? " (sedang diedit)" : ""}</Label>
                      <Button type="button" variant="ghost" size="sm" className="text-destructive gap-1" aria-label={`Hapus kamar ${index + 1}`} disabled={activeGroupRooms().length <= 1 || room.status !== "BO"} onClick={() => {
                        const persisted = initialSnapshot?.groupRooms?.some((item: BillingRoom) => item.id === room.id);
                        if (!persisted) { setGroupRooms(previous => previous.filter(item => item.id !== room.id)); return; }
                        requestRoomRemoval(editingBooking.bid, reason => setRemovedGroupRooms(previous => ({ ...previous, [room.id]: reason })));
                      }}><Trash2 className="h-4 w-4" /> Hapus</Button>
                    </div>
                    <div className="grid gap-3 md:grid-cols-3">
                      <Select
                        value={room.room_id}
                        onValueChange={(roomId) => {
                          updateRoom({ room_id: roomId, variant_id: null, variant_price_override: null });
                          void (async () => {
                            if (!currentStore) return;
                            const { fetchRoomVariantsByRoom } = await import("@/utils/roomVariantCache");
                            const data = await fetchRoomVariantsByRoom(currentStore.id, roomId, true);
                            setGroupRoomVariants(previous => ({ ...previous, [room.id]: data || [] }));
                          })();
                        }}
                      >
                        <SelectTrigger><SelectValue placeholder="Pilih kamar" /></SelectTrigger>
                        <SelectContent className="bg-popover z-50">
                          {rooms.filter(candidate => candidate.id === room.room_id || !currentGroupRooms().some(selected => selected.id !== room.id && selected.room_id === candidate.id)).map(candidate => (
                            <SelectItem key={candidate.id} value={candidate.id}>{candidate.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {formData.booking_type === "walk_in" ? (
                        <Select
                          value={room.variant_id || ""}
                          onValueChange={(variantId) => {
                            const variant = variants.find(item => item.id === variantId);
                            updateRoom({ variant_id: variantId, variant_price_override: variant ? variant.price : room.variant_price_override, room_variants: variant ? { price: variant.price, variant_name: variant.variant_name, booking_duration_type: variant.booking_duration_type ?? null, booking_duration_value: variant.booking_duration_value ?? null } : null });
                          }}
                        >
                          <SelectTrigger><SelectValue placeholder="Pilih varian" /></SelectTrigger>
                          <SelectContent className="bg-popover z-50">
                            {variants.map(variant => (
                              <SelectItem key={variant.id} value={variant.id}>{variant.variant_name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : <div />}
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-muted-foreground">Rp</span>
                        <Input
                          inputMode="numeric"
                          value={room.variant_price_override != null ? formatPrice(String(room.variant_price_override)) : ""}
                          onChange={(event) => updateRoom({ variant_price_override: Number(parsePrice(event.target.value)) || 0 })}
                          placeholder="Harga kamar"
                          className="tabular-nums"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
              <p className="text-xs text-muted-foreground">
                Kamar yang dihapus masuk daftar batal setelah Simpan. Minimal satu kamar harus tersisa; kamar yang sudah check-in/out tidak dapat dihapus. Metode pembayaran dan bukti bayar tetap satu BID. Check-in dan check-out tiap kamar tetap terpisah.
              </p>
            </div>
          )}

          {!isMultiRoom && !isGroupEdit && <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="room_id">{isMultiRoom ? "Kamar 1 *" : "Ruangan *"}</Label>
              {!editingBooking && !isFunFury && (
                <Button type="button" variant="outline" size="sm" onClick={addAnotherRoom} className="h-8 gap-1">
                  <Plus className="h-4 w-4" /> Tambah Kamar
                </Button>
              )}
            </div>
            <Select
              value={formData.room_id}
              onValueChange={(value) => {
                if (!value) return;
                setFormData({ ...formData, room_id: value, variant_id: "" });
                setPrimaryRoomPrice("");
              }}
              required
            >
              <SelectTrigger>
                <SelectValue placeholder="Pilih ruangan" />
              </SelectTrigger>
              <SelectContent className="bg-popover z-50">
                {rooms.length === 0 ? (
                  <div className="p-2 text-sm text-muted-foreground">
                    Tidak ada ruangan aktif
                  </div>
                ) : (
                  rooms.map((room) => (
                    <SelectItem key={room.id} value={room.id}>
                      {room.name}
                    </SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
          </div>}

          {/* Varian Kamar - Only show for Walk-in */}
          {!isMultiRoom && !isGroupEdit && formData.room_id && formData.booking_type === "walk_in" && (
            <div className="space-y-2">
              <Label htmlFor="variant_id">Varian Kamar *</Label>
              {getFilteredVariants.length > 0 ? (
                <>
                  <Select
                    value={formData.variant_id}
                    onValueChange={(value) => handleVariantChange(value)}
                    required
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Pilih varian" />
                    </SelectTrigger>
                    <SelectContent className="bg-popover z-50">
                      {variantSelectOptions.map((variant) => {
                        const durationType = variant.booking_duration_type || "hours";
                        const durationValue = variant.booking_duration_value || variant.duration || 1;
                        const durationLabel = durationType === "months" ? `${durationValue} bulan` :
                                             durationType === "weeks" ? `${durationValue} minggu` :
                                             durationType === "days" ? `${durationValue} hari` :
                                             `${durationValue} jam`;
                        
                        return (
                          <SelectItem key={variant.id} value={variant.id}>
                            {variant.variant_name} - Rp {variant.price.toLocaleString('id-ID')} ({durationLabel})
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                  <p className="text-sm text-muted-foreground">
                    {roomVariants.length !== getFilteredVariants.length && (
                      <span className="text-amber-600">
                        {roomVariants.length - getFilteredVariants.length} varian tidak ditampilkan (tidak tersedia di hari ini). 
                      </span>
                    )}
                    Wajib memilih varian untuk mengisi harga otomatis
                  </p>
                  {(() => {
                    const selectedRoom = rooms.find(r => r.id === formData.room_id);
                    if (!selectedRoom?.dynamic_variant_price || !formData.variant_id) return null;
                    const selectedVariant = roomVariants.find(v => v.id === formData.variant_id);
                    return (
                      <div className="space-y-1 rounded-md border border-dashed p-3 bg-muted/30">
                        <Label htmlFor="variant_price_override" className="text-sm">
                          Harga Varian (Dinamis)
                        </Label>
                        <div className="flex items-center gap-2">
                          <span className="text-sm text-muted-foreground">Rp</span>
                          <Input
                            id="variant_price_override"
                            inputMode="numeric"
                            value={formData.variant_price_override}
                            onChange={(e) =>
                              setFormData({
                                ...formData,
                                variant_price_override: formatPrice(e.target.value),
                              })
                            }
                            placeholder={selectedVariant ? selectedVariant.price.toLocaleString('id-ID') : "0"}
                          />
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Harga ini hanya berlaku untuk booking ini. Harga varian default tidak diubah.
                        </p>
                      </div>
                    );
                  })()}
                </>
              ) : roomVariants.length > 0 ? (
                <div className="text-sm text-amber-600 p-3 bg-amber-50 rounded-md border border-amber-200">
                  Tidak ada varian yang tersedia untuk hari ini. Varian kamar ini hanya tersedia di hari-hari tertentu.
                </div>
              ) : (
                <div className="text-sm text-red-500 p-3 bg-red-50 rounded-md border border-red-200">
                  Belum ada varian untuk kamar ini. Silakan tambahkan varian kamar terlebih dahulu di menu Pengaturan.
                </div>
              )}
            </div>
          )}

          {isMultiRoom && (
            <div className="space-y-3 rounded-md border p-3">
              <div className="flex items-center justify-between">
                <Label>Kamar 1</Label>
                <Button type="button" variant="outline" size="sm" onClick={addAnotherRoom} className="h-8 gap-1">
                  <Plus className="h-4 w-4" /> Tambah Kamar
                </Button>
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                <Select
                  value={formData.room_id}
                  onValueChange={(roomId) => {
                    setFormData({ ...formData, room_id: roomId, variant_id: "" });
                    setPrimaryRoomPrice("");
                  }}
                >
                  <SelectTrigger><SelectValue placeholder="Pilih kamar" /></SelectTrigger>
                  <SelectContent className="bg-popover z-50">
                    {rooms.filter((candidate) => candidate.id === formData.room_id || !additionalRooms.some((selected) => selected.room_id === candidate.id)).map((candidate) => (
                      <SelectItem key={candidate.id} value={candidate.id}>{candidate.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {formData.booking_type === "walk_in" ? (
                  <Select value={formData.variant_id} onValueChange={handleVariantChange}>
                    <SelectTrigger><SelectValue placeholder="Pilih varian" /></SelectTrigger>
                    <SelectContent className="bg-popover z-50">
                      {variantSelectOptions.map((variant) => (
                        <SelectItem key={variant.id} value={variant.id}>{variant.variant_name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : <div />}
                <Input
                  id="primary_room_price"
                  inputMode="numeric"
                  value={primaryRoomPrice}
                  onChange={(event) => setPrimaryRoomPrice(formatPrice(event.target.value))}
                  placeholder="Harga kamar"
                  readOnly={formData.booking_type === "ota"}
                  required
                />
              </div>
              {additionalRooms.map((room, index) => {
                const variants = filterVariantsForDate(additionalRoomVariants[room.key] || []);
                return (
                  <div key={room.key} className="space-y-3 border-t pt-3">
                    <div className="flex items-center justify-between">
                      <Label>Kamar {index + 2}</Label>
                      <Button type="button" variant="ghost" size="icon" onClick={() => removeAdditionalRoom(room.key)} aria-label={`Hapus kamar ${index + 2}`}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                    <div className="grid gap-3 md:grid-cols-3">
                      <Select
                        value={room.room_id}
                        onValueChange={(roomId) => {
                          updateAdditionalRoom(room.key, {
                            room_id: roomId,
                            variant_id: "",
                            price: formData.booking_type === "ota" ? room.price : "",
                          });
                          void fetchAdditionalRoomVariants(room.key, roomId);
                        }}
                      >
                        <SelectTrigger><SelectValue placeholder="Pilih kamar" /></SelectTrigger>
                        <SelectContent className="bg-popover z-50">
                          {rooms.filter((candidate) => candidate.id === room.room_id || (candidate.id !== formData.room_id && !additionalRooms.some((selected) => selected.key !== room.key && selected.room_id === candidate.id))).map((candidate) => (
                            <SelectItem key={candidate.id} value={candidate.id}>{candidate.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {formData.booking_type === "walk_in" ? (
                        <Select
                          value={room.variant_id}
                          onValueChange={(variantId) => {
                            const variant = variants.find((item) => item.id === variantId);
                            updateAdditionalRoom(room.key, {
                              variant_id: variantId,
                              price: variant ? formatPrice(String(variant.price)) : "",
                            });
                          }}
                          disabled={!room.room_id}
                        >
                          <SelectTrigger><SelectValue placeholder="Pilih varian" /></SelectTrigger>
                          <SelectContent className="bg-popover z-50">
                            {variants.map((variant) => (
                              <SelectItem key={variant.id} value={variant.id}>{variant.variant_name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : <div />}
                      <Input
                        inputMode="numeric"
                        value={room.price}
                        onChange={(event) => updateAdditionalRoom(room.key, { price: formatPrice(event.target.value) })}
                        placeholder="Harga kamar"
                        disabled={!room.room_id}
                        readOnly={formData.booking_type === "ota"}
                        required
                      />
                    </div>
                  </div>
                );
              })}
              <p className="text-xs text-muted-foreground">
                {formData.booking_type === "ota"
                  ? "Total bayar OTA dibagi rata otomatis ke semua kamar."
                  : "Tanggal, pelanggan, metode pembayaran, dan bukti bayar berlaku untuk semua kamar."}
              </p>
            </div>
          )}

          {/* OTA Booking ID and Source */}
          {formData.booking_type === "ota" && (
            <>
              <div className="space-y-2">
                <Label htmlFor="ota_booking_id">ID Booking OTA *</Label>
                <Input
                  id="ota_booking_id"
                  value={formData.ota_booking_id}
                  onChange={(e) => setFormData({ ...formData, ota_booking_id: e.target.value })}
                  placeholder="Masukkan ID booking dari OTA"
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="ota_source">Sumber OTA *</Label>
                <Select
                  value={formData.ota_source}
                  onValueChange={(value) => {
                    if (!value) return;
                    setFormData({ ...formData, ota_source: value });
                  }}
                  required
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Pilih sumber OTA" />
                  </SelectTrigger>
                  <SelectContent className="bg-popover z-50">
                    {[...new Set([...otaSources.map((s) => s.name), ...(formData.ota_source ? [formData.ota_source] : [])])].length === 0 ? (
                      <div className="p-2 text-sm text-muted-foreground">
                        Belum ada sumber OTA. Tambahkan di Pengaturan &gt; Kamar.
                      </div>
                    ) : (
                      [...new Set([...otaSources.map((s) => s.name), ...(formData.ota_source ? [formData.ota_source] : [])])].map((source) => (
                        <SelectItem key={source} value={source}>
                          {source}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
              </div>
            </>
          )}

          {/* OTA Manual Price Input */}
          </div>

            <div className="lg:sticky lg:top-2">
              {!isFeatureEnabled("pos") ? (
                <div className="rounded-lg border bg-card">
                  <div className="px-3 py-2 border-b text-sm font-semibold">CRM Pelanggan</div>
                  <FeatureInactiveNotice
                    featureName="CRM Pelanggan (bagian dari Point of Sale)"
                    price={getFeatureInfo("pos").price}
                    description={getFeatureInfo("pos").description}
                  />
                </div>
              ) : (formData.phone || formData.customer_name) ? (
                <BookingCustomerCRMCard
                  storeId={currentStore?.id}
                  name={formData.customer_name}
                  phone={formData.phone}
                />
              ) : null}
            </div>
          </div>
          {formData.room_id && formData.booking_type === "ota" && !isMultiRoom && (
            <div className="space-y-2">
              <Label htmlFor="ota_price">Harga (Input Manual) *</Label>
              <Input
                id="ota_price"
                value={formData.price}
                onChange={(e) => handlePriceChange(e.target.value)}
                placeholder="Masukkan harga"
                required
              />
              <p className="text-sm text-muted-foreground">
                Masukkan harga booking dari OTA secara manual
              </p>
            </div>
          )}

          {/* Check-In/Check-Out for PMS Mode OR Start/End Time for regular mode */}
          {isPMSMode ? (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Check In</Label>
                <Popover open={checkInOpen} onOpenChange={setCheckInOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      className={cn(
                        "w-full justify-start text-left font-normal",
                        !checkInDate && "text-muted-foreground"
                      )}
                    >
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {checkInDate ? format(checkInDate, "dd MMM yyyy", { locale: idLocale }) : <span>Pilih tanggal</span>}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar
                      mode="single"
                      selected={checkInDate}
                      month={checkInMonth}
                      onMonthChange={setCheckInMonth}
                      onSelect={(date) => {
                        // User explicitly changed check-in date - allow price auto-fill
                        if (!isLoadingEditDataRef.current) {
                          isPriceProtectedRef.current = false;
                        }
                        setCheckInDate(date);
                        const selectedAnotherMonth = Boolean(date && (
                          date.getMonth() !== checkInMonth.getMonth() ||
                          date.getFullYear() !== checkInMonth.getFullYear()
                        ));
                        if (date) setCheckInMonth(date);
                        // Auto-set checkout to next day if not set or if before check-in
                        if (date && (!checkOutDate || checkOutDate <= date)) {
                          const nextDay = addDays(date, 1);
                          setCheckOutDate(nextDay);
                          setCheckOutMonth(nextDay);
                        }
                        if (!selectedAnotherMonth) setCheckInOpen(false);
                      }}
                      initialFocus
                      className="p-3 pointer-events-auto"
                    />
                  </PopoverContent>
                </Popover>
              </div>

              <div className="space-y-2">
                <Label>Check Out</Label>
                <Popover open={checkOutOpen} onOpenChange={setCheckOutOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      className={cn(
                        "w-full justify-start text-left font-normal",
                        !checkOutDate && "text-muted-foreground"
                      )}
                    >
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {checkOutDate ? format(checkOutDate, "dd MMM yyyy", { locale: idLocale }) : <span>Pilih tanggal</span>}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar
                      mode="single"
                      selected={checkOutDate}
                      month={checkOutMonth}
                      onMonthChange={setCheckOutMonth}
                      onSelect={(date) => {
                        // User explicitly changed check-out date - allow price auto-fill
                        if (!isLoadingEditDataRef.current) {
                          isPriceProtectedRef.current = false;
                        }
                        setCheckOutDate(date);
                        const selectedAnotherMonth = Boolean(date && (
                          date.getMonth() !== checkOutMonth.getMonth() ||
                          date.getFullYear() !== checkOutMonth.getFullYear()
                        ));
                        if (date) setCheckOutMonth(date);
                        if (!selectedAnotherMonth) setCheckOutOpen(false);
                      }}
                      disabled={(date) => checkInDate ? date <= checkInDate : false}
                      initialFocus
                      className="p-3 pointer-events-auto"
                    />
                  </PopoverContent>
                </Popover>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="start_time">Jam Mulai</Label>
                <Select
                  value={formData.start_time}
                  onValueChange={(value) => {
                    setFormData({ ...formData, start_time: value });
                  }}
                  required
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Pilih jam mulai" />
                  </SelectTrigger>
                  <SelectContent className="bg-popover z-50 max-h-[200px]">
                    {(scheduleTimes ?? Array.from({ length: 20 }, (_, i) => {
                      const hour = i + 9;
                      const displayHour = hour >= 24 ? hour - 24 : hour;
                      return `${displayHour.toString().padStart(2, "0")}:00`;
                    })).slice(0, -1).map((timeValue, i) => (
                      <SelectItem key={`start-${i}-${timeValue}`} value={timeValue}>
                        {timeValue}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="end_time">Jam Selesai</Label>
                <Select
                  value={formData.end_time}
                  onValueChange={(value) =>
                    setFormData({ ...formData, end_time: value })
                  }
                  required
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Pilih jam selesai" />
                  </SelectTrigger>
                  <SelectContent className="bg-popover z-50 max-h-[200px]">
                    {(scheduleTimes ?? Array.from({ length: 21 }, (_, i) => {
                      const hour = i + 10;
                      const displayHour = hour >= 24 ? hour - 24 : hour;
                      return `${displayHour.toString().padStart(2, "0")}:00`;
                    })).slice(1).map((timeValue, i) => (
                      <SelectItem key={`end-${i}-${timeValue}`} value={timeValue}>
                        {timeValue}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

            </div>
          )}

          {/* Product Selection */}
          <div className="space-y-2">
            <Label>Tambah Produk (Opsional)</Label>
            <div className="flex items-end gap-2">
              <div className="relative flex-1 min-w-0">
                <Label htmlFor="product_name" className="text-xs">Nama Produk</Label>
                <Input
                  id="product_name"
                  value={productName}
                  onChange={(e) => handleProductNameChange(e.target.value)}
                  onFocus={() => setShowProductSuggestions(productName.length > 0)}
                  onBlur={() => setTimeout(() => setShowProductSuggestions(false), 200)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddProduct();
                    }
                  }}
                  placeholder="Pilih atau ketik nama produk"
                />
                {showProductSuggestions && products.filter(p => p.name.toLowerCase().includes(productName.toLowerCase())).length > 0 && (
                  <div className="absolute z-50 w-full mt-1 bg-popover border rounded-lg shadow-lg max-h-48 overflow-y-auto">
                    {products.filter(p => p.name.toLowerCase().includes(productName.toLowerCase())).slice(0, 5).map((product) => (
                      <div
                        key={product.id}
                        className="px-3 py-2 hover:bg-accent cursor-pointer"
                        onMouseDown={() => selectProduct(product)}
                      >
                        <div className="font-medium">{product.name}</div>
                        <div className="text-sm text-muted-foreground">Rp {product.price.toLocaleString('id-ID')}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="w-20">
                <Label htmlFor="product_qty" className="text-xs">Qty</Label>
                <Input
                  id="product_qty"
                  type="number"
                  value={productQuantity}
                  onChange={(e) => setProductQuantity(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddProduct();
                    }
                  }}
                  placeholder="1"
                  min="1"
                />
              </div>
              <div className="w-32">
                <Label htmlFor="product_price" className="text-xs">Harga</Label>
                <Input
                  id="product_price"
                  value={productPrice}
                  onChange={(e) => setProductPrice(formatPrice(e.target.value))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddProduct();
                    }
                  }}
                  placeholder="25000"
                />
              </div>
              <Button type="button" onClick={handleAddProduct}>
                Tambah
              </Button>
            </div>

            {selectedProducts.length > 0 && (
              <div className="border rounded-lg p-3 space-y-2 mt-2">
                {selectedProducts.map((product) => (
                  <div key={product.product_id} className="flex justify-between items-center text-sm">
                    <div className="flex-1">
                      <span className="font-medium">{product.name}</span>
                      <span className="text-muted-foreground"> x{product.quantity}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span>Rp {product.subtotal.toLocaleString('id-ID')}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRemoveProduct(product.product_id)}
                        className="h-6 w-6 p-0"
                      >
                        ✕
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Discount Section */}
          <div className="space-y-2">
            <div className="flex items-center space-x-2">
              <Checkbox
                id="has_discount"
                checked={formData.has_discount}
                onCheckedChange={(checked) => {
                  isPriceProtectedRef.current = false;
                  setFormData({ 
                    ...formData, 
                    has_discount: checked as boolean,
                    discount_value: checked ? formData.discount_value : ""
                  });
                }}
              />
              <Label
                htmlFor="has_discount"
                className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
              >
                Tambah Diskon
              </Label>
            </div>

            {formData.has_discount && (
              <div className="space-y-2 pl-6">
                <div>
                  <Label htmlFor="discount_applies_to" className="text-xs">Diskon Untuk</Label>
                  <Select
                    value={formData.discount_applies_to}
                    onValueChange={(value: "variant" | "product") => 
                      setFormData({ ...formData, discount_applies_to: value })
                    }
                  >
                    <SelectTrigger id="discount_applies_to">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-popover z-50">
                      <SelectItem value="variant">Varian Ruangan</SelectItem>
                      <SelectItem value="product">Produk</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label htmlFor="discount_type" className="text-xs">Tipe Diskon</Label>
                    <Select
                      value={formData.discount_type}
                      onValueChange={(value: "percentage" | "amount") => 
                        setFormData({ ...formData, discount_type: value })
                      }
                    >
                      <SelectTrigger id="discount_type">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-popover z-50">
                        <SelectItem value="percentage">Persentase (%)</SelectItem>
                        <SelectItem value="amount">Rupiah (Rp)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="discount_value" className="text-xs">
                      {formData.discount_type === "percentage" ? "Persentase" : "Jumlah"}
                    </Label>
                    {formData.discount_type === "percentage" ? (
                      <Input
                        id="discount_value"
                        type="number"
                        value={formData.discount_value}
                        onChange={(e) => setFormData({ ...formData, discount_value: e.target.value })}
                        placeholder="10"
                        min="0"
                        max="100"
                      />
                    ) : (
                      <Input
                        id="discount_value"
                        inputMode="numeric"
                        value={formData.discount_value ? new Intl.NumberFormat("id-ID").format(Number(String(formData.discount_value).replace(/[^\d]/g, "")) || 0) : ""}
                        onChange={(e) => {
                          const raw = e.target.value.replace(/[^\d]/g, "");
                          setFormData({ ...formData, discount_value: raw });
                        }}
                        placeholder="50.000"
                        className="tabular-nums"
                      />
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {(duration > 0 || formData.booking_type === "ota") && (
            <div className="booking-billing border rounded-lg p-4 space-y-3 bg-card">
              <h3 className="font-semibold text-base border-b pb-2">Billing / Nota</h3>
              
              <div className="space-y-2 text-sm">
                {/* OTA Info */}
                {formData.booking_type === "ota" && (
                  <>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Tipe:</span>
                      <span className="font-medium text-blue-600">OTA</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">{isPMSMode ? "Total Malam:" : "Total Jam:"}</span>
                      <span className="font-medium">{isPMSMode ? `${finalDuration} malam` : `${duration > 0 ? duration.toFixed(1) : '-'} jam`}</span>
                    </div>
                  </>
                )}

                {/* Walk-in Variant Info */}
                {!isGroupEdit && !isMultiRoom && formData.booking_type === "walk_in" && formData.variant_id && roomVariants.length > 0 && (() => {
                  const selectedVariant = roomVariants.find(v => v.id === formData.variant_id);
                  const isMonthlyVariant = selectedVariant?.booking_duration_type === "months";
                  const selectedRoom = rooms.find(r => r.id === formData.room_id);
                  const isDynamic = !!selectedRoom?.dynamic_variant_price;
                  const overrideRaw = parseFloat((formData.variant_price_override || "").replace(/\./g, ''));
                  const hasOverride = isDynamic && !isNaN(overrideRaw) && overrideRaw >= 0;
                  const displayPrice = hasOverride ? overrideRaw : (selectedVariant?.price || 0);
                  const priceLabel = isMonthlyVariant ? "Harga per bulan:" : isPMSMode ? "Harga per malam:" : "Harga per jam:";

                  return (
                    <>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Mode:</span>
                        <span className="font-medium">
                          {selectedVariant?.variant_name || '-'}
                        </span>
                      </div>
                      {isDynamic ? (
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Harga Dinamis:</span>
                          <span className="font-medium">
                            Rp {displayPrice.toLocaleString('id-ID')}
                          </span>
                        </div>
                      ) : (
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">{priceLabel}</span>
                          <span className="font-medium">
                            Rp {(selectedVariant?.price || 0).toLocaleString('id-ID')}
                          </span>
                        </div>
                      )}
                      {/* Show duration info */}
                      {isMonthlyVariant ? (
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Durasi:</span>
                          <span className="font-medium">
                            {selectedVariant?.booking_duration_value || 1} bulan ({finalDuration} malam)
                          </span>
                        </div>
                      ) : (
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">{isPMSMode ? "Total Malam:" : "Total Jam:"}</span>
                          <span className="font-medium">{isPMSMode ? `${finalDuration} malam` : `${duration.toFixed(1)} jam`}</span>
                        </div>
                      )}
                    </>
                  );
                })()}

                {isGroupEdit && <div className="space-y-2">{activeGroupRooms().map((room, index) => (
                  <div key={room.id} className="flex justify-between gap-4">
                    <span className="text-muted-foreground">Kamar {index + 1} · {room.rooms?.name} · Rp {Number(room.variant_price_override ?? room.room_variants?.price ?? 0).toLocaleString("id-ID")} × {room.duration} malam</span>
                    <span className="font-medium tabular-nums">Rp {billingRoomTotal(room).toLocaleString("id-ID")}</span>
                  </div>
                ))}</div>}
                {isMultiRoom && (
                  <div className="space-y-2">
                    {[
                      { key: "primary", room_id: formData.room_id, price: primaryRoomPrice },
                      ...additionalRooms,
                    ].map((room, index) => {
                      const variantId = "variant_id" in room ? room.variant_id : formData.variant_id;
                      const roomTotal = calculateEnteredRoomTotal(room.price, variantId);
                      const selectedVariant = [...roomVariants, ...Object.values(additionalRoomVariants).flat()].find((variant) => variant.id === variantId);
                      const isMonthly = selectedVariant?.booking_duration_type === "months";
                      const multiplier = isPMSMode ? finalDuration : Math.max(1, duration);
                      return (
                      <div key={room.key} className="flex justify-between gap-4">
                        <span className="text-muted-foreground">
                          Kamar {index + 1} · {rooms.find((item) => item.id === room.room_id)?.name || "Belum dipilih"}
                          {!isMonthly && ` · Rp ${(formData.booking_type === "ota" && multiplier > 0 ? Math.round(numericPrice(room.price) / multiplier) : numericPrice(room.price)).toLocaleString("id-ID")} × ${multiplier} ${isPMSMode ? "malam" : "jam"}`}
                        </span>
                        <span className="font-medium tabular-nums">
                          Rp {roomTotal.toLocaleString("id-ID")}
                        </span>
                      </div>
                    )})}
                  </div>
                )}

                {selectedProducts.length > 0 && (
                  <>
                    <div className="border-t pt-2 mt-2">
                      <div className="font-medium mb-2">Produk:</div>
                      {selectedProducts.map((product) => (
                        <div key={product.product_id} className="flex justify-between text-sm mb-1">
                          <span className="text-muted-foreground">
                            {product.name} x{product.quantity}
                          </span>
                          <span className="font-medium">
                            Rp {product.subtotal.toLocaleString('id-ID')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
                 
                <div className="border-t pt-2 mt-2">
                  <div className="flex justify-between items-center">
                    <span className="font-semibold">{formData.booking_type === "ota" ? "Harga OTA:" : "Subtotal Kamar:"}</span>
                    <span className="font-bold text-primary">
                      Rp {(isGroupEdit ? groupRoomSubtotal() : isMultiRoom
                        ? calculateEnteredRoomTotal(primaryRoomPrice, formData.variant_id)
                          + additionalRooms.reduce((sum, room) => sum + calculateEnteredRoomTotal(room.price, room.variant_id), 0)
                        : calculateRoomSubtotal()).toLocaleString('id-ID')}
                    </span>
                  </div>
                  {selectedProducts.length > 0 && (
                    <div className="flex justify-between items-center mt-1">
                      <span className="font-semibold">Subtotal Produk:</span>
                      <span className="font-bold text-primary">
                        Rp {calculateProductsTotal().toLocaleString('id-ID')}
                      </span>
                    </div>
                  )}
                  
                  {formData.has_discount && formData.discount_value && (
                    <div className="flex justify-between items-center mt-1 text-red-600">
                      <span className="font-semibold">
                        Diskon ({formData.discount_type === "percentage" ? `${formData.discount_value}%` : `Rp ${parseFloat(formData.discount_value).toLocaleString('id-ID')}`}):
                      </span>
                      <span className="font-bold">
                        - Rp {calculateDiscount().toLocaleString('id-ID')}
                      </span>
                    </div>
                  )}
                  
                  <div className="flex justify-between items-center mt-2 pt-2 border-t">
                    <span className="font-bold text-base">TOTAL KESELURUHAN:</span>
                    <span className="font-bold text-xl text-primary">
                      Rp {calculateGrandTotal().toLocaleString('id-ID')}
                    </span>
                  </div>

                  {/* Keep this area at a stable height so typing below it never shifts the form. */}
                  <div className={`border-t pt-2 mt-2 ${formData.dual_payment ? "min-h-[116px]" : "min-h-[76px]"}`}>
                    <div className={formData.price || formData.price_2 ? "" : "invisible"}>
                      <div className="flex justify-between items-center">
                        <span className="font-semibold">Total Bayar:</span>
                        <span className="font-semibold text-base">
                          Rp {(parseFloat(formData.price.replace(/\./g, '')) || 0).toLocaleString('id-ID')}
                        </span>
                      </div>
                      {formData.dual_payment && (
                        <div className={formData.price_2 ? "" : "invisible"}>
                          <div className="flex justify-between items-center mt-1">
                            <span className="font-semibold">Total Bayar 2:</span>
                            <span className="font-semibold text-base">
                              Rp {(parseFloat(formData.price_2.replace(/\./g, '')) || 0).toLocaleString('id-ID')}
                            </span>
                          </div>
                          <div className="flex justify-between items-center mt-1 pt-1 border-t">
                            <span className="font-bold">Total Dibayar:</span>
                            <span className="font-bold text-base">
                              Rp {((parseFloat(formData.price.replace(/\./g, '')) || 0) + (parseFloat(formData.price_2.replace(/\./g, '')) || 0)).toLocaleString('id-ID')}
                            </span>
                          </div>
                        </div>
                      )}

                      {/* Payment Difference in Billing */}
                      {(() => {
                        const paymentDiff = calculatePaymentDifference();
                        return (
                          <div className={`flex justify-between items-center mt-2 pt-2 border-t ${paymentDiff.isDifferent ? (paymentDiff.isOverpayment ? 'text-green-600' : 'text-yellow-600') : 'invisible'}`}>
                            <span className="font-bold">
                              {paymentDiff.isOverpayment ? "Kelebihan Bayar:" : "Kekurangan Bayar:"}
                            </span>
                            <span className="font-bold text-base">
                              Rp {Math.abs(paymentDiff.difference).toLocaleString('id-ID')}
                            </span>
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                </div>
                
                <div className="border-t pt-2 mt-2 hidden">
                  <div className="flex justify-between items-center">
                    <span className="font-semibold">Total Harga:</span>
                    <span className="font-bold text-lg text-primary">
                      Rp {formData.price ? parsePrice(formData.price).replace(/\B(?=(\d{3})+(?!\d))/g, '.') : '0'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="payment_method">Metode Pembayaran *</Label>
            <Select
              value={formData.payment_method}
              onValueChange={(value) => {
                if (!value) return;
                setFormData({ ...formData, payment_method: value });
                if (value === "QRIS DOKU" && !editingBooking) {
                  if (formData.customer_name.trim() && formData.room_id && (formData.variant_id || formData.booking_type === "ota")) {
                    void handleSubmit({ preventDefault: () => {} }, value);
                  }
                }
              }}
              required
            >
              <SelectTrigger id="payment_method">
                <SelectValue placeholder="Pilih metode pembayaran" />
              </SelectTrigger>
              <SelectContent className="bg-popover z-50">
                {paymentMethodSelectOptions.map(method => (
                  <SelectItem key={method} value={method}>{method}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Payment Proof Upload */}
          {formData.payment_method !== "QRIS DOKU" && <PaymentProofUpload
            value={paymentProofUrl}
            onChange={setPaymentProofUrl}
            required={bookingPaymentProofRequired(formData.payment_method, numericPrice(formData.price))}
            disabled={loading}
            label={`${formData.dual_payment ? "Bukti Bayar Pertama" : "Bukti Bayar"}${bookingPaymentProofRequired(formData.payment_method, numericPrice(formData.price)) ? "" : " (Opsional)"}`}
          />}
          {formData.payment_method === "QRIS DOKU" && !(editingBooking && (isGroupEdit ? billingOwner(groupRooms)?.reference_no : editingBooking.reference_no)?.startsWith("ANKA-")) && currentStore && <BookingDokuInline storeId={currentStore.id}
            whatsappCustomer={{ phone: formData.phone, name: formData.customer_name, bid: displayedBid, storeName: currentStore.name, checkIn: whatsappStay.checkIn, checkOut: whatsappStay.checkOut, withTime: whatsappStay.withTime }}
            amount={numericPrice(formData.price)} bookingId={editingBooking?.id ? ((isGroupEdit ? billingOwner(groupRooms)?.id : null) || editingBooking.id) : qrisBookingId} preparing={loading}
            onReceived={async (receipt) => {
              const { invoiceNumber, amount } = receipt;
              setConfirmedQrisReceipt(receipt);
              setFormData(previous => ({ ...previous, reference_no: invoiceNumber, price: formatPrice(String(amount)) }));
            }}
            onComplete={() => { window.dispatchEvent(new CustomEvent("booking-changed")); onClose(); }}
            onPrepare={async () => { await handleSubmit({ preventDefault: () => {} }); }} />}

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="price">Total Bayar {formData.dual_payment ? "Pertama *" : ""}</Label>
              <Input
                id="price"
                type="text"
                inputMode="numeric"
                value={focusedPriceInput ? priceInputDraft : formData.price}
                onChange={(e) => handleSyncedPriceInput(e.currentTarget)}
                onFocus={(event) => {
                  setPriceInputDraft(formatPrice(event.currentTarget.value));
                  setFocusedPriceInput("payment");
                }}
                onBlur={() => {
                  handlePriceChange(priceInputDraft);
                  setFocusedPriceInput(null);
                }}
                placeholder={formData.dual_payment ? "Masukkan nilai pembayaran pertama" : "Masukan total bayar"}
                required
                className="font-semibold tabular-nums"
              />
              {formData.dual_payment && (
                <p className="text-xs text-muted-foreground">
                  Masukkan nilai pembayaran pertama (misal: setengah dari total keseluruhan)
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="reference_no">No. Reff</Label>
              <Input
                id="reference_no"
                value={formData.reference_no}
                readOnly={formData.payment_method === "QRIS DOKU"}
                onChange={(e) =>
                  setFormData({ ...formData, reference_no: e.target.value })
                }
                placeholder="Nomor referensi (opsional)"
              />
            </div>
          </div>

          {!isMultiRoom && <div className="flex items-center space-x-2">
            <Checkbox
              id="dual_payment"
              checked={formData.dual_payment}
              onCheckedChange={(checked) => {
                if (checked) {
                  // Keep the first payment value; only prepare the second payment field
                  setFormData({ 
                    ...formData, 
                    dual_payment: true,
                  });
                  setIsPrice2ManuallyEdited(false);
                  toast.info("Masukkan nilai pembayaran pertama dan kedua yang terpisah");
                } else {
                  // When disabling dual payment, set price back to grand total
                  const grandTotal = calculateGrandTotal();
                  setFormData({ 
                    ...formData, 
                    dual_payment: false,
                    price: grandTotal.toLocaleString('id-ID'),
                    price_2: "",
                    payment_method_2: "",
                    reference_no_2: ""
                  });
                  setIsPrice2ManuallyEdited(false);
                }
              }}
            />
            <Label
              htmlFor="dual_payment"
              className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
            >
              Dual Payment
            </Label>
          </div>}

          {formData.dual_payment && !isMultiRoom && (
            <>
              <div className="space-y-2">
                <Label htmlFor="payment_method_2">Metode Pembayaran Kedua *</Label>
                <Select
                  value={formData.payment_method_2}
                  onValueChange={(value) => {
                    if (!value) return;
                    setFormData({ ...formData, payment_method_2: value });
                  }}
                  required={formData.dual_payment}
                >
                  <SelectTrigger id="payment_method_2">
                    <SelectValue placeholder="Pilih metode pembayaran kedua *" />
                  </SelectTrigger>
                  <SelectContent className="bg-popover z-50">
                    {paymentMethodSelectOptions.map(method => (
                      <SelectItem key={method} value={method}>{method}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="price_2">Total Bayar Kedua *</Label>
                  <Input
                    id="price_2"
                    type="text"
                    value={formData.price_2}
                    onChange={(e) => {
                      const value = e.target.value;
                      handlePrice2Change(value);
                    }}
                    placeholder="Masukkan nilai pembayaran kedua"
                    required={formData.dual_payment}
                  />
                  <p className="text-xs text-muted-foreground">
                    Masukkan nilai pembayaran kedua (sisanya dari total keseluruhan)
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="reference_no_2">No. Reff Kedua</Label>
                  <Input
                    id="reference_no_2"
                    value={formData.reference_no_2}
                    readOnly={formData.payment_method_2 === "QRIS DOKU"}
                    onChange={(e) =>
                      setFormData({ ...formData, reference_no_2: e.target.value })
                    }
                    placeholder="Nomor referensi kedua (opsional)"
                  />
                </div>
              </div>

              {/* Payment Proof Upload for second payment */}
              {formData.payment_method_2 === "QRIS DOKU" && currentStore ? !(editingBooking && (isGroupEdit ? billingOwner(groupRooms)?.reference_no_2 : editingBooking.reference_no_2)?.startsWith("ANKA-")) && <BookingDokuInline
                storeId={currentStore.id}
                whatsappCustomer={{ phone: formData.phone, name: formData.customer_name, bid: displayedBid, storeName: currentStore.name, checkIn: whatsappStay.checkIn, checkOut: whatsappStay.checkOut, withTime: whatsappStay.withTime }}
                bookingId={editingBooking?.id ? Number((isGroupEdit ? billingOwner(groupRooms)?.price : editingBooking.price) || 0) > 0 ? ((isGroupEdit ? billingOwner(groupRooms)?.id : null) || editingBooking.id) : null : formData.reference_no?.startsWith("ANKA-") ? qrisBookingId : null}
                amount={numericPrice(formData.price_2)} preparing={loading}
                onPrepare={async () => { toast.info("Selesaikan pembayaran pertama sebelum membuat QRIS kedua."); }}
                onReceived={async ({ invoiceNumber }) => {
                  const bookingId = (isGroupEdit ? billingOwner(groupRooms)?.id : null) || editingBooking?.id || qrisBookingId;
                  if (!bookingId) return;
                  const fresh = await fetchGroupBilling({ id: bookingId, store_id: currentStore.id, booking_group_id: editingBooking?.booking_group_id || savedBookingGroupRef.current });
                  setFormData(previous => ({ ...previous, dual_payment: true, price: formatPrice(String(fresh.totals.paid1)), price_2: formatPrice(String(fresh.totals.paid2)), reference_no_2: invoiceNumber }));
                }}
                onComplete={() => { window.dispatchEvent(new CustomEvent("booking-changed")); onClose(); }}
              /> : <div>
                <PaymentProofUpload
                  value={paymentProofUrl2}
                  onChange={setPaymentProofUrl2}
                  required={bookingPaymentProofRequired(formData.payment_method_2, numericPrice(formData.price_2))}
                  disabled={loading}
                  label={`Bukti Bayar Kedua${bookingPaymentProofRequired(formData.payment_method_2, numericPrice(formData.price_2)) ? "" : " (Opsional)"}`}
                />
              </div>}
            </>
          )}

          {/* Payment Difference Alert */}
          {(() => {
            const paymentDiff = calculatePaymentDifference();
              return (
                <Alert aria-hidden={!paymentDiff.isDifferent} className={cn("min-h-14", !paymentDiff.isDifferent && "invisible", paymentDiff.isOverpayment ? "border-green-500 bg-green-50" : "border-yellow-500 bg-yellow-50")}>
                  <div className="flex items-start gap-2">
                    {paymentDiff.isOverpayment ? (
                      <CheckCircle className="h-4 w-4 text-green-600 mt-0.5" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-yellow-600 mt-0.5" />
                    )}
                    <AlertDescription className={paymentDiff.isOverpayment ? "text-green-800" : "text-yellow-800"}>
                      <strong>
                        {paymentDiff.isOverpayment ? "Kelebihan Bayar: " : "Kekurangan Bayar: "}
                      </strong>
                      Rp {Math.abs(paymentDiff.difference).toLocaleString('id-ID')}
                    </AlertDescription>
                  </div>
                </Alert>
              );
          })()}


          {editingBooking && (
            <div className="space-y-2">
              <Label htmlFor="status">Status</Label>
              <Select
                value={formData.status}
                onValueChange={(value) => setFormData({ ...formData, status: value })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Pilih status" />
                </SelectTrigger>
                <SelectContent className="bg-popover z-50">
                  <SelectItem value="BO">BO (Booking)</SelectItem>
                  <SelectItem value="CI">CI (Check In)</SelectItem>
                  <SelectItem value="CO">CO (Check Out)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Deposit Section - Only for new bookings */}
          {!editingBooking && (
            <div className="space-y-3 border rounded-lg p-3 bg-muted/30">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Shield className="h-4 w-4 text-amber-600" />
                  <Label className="font-medium">Deposit (Opsional)</Label>
                </div>
                <Checkbox
                  id="enable_deposit"
                  checked={enableDeposit}
                  onCheckedChange={(checked) => setEnableDeposit(checked === true)}
                />
              </div>
              
              {enableDeposit && (
                <div className="space-y-3 pt-2 border-t">
                  {/* Deposit Type Selection */}
                  <div className="space-y-2">
                    <Label className="text-sm">Jenis Deposit</Label>
                    <RadioGroup
                      value={depositType}
                      onValueChange={(value) => setDepositType(value as "uang" | "identitas")}
                      className="grid grid-cols-2 gap-2"
                    >
                      <Label
                        htmlFor="deposit-type-uang"
                        className={`flex items-center gap-2 p-3 border rounded-lg cursor-pointer transition-all ${
                          depositType === "uang" 
                            ? "bg-primary/10 border-primary shadow-sm" 
                            : "hover:bg-muted border-border"
                        }`}
                      >
                        <RadioGroupItem value="uang" id="deposit-type-uang" />
                        <Banknote className="h-4 w-4 text-green-600" />
                        <span className="text-sm font-medium">Uang</span>
                      </Label>
                      <Label
                        htmlFor="deposit-type-identitas"
                        className={`flex items-center gap-2 p-3 border rounded-lg cursor-pointer transition-all ${
                          depositType === "identitas" 
                            ? "bg-primary/10 border-primary shadow-sm" 
                            : "hover:bg-muted border-border"
                        }`}
                      >
                        <RadioGroupItem value="identitas" id="deposit-type-identitas" />
                        <CreditCard className="h-4 w-4 text-blue-600" />
                        <span className="text-sm font-medium">Identitas</span>
                      </Label>
                    </RadioGroup>
                  </div>

                  {/* Money Deposit Fields */}
                  {depositType === "uang" && (
                    <div className="space-y-2">
                      <Label htmlFor="deposit-amount">Nominal Deposit (Rp)</Label>
                      <Input
                        id="deposit-amount"
                        placeholder="Contoh: 100.000"
                        value={depositAmount}
                        onChange={(e) => {
                          const number = e.target.value.replace(/\D/g, "");
                          const formatted = number.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
                          setDepositAmount(formatted);
                        }}
                        className="font-medium"
                      />
                    </div>
                  )}

                  {/* Identity Deposit Fields */}
                  {depositType === "identitas" && (
                    <div className="space-y-2">
                      <Label>Jenis Identitas</Label>
                      <RadioGroup
                        value={depositIdentityType}
                        onValueChange={setDepositIdentityType}
                        className="grid grid-cols-4 gap-2"
                      >
                        {["KTP", "SIM", "Paspor", "Lainnya"].map((type) => (
                          <Label
                            key={type}
                            htmlFor={`deposit-identity-${type}`}
                            className={`flex items-center justify-center gap-1 p-2 border rounded-lg cursor-pointer transition-colors text-center ${
                              depositIdentityType === type 
                                ? "bg-primary/10 border-primary" 
                                : "hover:bg-muted"
                            }`}
                          >
                            <RadioGroupItem value={type} id={`deposit-identity-${type}`} className="sr-only" />
                            <span className="text-xs font-medium">{type}</span>
                          </Label>
                        ))}
                      </RadioGroup>
                      <p className="text-xs text-muted-foreground">
                        Pemilik: <strong>{formData.customer_name || "-"}</strong>
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="note">Catatan</Label>
            <Textarea
              id="note"
              value={formData.note}
              onChange={(e) => setFormData({ ...formData, note: e.target.value })}
              rows={2}
              className="text-sm"
            />
          </div>

          <div className="flex gap-2 pt-4">
            {editingBooking && (
              <Button
                type="button"
                variant="destructive"
                onClick={() => setDeleteConfirmOpen(true)}
                disabled={loading || deleting}
                className="flex-1"
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Hapus
              </Button>
            )}
            <Button type="button" variant="outline" onClick={onClose} className="flex-1" disabled={deleting}>
              Batal
            </Button>
            <Button type="submit" disabled={loading || deleting || (Boolean(qrisBookingId) && !canFinishPreparedQris(qrisBookingId, confirmedQrisReceipt)) || (editingBooking && (!editDataLoaded || !isDirty))} className="flex-1">
              {loading && <AnkaLoadingIcon className="mr-2 h-4 w-4" />}
              {editingBooking ? "Simpan" : "Tambah"}
            </Button>
          </div>

          {editingBooking && (
            <div className="mt-4 rounded-lg border bg-muted/30 p-3">
              <div className="flex items-center gap-2 mb-2">
                <History className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm font-semibold">Riwayat Aktivitas</span>
              </div>
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {dokuPayments.map((payment) => (
                  <div key={payment.id} className="text-xs flex items-start gap-2 border-b pb-1.5">
                    <span className="inline-block min-w-[64px] px-1.5 py-0.5 rounded bg-secondary text-success text-[10px] font-bold text-center">DITERIMA</span>
                    <div className="flex-1 min-w-0">
                      <div className="font-medium">DOKU <span className="text-muted-foreground font-normal">({payment.channel || "QRIS"})</span></div>
                      <div className="text-muted-foreground text-[11px] break-words">Uang masuk Rp {new Intl.NumberFormat("id-ID").format(Number(payment.amount))} • {payment.invoice_number}</div>
                      <div className="text-muted-foreground text-[10px]">{formatDokuPaidAt(payment.paid_at)}</div>
                    </div>
                  </div>
                ))}
                {creatorName && (
                  <div className="text-xs flex items-start gap-2 border-b pb-1.5">
                    <span className="inline-block min-w-[64px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-bold text-center">DIBUAT</span>
                    <div className="flex-1">
                      <div className="font-medium">{creatorName}</div>
                      {editingBooking.created_at && (
                        <div className="text-muted-foreground text-[11px]">
                          {format(new Date(editingBooking.created_at), "d MMM yyyy, HH:mm", { locale: idLocale })}
                        </div>
                      )}
                    </div>
                  </div>
                )}
                {historyLogs.length === 0 && dokuPayments.length === 0 && !creatorName && (
                  <div className="text-xs text-muted-foreground italic">Belum ada riwayat tercatat.</div>
                )}
                {historyLogs.map((log) => {
                  const typeColor: Record<string, string> = {
                    created: 'bg-emerald-100 text-emerald-700',
                    updated: 'bg-blue-100 text-blue-700',
                    deleted: 'bg-red-100 text-red-700',
                    'check-in': 'bg-green-100 text-green-700',
                    'check-out': 'bg-orange-100 text-orange-700',
                    confirm: 'bg-purple-100 text-purple-700',
                  };
                  return (
                    <div key={log.id} className="text-xs flex items-start gap-2 border-b pb-1.5 last:border-b-0">
                      <span className={cn("inline-block min-w-[64px] px-1.5 py-0.5 rounded text-[10px] font-bold uppercase text-center", typeColor[log.action_type] || 'bg-gray-100 text-gray-700')}>
                        {log.action_type}
                      </span>
                      <div className="flex-1 min-w-0">
                        <div className="font-medium truncate">{log.user_name} <span className="text-muted-foreground font-normal">({log.user_role})</span></div>
                        <div className="text-muted-foreground text-[11px] break-words">{log.description}</div>
                        <div className="text-muted-foreground text-[10px]">
                          {format(new Date(log.created_at), "d MMM yyyy, HH:mm", { locale: idLocale })}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </form>

        <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Hapus Booking?</AlertDialogTitle>
              <AlertDialogDescription>
                Booking <strong>{editingBooking?.bid || editingBooking?.customer_name}</strong> akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deleting}>Batal</AlertDialogCancel>
              <AlertDialogAction
                disabled={deleting}
                onClick={async (e) => {
                  e.preventDefault();
                  if (!editingBooking?.id) return;
                  setDeleting(true);
                  try {
                    const { error } = await supabase.from('bookings').delete().eq('id', editingBooking.id);
                    if (error) throw error;
                    await logActivity({
                      actionType: 'deleted',
                      entityType: 'booking',
                      entityId: editingBooking.id,
                      description: `Menghapus booking ${editingBooking.bid || ''} (${editingBooking.customer_name})`,
                      storeId: currentStore?.id,
                    });
                    toast.success('Booking dihapus');
                    setDeleteConfirmOpen(false);
                    onClose();
                  } catch (err: any) {
                    toast.error(err?.message || 'Gagal menghapus booking');
                  } finally {
                    setDeleting(false);
                  }
                }}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {deleting && <AnkaLoadingIcon className="mr-2 h-4 w-4" />}
                Ya, Hapus
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <CustomerTypeManager
          open={typeManagerOpen}
          onOpenChange={setTypeManagerOpen}
          storeId={currentStore?.id}
          onChanged={() => {
            if (currentStore?.id) {
              fetchCustomerTypes(currentStore.id).then((rows) =>
                setCustomerTypes(rows.map((r) => ({ id: r.id, name: r.name }))),
              );
            }
          }}
        />
      </DialogContent>
      {roomRemovalDialog}
    </Dialog>
  );
}
