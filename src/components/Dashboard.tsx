import { lazyWithRetry } from "@/utils/lazyWithRetry";
import DashboardHousekeepingSound from "@/components/DashboardHousekeepingSound";
import { useEffect, useRef, useState, lazy, Suspense } from "react";
import { readCachedUser } from "@/utils/fastSession";
import { supabase } from "@/integrations/supabase/client";
import { User, Session } from "@supabase/supabase-js";
import { useNavigate, useSearchParams } from "@/lib/router-compat";
import { Button } from "@/components/ui/button";
import { LogOut, FileDown, UserCog, Calendar, History, Users, FileText, Settings, Package, Inbox, Shield, Receipt, ChevronDown, ChevronRight, PanelLeft, UserCircle, Phone, Mail, Lock, ShoppingCart, Boxes, Bed, Globe, Store as StoreIcon, QrCode, CreditCard, Search, Bell } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useIsMobile } from "@/hooks/use-mobile";
import { toast } from "sonner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarTrigger,
  SidebarHeader,
} from "@/components/ui/sidebar";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuLabel, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { useSidebar } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/PasswordInput";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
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
import StoreSelector from "./StoreSelector";
import DokuLogo from "./doku/DokuLogo";
import DashboardNotifications from "./DashboardNotifications";
import SubscriptionPayment from "./SubscriptionPayment";
import { useUserProfilesAccess } from '@/hooks/useUserProfilesAccess';
const UserProfiles = lazyWithRetry(() => import('./UserProfiles'));
const DokuDashboard = lazyWithRetry(() => import("./doku/DokuDashboard"));
const DateNavigation = lazyWithRetry(() => import("./DateNavigation"));
const RoomSummary = lazyWithRetry(() => import("./RoomSummary"));
const ScheduleTable = lazyWithRetry(() => import("./ScheduleTable"));
const PMSCalendar = lazyWithRetry(() => import("./PMSCalendar"));
const BookingModal = lazyWithRetry(() => import("./BookingModal"));
const AddOrderModal = lazyWithRetry(() => import("./booking-orders/AddOrderModal"));
const UserManagement = lazyWithRetry(() => import("./UserManagement"));
const RoomManagement = lazyWithRetry(() => import("./RoomManagement"));
const CustomerManagement = lazyWithRetry(() => import("./CustomerManagement"));
const SupplierManagement = lazyWithRetry(() => import("./suppliers/SupplierManagement"));
const CRMDashboard = lazyWithRetry(() => import("./crm/CRMDashboard"));
const ActivityLog = lazyWithRetry(() => import("./ActivityLog").then(m => ({ default: m.ActivityLog })));
const Reports = lazyWithRetry(() => import("./Reports"));
const PermissionManagement = lazyWithRetry(() => import("./PermissionManagement"));
const SettingsPage = lazyWithRetry(() => import("./SettingsPage"));
const TransactionManagement = lazyWithRetry(() => import("./TransactionManagement"));
const DashboardOverview = lazyWithRetry(() => import("./DashboardOverview"));
const DepositFormModal = lazyWithRetry(() => import("./deposit/DepositFormModal"));
const WebsiteManagement = lazyWithRetry(() => import("./website/WebsiteManagement"));
const RoomBarcodeSettings = lazyWithRetry(() => import("./rooms/RoomBarcodeSettings"));
const WebsitePaymentSettings = lazyWithRetry(() => import("./website/WebsitePaymentSettings"));

// Prefetch is tiered so the boot path stays light:
// tier 1 = views the user almost always opens, tier 2 = heavy/rare modules
// that are only pulled in once the browser is truly idle (and never on
// data-saver / slow connections).
const __prefetchCoreChunks = () => {
  void import("./DateNavigation");
  void import("./RoomSummary");
  void import("./PMSCalendar");
  void import("./ScheduleTable");
  void import("./BookingModal");
  void import("./Reports");
};

const __prefetchHeavyChunks = () => {
  void import("./booking-orders/AddOrderModal");
  void import("./TransactionManagement");
  void import("./CustomerManagement");
  void import("./RoomManagement");
  void import("./deposit/DepositFormModal");
  void import("./suppliers/SupplierManagement");
  void import("./ActivityLog");
  void import("./UserManagement");
  void import("./PermissionManagement");
  void import("./SettingsPage");
};

const __connectionAllowsPrefetch = () => {
  const conn = (navigator as any)?.connection;
  if (!conn) return true;
  if (conn.saveData) return false;
  return !["slow-2g", "2g", "3g"].includes(conn.effectiveType);
};

import StoreInactiveNotice from "./StoreInactiveNotice";
import FeatureInactiveNotice from "./FeatureInactiveNotice";
import { useStore } from "@/contexts/StoreContext";

import { usePermissions } from "@/hooks/usePermissions";
import { useStoreFeatures } from "@/hooks/useStoreFeatures";
import NoAccessMessage from "./NoAccessMessage";
import AnkaLoader from "./AnkaLoader";
import { format, differenceInDays, startOfDay } from "date-fns";
import { id as idLocale } from "date-fns/locale";

export default function Dashboard() {
  const { currentStore, isLoading: storeLoading, isStoreInactive, inactiveStoreName, userRole: contextUserRole } = useStore();
  const { isFeatureEnabled, getFeatureInfo } = useStoreFeatures(currentStore?.id);
  // Hydrate from the persisted session synchronously so the dashboard paints
  // immediately instead of waiting for an async getSession() round trip.
  const [user, setUser] = useState<User | null>(() => readCachedUser() as User | null);
  const [session, setSession] = useState<Session | null>(null);
  const [userRole, setUserRole] = useState<string | null>(null);
  const { data: canBrowseProfiles } = useUserProfilesAccess(user?.id);
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingBooking, setEditingBooking] = useState<any>(null);
  const [selectedSlot, setSelectedSlot] = useState<{ roomId: string; time: string } | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTabRaw] = useState(() => {
    const initialTab = searchParams.get("tab");
    return !initialTab || initialTab === "subscription" ? "transactions" : initialTab;
  });
  const [reportsVisited, setReportsVisited] = useState(activeTab === "reports");
  const [dashboardSearch, setDashboardSearch] = useState("");
  const [roomsSection, setRoomsSection] = useState<"products" | "inventory" | "rooms">("products");
  const [customersSection, setCustomersSection] = useState<"customers" | "suppliers" | "crm" | null>(null);
  const [websiteSection, setWebsiteSection] = useState<"storefront" | "orders" | "payments" | "barcode">("storefront");
  const setActiveTab = (tab: string) => {
    if (tab === "reports") setReportsVisited(true);
    setActiveTabRaw(tab);
    const params = new URLSearchParams(searchParams);
    params.set("tab", tab);
    if (tab !== "reports") {
      params.delete("reportTab");
      params.delete("accountingTab");
    }
    setSearchParams(params, { replace: true });
  };
  const goToRoomsSection = (section: "products" | "inventory" | "rooms") => {
    setActiveTab("rooms");
    setRoomsSection(section);
  };
  // Listen for cross-component navigation requests (e.g., Purchase → Inventory > Stok Masuk)
  useEffect(() => {
    const handler = () => {
      setActiveTab("rooms");
      setRoomsSection("inventory");
    };
    window.addEventListener("anka:goto-inventory-stock-in", handler);
    return () => window.removeEventListener("anka:goto-inventory-stock-in", handler);
  }, []);

  // Prefetch lazy chunks in two tiers so the first paint is never competing
  // with megabytes of rarely used report/settings code.
  useEffect(() => {
    if (!__connectionAllowsPrefetch()) return;

    const timers: number[] = [];
    const idleIds: number[] = [];
    const runIdle = (fn: () => void, timeout: number) => {
      if ("requestIdleCallback" in window) {
        idleIds.push(window.requestIdleCallback(fn, { timeout }));
      } else {
        fn();
      }
    };

    timers.push(window.setTimeout(() => runIdle(__prefetchCoreChunks, 2000), 1200));
    timers.push(window.setTimeout(() => runIdle(__prefetchHeavyChunks, 8000), 6000));

    return () => {
      timers.forEach(t => window.clearTimeout(t));
      if ("cancelIdleCallback" in window) idleIds.forEach(id => window.cancelIdleCallback(id));
    };
  }, []);

  const goToWebsiteSection = (section: "storefront" | "orders") => {
    setActiveTab("website");
    setWebsiteSection(section);
  };
  const goToCustomersSection = (section: "customers" | "suppliers" | "crm") => {
    setActiveTab("customers");
    setCustomersSection(null);
    requestAnimationFrame(() => setCustomersSection(section));
  };
  const crmCustomerId = searchParams.get("crmCustomer") || undefined;
  useEffect(() => {
    const tabParam = searchParams.get("tab");
    const customerSectionParam = searchParams.get("customersSection");

    if (tabParam === "subscription") {
      const params = new URLSearchParams(searchParams);
      params.set("tab", "transactions");
      setSearchParams(params, { replace: true });
      setActiveTabRaw("transactions");
      return;
    }

    if (tabParam && tabParam !== activeTab) {
      setActiveTabRaw(tabParam);
    }

    if (
      customerSectionParam === "customers" ||
      customerSectionParam === "suppliers" ||
      customerSectionParam === "crm"
    ) {
      if (!tabParam || tabParam === "customers") {
        setActiveTabRaw("customers");
      }
      setCustomersSection(customerSectionParam);
    }
  }, [searchParams, activeTab, setSearchParams]);
  const [displaySize, setDisplaySize] = useState<string>(() => {
    return localStorage.getItem("schedule-display-size") || "normal";
  });
  const [showDateConfirmation, setShowDateConfirmation] = useState(false);
  const [pendingBookingSlot, setPendingBookingSlot] = useState<{ roomId: string; time: string } | null>(null);
  const [depositMode, setDepositMode] = useState(false);
  const [depositRoomId, setDepositRoomId] = useState<string | null>(null);
  const [depositRoomName, setDepositRoomName] = useState("");
  const [showDepositFormModal, setShowDepositFormModal] = useState(false);
  const [depositRefreshTrigger, setDepositRefreshTrigger] = useState(0);
  const [showProfileDialog, setShowProfileDialog] = useState(false);
  const [profileData, setProfileData] = useState({ name: "", email: "", phone: "" });
  const [profileForm, setProfileForm] = useState({ name: "", email: "", phone: "", password: "" });
  const [profileSaving, setProfileSaving] = useState(false);
  const [posOpen, setPosOpenRaw] = useState(() => searchParams.get("pos") === "1");
  const setPosOpen = (open: boolean) => {
    setPosOpenRaw(open);
    const params = new URLSearchParams(window.location.search);
    if (open) params.set("pos", "1");
    else params.delete("pos");
    setSearchParams(params, { replace: true });
  };
  const navigate = useNavigate();
  const contextUserRoleRef = useRef<string | null>(contextUserRole ?? null);
  useEffect(() => {
    contextUserRoleRef.current = contextUserRole ?? null;
    if (contextUserRole) setUserRole(contextUserRole);
  }, [contextUserRole]);

  const { hasPermission: checkPerm, hasAnyPermission, loading: permLoading } = usePermissions(activeTab === "rooms", userRole);

  // Calculate days difference from today
  const getDaysDifference = () => {
    const today = startOfDay(new Date());
    const selected = startOfDay(selectedDate);
    return differenceInDays(selected, today);
  };

  const getRelativeDateText = () => {
    const diff = getDaysDifference();
    if (diff === 1) return "besok";
    if (diff === -1) return "kemarin";
    if (diff > 1) return `${diff} hari kedepan`;
    if (diff < -1) return `${Math.abs(diff)} hari yang lalu`;
    return "";
  };

  // Auto-refresh at midnight (00:00) every day
  useEffect(() => {
    const scheduleRefresh = () => {
      const now = new Date();
      const midnight = new Date(now);
      midnight.setDate(midnight.getDate() + 1);
      midnight.setHours(0, 0, 0, 0);
      const msUntilMidnight = midnight.getTime() - now.getTime();

      return setTimeout(() => {
        window.location.reload();
      }, msUntilMidnight);
    };

    const timerId = scheduleRefresh();
    return () => clearTimeout(timerId);
  }, []);

  useEffect(() => {
    let isMounted = true;

    // Set up auth state listener FIRST
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (event, session) => {
        if (!isMounted) return;
        
        setSession(session);
        setUser(session?.user ?? null);
        
        if (event === "SIGNED_OUT") {
          navigate("/auth");
          return;
        }
        
        if (session?.user) {
          // Defer role fetch to avoid deadlock with auth state
          setTimeout(() => {
            if (!isMounted) return;
            const role = contextUserRoleRef.current;
            if (role) setUserRole(role);
            else fetchUserRole(session.user.id);
          }, 0);
        }
      }
    );

    // Then check for existing session
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!isMounted) return;
      
      if (!session) {
        // Briefly wait for auth recovery before redirecting protected pages.
        setTimeout(() => {
          if (!isMounted) return;
          supabase.auth.getSession().then(({ data: { session: retrySession } }) => {
            if (!isMounted) return;
            if (!retrySession) {
              navigate("/auth");
            } else {
              setSession(retrySession);
              setUser(retrySession.user);
              if (contextUserRoleRef.current) setUserRole(contextUserRoleRef.current);
              void fetchProfile(retrySession.user.id);
            }
          });
        }, 250);
        return;
      }

      setSession(session);
      setUser(session.user);
      if (contextUserRoleRef.current) setUserRole(contextUserRoleRef.current);
      void fetchProfile(session.user.id);
    });

    // Listen for display size changes
    const handleDisplaySizeChange = (e: any) => {
      setDisplaySize(e.detail);
    };
    window.addEventListener("display-size-changed", handleDisplaySizeChange);

    return () => {
      isMounted = false;
      subscription.unsubscribe();
      window.removeEventListener("display-size-changed", handleDisplaySizeChange);
    };
    // Run once: re-subscribing on role changes caused duplicate auth listeners
    // and extra getSession() round trips that slowed the dashboard boot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchUserRole = async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", userId)
        .maybeSingle();

      if (error) throw error;
      setUserRole(data?.role || "user");
    } catch (error) {
      console.error("Error fetching user role:", error);
      setUserRole("user");
    }
  };

  const handleLogout = async () => {
    try {
      // Sign out from Supabase first
      await supabase.auth.signOut();
      
      // Then clear local state
      setUser(null);
      setSession(null);
      setUserRole(null);
      
      toast.success("Berhasil logout");
      navigate("/auth");
    } catch (error: any) {
      // Even if error, clear state and redirect
      setUser(null);
      setSession(null);
      setUserRole(null);
      navigate("/auth");
    }
  };
  const fetchProfile = async (userId: string) => {
    const { data } = await supabase
      .from("profiles")
      .select("name, email")
      .eq("id", userId)
      .maybeSingle();
    if (data) {
      setProfileData({ name: data.name || "", email: data.email || "", phone: "" });
    }
  };

  const openProfileDialog = async () => {
    if (user) {
      const { data } = await supabase
        .from("profiles")
        .select("name, email")
        .eq("id", user.id)
        .maybeSingle();
      const pName = data?.name || "";
      const pEmail = data?.email || user.email || "";
      setProfileData({ name: pName, email: pEmail, phone: "" });
      setProfileForm({ name: pName, email: pEmail, phone: "", password: "" });
      setShowProfileDialog(true);
    }
  };

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setProfileSaving(true);
    try {
      // Update profile table
      const { error: profileError } = await supabase
        .from("profiles")
        .update({ name: profileForm.name })
        .eq("id", user.id);
      if (profileError) throw profileError;

      // Update email if changed
      if (profileForm.email && profileForm.email !== profileData.email) {
        const { error: emailError } = await supabase.auth.updateUser({ email: profileForm.email });
        if (emailError) throw emailError;
      }

      // Update password if provided
      if (profileForm.password) {
        const { error: pwError } = await supabase.auth.updateUser({ password: profileForm.password });
        if (pwError) throw pwError;
      }

      setProfileData({ name: profileForm.name, email: profileForm.email, phone: profileForm.phone });
      toast.success("Profil berhasil diperbarui");
      setShowProfileDialog(false);
    } catch (error: any) {
      toast.error(error.message || "Gagal memperbarui profil");
    } finally {
      setProfileSaving(false);
    }
  };

  const handleAddBooking = (roomId: string, timeOrDate: string) => {
    // Check if this is a PMS calendar call (date format) or time-based call
    const isPMSMode = currentStore?.calendar_type === "pms";
    
    if (isPMSMode) {
      // For PMS mode, timeOrDate is a date string
      setSelectedSlot({ roomId, time: timeOrDate });
      setEditingBooking(null);
      setIsModalOpen(true);
      return;
    }
    
    const daysDiff = getDaysDifference();
    if (daysDiff !== 0) {
      // Show confirmation dialog for non-today dates
      setPendingBookingSlot({ roomId, time: timeOrDate });
      setShowDateConfirmation(true);
      return;
    }
    
    // Open modal directly for today
    setSelectedSlot({ roomId, time: timeOrDate });
    setEditingBooking(null);
    setIsModalOpen(true);
  };

  const handleDateConfirmation = () => {
    if (pendingBookingSlot) {
      setSelectedSlot(pendingBookingSlot);
      setEditingBooking(null);
      setIsModalOpen(true);
    }
    setShowDateConfirmation(false);
    setPendingBookingSlot(null);
  };

  const handleCancelDateConfirmation = () => {
    setShowDateConfirmation(false);
    setPendingBookingSlot(null);
  };

  const handleEditBooking = async (booking: any) => {
    if (!booking?.id) {
      toast.error("Data booking tidak ditemukan");
      return;
    }

    const { data: completeBooking, error } = await supabase
      .from("bookings")
      .select("*")
      .eq("id", booking.id)
      .maybeSingle();

    if (error || !completeBooking) {
      console.error("Gagal memuat data lengkap booking:", error);
      toast.error("Gagal memuat data lengkap booking");
      return;
    }

    setEditingBooking(completeBooking);
    setSelectedSlot(null);
    setIsModalOpen(true);
  };

  const handleExportToExcel = async () => {
    try {
      // Load the spreadsheet library on demand (keeps ~400KB out of dashboard boot)
      const XLSX = await import("xlsx");
      if (!currentStore) {
        toast.error("Silakan pilih cabang terlebih dahulu");
        return;
      }

      const dateStr = format(selectedDate, "yyyy-MM-dd");
      
      const { data: bookings, error } = await supabase
        .from("bookings")
        .select(`
          *,
          rooms (name),
          bid
        `)
        .eq("date", dateStr)
        .eq("store_id", currentStore.id)
        .order("start_time");

      if (error) throw error;

      // Fetch booking products for all bookings
      const bookingIds = bookings.map((b: any) => b.id);
      const { data: bookingProducts } = await supabase
        .from("booking_products")
        .select("*")
        .in("booking_id", bookingIds);

      // Fetch all variants (cached)
      const variantIds = [...new Set(bookings.map((b: any) => b.variant_id).filter(Boolean))] as string[];
      const { fetchRoomVariantsByIds } = await import("@/utils/roomVariantCache");
      const variants = currentStore
        ? await fetchRoomVariantsByIds(currentStore.id, variantIds)
        : [];
      const variantMap = new Map(variants.map((v: any) => [v.id, v]));

      const exportData = bookings.map((booking: any) => {
        // Calculate total products
        const products = bookingProducts?.filter((p: any) => p.booking_id === booking.id) || [];
        const totalProducts = products.reduce((sum, p) => sum + Number(p.subtotal || 0), 0);

        // Calculate variant price
        const variant = booking.variant_id ? variantMap.get(booking.variant_id) : null;
        let variantPrice = 0;
        if (variant) {
          const savedUnitPrice = booking.variant_price_override != null
            ? Number(booking.variant_price_override)
            : Number(variant.price);
          const pricePerHour = savedUnitPrice / Number(variant.duration);
          variantPrice = pricePerHour * Number(booking.duration || 0);

          // Apply discount if applies to room
          if (booking.discount_applies_to === "room" || booking.discount_applies_to === "both") {
            const discountValue = Number(booking.discount_value) || 0;
            if (booking.discount_type === "percentage") {
              variantPrice = variantPrice - (variantPrice * discountValue / 100);
            } else if (booking.discount_type === "fixed") {
              variantPrice = variantPrice - discountValue;
            }
          }
        }

        // Calculate total paid by customer
        const price1 = Number(booking.price) || 0;
        const price2 = Number(booking.price_2) || 0;
        const totalPaid = price1 + price2;

        // Ensure Cash is always in first payment method for export
        let firstMethod = booking.payment_method ?? "";
        let firstAmount = price1;
        let firstRef = booking.reference_no ?? "";
        let secondMethod = booking.payment_method_2 ?? "";
        let secondAmount = price2;
        let secondRef = booking.reference_no_2 ?? "";

        // If second payment is Cash but first isn't, swap them
        if (secondMethod === "Cash" && firstMethod !== "Cash") {
          firstMethod = booking.payment_method_2 ?? "";
          firstAmount = price2;
          firstRef = booking.reference_no_2 ?? "";
          secondMethod = booking.payment_method ?? "";
          secondAmount = price1;
          secondRef = booking.reference_no ?? "";
        }

        return {
          "BID": booking.bid ?? "",
          "Nama Pelanggan": booking.customer_name,
          "Nomor HP": booking.phone,
          "Ruangan": booking.rooms.name,
          "Tanggal": booking.date,
          "Jam Mulai": booking.start_time,
          "Jam Selesai": booking.end_time,
          "Total Harga Varian": variantPrice,
          "Total Produk": totalProducts,
          "Total yang Dibayar Customer": totalPaid,
          "Metode Pembayaran": firstMethod,
          "Total Bayar": firstAmount,
          "No. Reff": firstRef,
          "Metode Pembayaran 2": secondMethod,
          "Total Bayar 2": secondAmount,
          "No. Reff Kedua": secondRef,
          "Catatan": booking.note ?? "",
        };
      });

      const ws = XLSX.utils.json_to_sheet(exportData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Bookings");
      
      XLSX.writeFile(wb, `treebox-bookings-${dateStr}.xlsx`);
      toast.success("Data berhasil diekspor!");
    } catch (error: any) {
      toast.error("Gagal mengekspor data");
      console.error(error);
    }
  };

  // Show loading state while checking auth or loading stores
  if (!user || storeLoading) {
    return (
      <div className="min-h-screen p-4 md:p-6 flex items-center justify-center" style={{ background: "var(--gradient-main)" }}>
        <AnkaLoader />
      </div>
    );
  }

  // Show inactive store notice
  if (isStoreInactive) {
    return (
      <StoreInactiveNotice 
        storeName={inactiveStoreName || undefined} 
        onLogout={handleLogout} 
      />
    );
  }

  // Only show "no access" message after loading is complete
  if (!currentStore) {
    return (
      <div className="min-h-screen p-4 md:p-6 flex items-center justify-center" style={{ background: "var(--gradient-main)" }}>
        <div className="text-center space-y-4">
          <h2 className="text-2xl font-bold">Tidak ada akses cabang</h2>
          <p className="text-muted-foreground">Hubungi administrator untuk mendapatkan akses</p>
          <Button onClick={handleLogout} variant="outline">
            <LogOut className="mr-2 h-4 w-4" />
            Logout
          </Button>
        </div>
      </div>
    );
  }

  const sidebarMenuItemsTop = [
    { key: "bookings", label: "Kalender", icon: Calendar },
    { key: "transactions", label: "Transaksi", icon: Receipt },
  ];
  const sidebarMenuItemsBottom = (userRole === "admin" || userRole === "leader" || userRole === "owner" || userRole === "akuntan")
    ? [
        { key: "activity", label: "Log", icon: History },
        { key: "users", label: "Pengguna", icon: UserCog },
      ]
    : [];
  const sidebarMenuItemsFooter = [
    { key: "reports", label: "Laporan", icon: FileText },
    { key: "settings", label: "Pengaturan", icon: Settings },
    { key: "doku", label: "DOKU", icon: DokuLogo },
    ...(canBrowseProfiles ? [{ key: 'user-profiles', label: 'Profil Pengguna', icon: UserCircle }] : []),
  ];

  const roomsSubItems: { key: "products" | "inventory" | "rooms"; label: string; icon: typeof Package }[] = [
    { key: "products", label: "Produk", icon: ShoppingCart },
    { key: "inventory" as const, label: "Inventori", icon: Boxes },
    { key: "rooms", label: "Kamar", icon: Bed },
  ];

  const websiteSubItems: { key: "storefront" | "orders" | "payments" | "barcode"; label: string; icon: typeof Package }[] = [
    { key: "storefront", label: "Tampilan Website Toko", icon: StoreIcon },
    { key: "orders", label: "Transaksi dari Website", icon: Receipt },
    { key: "payments", label: "Metode Pembayaran", icon: CreditCard },
    { key: "barcode", label: "Settingan Kamar (Barcode)", icon: QrCode },
  ];

  const customersSubItems: { key: "customers" | "suppliers" | "crm"; label: string; icon: typeof Users }[] = [
    { key: "customers", label: "Pelanggan", icon: Users },
    { key: "suppliers", label: "Supplier", icon: Package },
    { key: "crm", label: "CRM", icon: UserCircle },
  ];


  return (
    <SidebarProvider
      style={
        {
          "--sidebar-width": "14rem",
        } as React.CSSProperties
      }
    >
      <DashboardHousekeepingSound />
      <div className="dashboard-shell min-h-screen flex w-full">
        {/* Left Sidebar - Desktop only */}
        <Sidebar collapsible="icon" className="hidden lg:flex border-r border-border/60 bg-card">
          <SidebarHeader className="border-b border-border/50 px-3 py-3 group-data-[collapsible=icon]:px-2">
            <div className="flex min-w-0 items-center justify-between gap-1 group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:gap-2">
              <StoreSelector />
              <SidebarTrigger className="shrink-0" />
            </div>
          </SidebarHeader>
          <SidebarContent className="pt-3">
            <SidebarGroup>
              <SidebarGroupContent>
                <SidebarMenu>
                  {isFeatureEnabled("transactions") && (
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        isActive={posOpen}
                        onClick={() => setPosOpen(true)}
                        tooltip="POS Kasir"
                        className={cn(
                          "gap-3",
                          posOpen &&
                            "bg-primary text-primary-foreground font-bold shadow-sm hover:bg-primary/90 hover:text-primary-foreground [&>svg]:text-primary-foreground"
                        )}
                      >
                        <ShoppingCart className="h-5 w-5 shrink-0" />
                        <span>POS Kasir</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  )}

                  {sidebarMenuItemsTop.map((item) => (
                    <SidebarMenuItem key={item.key}>
                      <SidebarMenuButton
                        isActive={activeTab === item.key}
                        onClick={() => setActiveTab(item.key)}
                        tooltip={item.label}
                        className={cn(
                          "gap-3",
                          activeTab === item.key &&
                           "bg-primary text-primary-foreground font-bold shadow-sm hover:bg-primary/90 hover:text-primary-foreground [&>svg]:text-primary-foreground"
                        )}
                      >
                        <item.icon className="h-5 w-5 shrink-0" />
                        <span>{item.label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}

                  {/* Produk & Inventori with collapsible sub-menu */}
                  <CollapsibleSidebarMenu
                    isActive={activeTab === "rooms"}
                    label="Produk & Inventori"
                    icon={Package}
                    subItems={roomsSubItems}
                    activeSubKey={roomsSection}
                    onSelect={goToRoomsSection}
                  />

                  {/* Website with collapsible sub-menu */}
                  <CollapsibleSidebarMenu
                    isActive={activeTab === "website"}
                    label="Website"
                    icon={Globe}
                    subItems={websiteSubItems}
                    activeSubKey={websiteSection}
                    onSelect={goToWebsiteSection}
                  />

                  {/* Pelanggan with collapsible sub-menu */}
                  <CollapsibleSidebarMenu
                    isActive={activeTab === "customers"}
                    label="Pelanggan"
                    icon={Users}
                    subItems={customersSubItems}
                    activeSubKey={customersSection}
                    onSelect={goToCustomersSection}
                  />

                  {/* Point of Sale is a master toggle controlled by Super Admin; sub-features appear in their respective menus */}

                  {sidebarMenuItemsBottom.map((item) => (
                    <SidebarMenuItem key={item.key}>
                      <SidebarMenuButton
                        isActive={activeTab === item.key}
                        onClick={() => setActiveTab(item.key)}
                        tooltip={item.label}
                        className={cn(
                          "gap-3",
                          activeTab === item.key &&
                            "bg-primary text-primary-foreground font-bold shadow-sm hover:bg-primary/90 hover:text-primary-foreground [&>svg]:text-primary-foreground"
                        )}
                      >
                        <item.icon className="h-5 w-5 shrink-0" />
                        <span>{item.label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}

                  {sidebarMenuItemsFooter.map((item) => (
                    <SidebarMenuItem key={item.key}>
                      <SidebarMenuButton
                        isActive={activeTab === item.key}
                        onClick={() => setActiveTab(item.key)}
                        tooltip={item.label}
                        className={cn(
                          "gap-3",
                          activeTab === item.key &&
                            "bg-primary text-primary-foreground font-bold shadow-sm hover:bg-primary/90 hover:text-primary-foreground [&>svg]:text-primary-foreground"
                        )}
                      >
                        <item.icon className="h-5 w-5 shrink-0" />
                        <span>{item.label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>

              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter className="border-t p-2">
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  onClick={openProfileDialog}
                  tooltip="Profil"
                  className="gap-3"
                >
                  <Avatar className="h-6 w-6 shrink-0">
                    <AvatarFallback className="text-xs bg-primary text-primary-foreground">
                      {(profileData.name || user?.email || "U").charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex flex-col text-left min-w-0">
                    <span className="text-sm font-medium truncate">{profileData.name || "Profil"}</span>
                    <span className="text-xs text-muted-foreground truncate">{user?.email}</span>
                  </div>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton
                  onClick={handleLogout}
                  tooltip="Logout"
                  className="gap-3 text-destructive hover:text-destructive"
                >
                  <LogOut className="h-5 w-5 shrink-0" />
                  <span>Logout</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>
        </Sidebar>

        {/* Main Content */}
        <div className="relative z-0 isolate flex-1 flex flex-col min-w-0">
          <header className="sticky top-0 z-30 flex h-[62px] items-center gap-3 border-b border-border/60 bg-card/95 px-4 backdrop-blur md:px-6">
            <SidebarTrigger className="md:hidden" />
            <div className="relative w-full max-w-[460px]">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={dashboardSearch}
                onChange={(event) => setDashboardSearch(event.target.value)}
                placeholder="Cari transaksi, pelanggan, atau BID..."
                className="h-9 rounded-lg border-border/70 bg-muted/45 pl-9 text-xs shadow-none"
              />
            </div>
            <div className="ml-auto flex items-center gap-2">
              <SubscriptionPayment key={currentStore.id} store={currentStore} />
              <DashboardNotifications key={`${currentStore.id}:${user.id}`} storeId={currentStore.id} userId={user.id} />
              <button onClick={openProfileDialog} className="flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-muted">
                <Avatar className="h-8 w-8">
                  <AvatarFallback className="bg-primary text-xs font-bold text-primary-foreground">{(profileData.name || user?.email || "U").charAt(0).toUpperCase()}</AvatarFallback>
                </Avatar>
                <div className="hidden text-left xl:block">
                  <p className="max-w-[150px] truncate text-xs font-bold">{profileData.name || user?.email}</p>
                  <p className="text-[10px] capitalize text-muted-foreground">{userRole || "user"}</p>
                </div>
                <ChevronDown className="hidden h-3.5 w-3.5 text-muted-foreground xl:block" />
              </button>
            </div>
          </header>
          <div className="p-4 md:p-5">
            <div className="mx-auto max-w-[1440px] space-y-5">
              {/* Header */}
              <div className={cn("flex flex-col md:flex-row justify-between items-start md:items-center gap-4", (activeTab === "transactions" || activeTab === "doku") && "hidden")}>
                <div className="flex items-start gap-3">
                  <div className="space-y-2">
                    <h1 className="text-3xl font-bold text-foreground">{currentStore.name}</h1>
                    <p className="text-muted-foreground">
                      Selamat datang, {user.email} ({
                        userRole === "owner" ? "Owner" :
                        userRole === "admin" ? "Admin" : 
                        userRole === "akuntan" ? "Akuntan" :
                        userRole === "leader" ? "Leader" : 
                        "User"
                      })
                    </p>
                  </div>
                </div>
                <div className="flex gap-2">
                  {isFeatureEnabled("deposit") && activeTab === "bookings" && (
                    <Button 
                      onClick={() => setDepositMode(!depositMode)} 
                      variant={depositMode ? "default" : "outline"}
                      className={depositMode ? "bg-amber-500 hover:bg-amber-600 text-white" : ""}
                      size="default"
                    >
                      <Shield className="lg:mr-2 h-4 w-4" />
                      <span className="hidden lg:inline">{depositMode ? "Batal Pilih" : "Deposit"}</span>
                    </Button>
                  )}
                  {currentStore.subscription_end_date && (() => {
                    const endDate = new Date(currentStore.subscription_end_date);
                    const daysLeft = differenceInDays(endDate, new Date());
                    const endFormatted = format(endDate, "d MMMM yyyy", { locale: idLocale });
                    if (daysLeft < 0) {
                      return (
                        <div className="inline-flex items-center gap-2 px-3 py-2 rounded-md bg-destructive/10 text-destructive text-sm font-medium">
                          ⚠️ Langganan expired sejak {endFormatted}
                        </div>
                      );
                    }
                    if (daysLeft <= 7) {
                      return (
                        <div className="inline-flex items-center gap-2 px-3 py-2 rounded-md bg-destructive/10 text-destructive text-sm font-medium">
                          ⏰ Langganan berakhir {endFormatted} ({daysLeft} hari lagi)
                        </div>
                      );
                    }
                    if (daysLeft <= 30) {
                      return (
                        <div className="inline-flex items-center gap-2 px-3 py-2 rounded-md bg-amber-500/10 text-amber-700 text-sm font-medium">
                          📅 Langganan berakhir {endFormatted} ({daysLeft} hari lagi)
                        </div>
                      );
                    }
                    return (
                      <div className="inline-flex items-center gap-2 px-3 py-2 rounded-md bg-primary/10 text-primary text-sm font-medium">
                        ✅ Aktif hingga {endFormatted} ({daysLeft} hari lagi)
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* Tabs wrapper - keeps TabsContent working */}
              <Tabs value={activeTab} onValueChange={setActiveTab}>
                <Suspense fallback={null}>



          <TabsContent value="bookings" forceMount className={`space-y-6 mt-6 ${activeTab !== "bookings" ? "hidden" : ""}`}>
            {activeTab === "bookings" && (isFeatureEnabled("calendar") ? (
              <>
                {/* Room Summary - shown for all store types */}
                <RoomSummary selectedDate={selectedDate} />

                {/* Conditional rendering based on store calendar type */}
                {currentStore?.calendar_type === "pms" ? (
                  /* PMS Calendar for hotel/kost type stores */
                  <>
                    {depositMode && (
                      <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 flex items-center gap-3">
                        <Shield className="h-5 w-5 text-amber-600" />
                        <span className="text-amber-800 font-medium">
                          Mode Deposit: Klik pada baris kamar untuk menambahkan deposit
                        </span>
                      </div>
                    )}
                    <PMSCalendar
                      selectedDate={selectedDate}
                      userRole={userRole}
                      onAddBooking={handleAddBooking}
                      onEditBooking={handleEditBooking}
                      onDateChange={setSelectedDate}
                      depositMode={depositMode}
                      onDepositModeChange={setDepositMode}
                      onDepositRoomSelect={async (roomId) => {
                        const { data: room } = await supabase
                          .from("rooms")
                          .select("name")
                          .eq("id", roomId)
                          .single();
                        
                        setDepositRoomId(roomId);
                        setDepositRoomName(room?.name || "Unknown");
                        setShowDepositFormModal(true);
                      }}
                    />
                  </>
                ) : (
                  /* Regular schedule table for hourly booking stores */
                  <>
                    {/* Date Navigation */}
                    <DateNavigation selectedDate={selectedDate} onDateChange={setSelectedDate} />

                    {/* Schedule Table */}
                    <ScheduleTable
                      selectedDate={selectedDate}
                      userRole={userRole}
                      onAddBooking={handleAddBooking}
                      onEditBooking={handleEditBooking}
                      displaySize={displaySize}
                    />
                  </>
                )}
              </>
            ) : (
              <FeatureInactiveNotice featureName="Kalender" icon={Calendar} price={getFeatureInfo("calendar").price} description={getFeatureInfo("calendar").description} />
            ))}
          </TabsContent>

          <TabsContent value="transactions" forceMount className={`mt-6 ${activeTab !== "transactions" ? "hidden" : ""}`}>
            {activeTab === "transactions" && (isFeatureEnabled("transactions") ? (
              <DashboardOverview
                userRole={userRole} 
                userName={profileData.name || user?.email?.split("@")[0] || "Pengguna"}
                searchQuery={dashboardSearch}
                onEditBooking={handleEditBooking} 
                onAddBooking={() => {
                  setEditingBooking(null);
                  setSelectedSlot(null);
                  setIsModalOpen(true);
                }}
                onAddDeposit={() => {
                  setDepositRoomId(null);
                  setDepositRoomName("");
                  setShowDepositFormModal(true);
                }}
                depositRefreshTrigger={depositRefreshTrigger}
              />
            ) : (
              <FeatureInactiveNotice featureName="Transaksi" icon={Receipt} price={getFeatureInfo("transactions").price} description={getFeatureInfo("transactions").description} />
            ))}
          </TabsContent>

          <TabsContent value="customers" forceMount className={`mt-6 ${activeTab !== "customers" ? "hidden" : ""}`}>
            {activeTab === "customers" && (isFeatureEnabled("customers") ? (
              customersSection === "suppliers" ? (
                <SupplierManagement />
              ) : customersSection === "crm" ? (
                isFeatureEnabled("pos") ? (
                  <CRMDashboard
                    initialCustomerId={crmCustomerId}
                    initialCustomerPhone={searchParams.get("crmPhone") || undefined}
                    initialCustomerName={searchParams.get("crmName") || undefined}
                  />
                ) : (
                  <FeatureInactiveNotice
                    featureName="CRM (bagian dari Point of Sale)"
                    icon={UserCircle}
                    price={getFeatureInfo("pos").price}
                    description={getFeatureInfo("pos").description}
                  />
                )
              ) : (
                <CustomerManagement />
              )
            ) : (
              <FeatureInactiveNotice featureName="Pelanggan" icon={Users} price={getFeatureInfo("customers").price} description={getFeatureInfo("customers").description} />
            ))}
          </TabsContent>

          <TabsContent value="website" className="mt-6">
            {activeTab === "website" && (isFeatureEnabled("website") ? (
              websiteSection === "payments" ? (
                <Suspense fallback={<AnkaLoader />}>
                  <WebsitePaymentSettings />
                </Suspense>
              ) : websiteSection === "barcode" ? (
                <Suspense fallback={<AnkaLoader />}>
                  <RoomBarcodeSettings />
                </Suspense>
              ) : websiteSection === "orders" ? (
                isFeatureEnabled("website.orders") ? (
                  <WebsiteManagement section="orders" />
                ) : (
                  <FeatureInactiveNotice featureName="Transaksi dari Website" icon={Receipt} price={getFeatureInfo("website.orders").price} description={getFeatureInfo("website.orders").description} />
                )
              ) : (
                isFeatureEnabled("website.storefront") ? (
                  <WebsiteManagement section="storefront" />
                ) : (
                  <FeatureInactiveNotice featureName="Tampilan Website Toko" icon={StoreIcon} price={getFeatureInfo("website.storefront").price} description={getFeatureInfo("website.storefront").description} />
                )
              )
            ) : (
              <FeatureInactiveNotice featureName="Website" icon={Globe} price={getFeatureInfo("website").price} description={getFeatureInfo("website").description} />
            ))}
          </TabsContent>

          <TabsContent value="reports" forceMount className={`mt-6 ${activeTab !== "reports" ? "hidden" : ""}`}>
            {(activeTab === "reports" || reportsVisited) && (isFeatureEnabled("reports") ? (
              <Reports key={currentStore?.id} />
            ) : (
              <FeatureInactiveNotice featureName="Laporan" icon={FileText} price={getFeatureInfo("reports").price} description={getFeatureInfo("reports").description} />
            ))}
          </TabsContent>

          <TabsContent value="settings" forceMount className={`mt-6 ${activeTab !== "settings" ? "hidden" : ""}`}>
            {activeTab === "settings" && (isFeatureEnabled("settings") ? (
              <SettingsPage userRole={userRole} />
            ) : (
              <FeatureInactiveNotice featureName="Pengaturan" icon={Settings} price={getFeatureInfo("settings").price} description={getFeatureInfo("settings").description} />
            ))}
          </TabsContent>

          <TabsContent value="doku" className="mt-6">
            {activeTab === "doku" && <Suspense fallback={<AnkaLoader />}><DokuDashboard key={currentStore.id} /></Suspense>}
          </TabsContent>

          <TabsContent value="user-profiles" className="mt-6">
            {activeTab === 'user-profiles' && (canBrowseProfiles ? <UserProfiles key={currentStore.id} /> : <NoAccessMessage featureName="Profil Pengguna" />)}
          </TabsContent>

          <TabsContent value="rooms" forceMount className={`mt-6 ${activeTab !== "rooms" ? "hidden" : ""}`}>
            {activeTab === "rooms" && (isFeatureEnabled("products_inventory") ? (
              permLoading ? (
                <AnkaLoader />
              ) : hasAnyPermission(["manage_products", "view_products", "manage_rooms", "view_rooms"]) ? (
                <RoomManagement section={roomsSection} />
              ) : (
                <NoAccessMessage featureName="Produk & Inventori" />
              )
            ) : (
              <FeatureInactiveNotice featureName="Produk & Inventori" icon={Package} price={getFeatureInfo("products_inventory").price} description={getFeatureInfo("products_inventory").description} />
            ))}
          </TabsContent>



          {(userRole === "admin" || userRole === "leader" || userRole === "owner" || userRole === "akuntan") && (
            <>
              <TabsContent value="activity" forceMount className={`mt-6 ${activeTab !== "activity" ? "hidden" : ""}`}>
                {activeTab === "activity" && (isFeatureEnabled("activity_log") ? (
                  <ActivityLog />
                ) : (
                  <FeatureInactiveNotice featureName="Log Aktivitas" icon={History} price={getFeatureInfo("activity_log").price} description={getFeatureInfo("activity_log").description} />
                ))}
              </TabsContent>

              <TabsContent value="users" forceMount className={`mt-6 ${activeTab !== "users" ? "hidden" : ""}`}>
                {activeTab === "users" && (isFeatureEnabled("user_management") ? (
                  <Tabs defaultValue="user-management" className="space-y-4">
                    <TabsList className="grid w-full max-w-md" style={{ gridTemplateColumns: (userRole === "admin" || userRole === "owner") ? "1fr 1fr" : "1fr" }}>
                      <TabsTrigger value="user-management" className="flex items-center gap-2">
                        <UserCog className="h-4 w-4" />
                        Manajemen Pengguna
                      </TabsTrigger>
                      {(userRole === "admin" || userRole === "owner") && (
                        <TabsTrigger value="permission-management" className="flex items-center gap-2">
                          <Shield className="h-4 w-4" />
                          Manajemen Permission
                        </TabsTrigger>
                      )}
                    </TabsList>
                    <TabsContent value="user-management">
                      <UserManagement />
                    </TabsContent>
                    {(userRole === "admin" || userRole === "owner") && (
                      <TabsContent value="permission-management">
                        <PermissionManagement />
                      </TabsContent>
                    )}
                  </Tabs>
                ) : (
                  <FeatureInactiveNotice featureName="Manajemen Pengguna" icon={UserCog} price={getFeatureInfo("user_management").price} description={getFeatureInfo("user_management").description} />
                ))}
              </TabsContent>
            </>
          )}
                </Suspense>
        </Tabs>

        {/* Deposit Form Modal */}
        <Suspense fallback={null}>
        <DepositFormModal
          open={showDepositFormModal}
          roomId={depositRoomId}
          roomName={depositRoomName}
          onClose={() => {
            setShowDepositFormModal(false);
            setDepositRoomId(null);
            setDepositRoomName("");
            setDepositMode(false);
          }}
          onSuccess={() => {
            setDepositRefreshTrigger(prev => prev + 1);
            setDepositMode(false);
          }}
        />
        </Suspense>

        {/* Booking Modal */}
        <Suspense fallback={null}>
          {posOpen && (
            <AddOrderModal
              open={posOpen}
              onOpenChange={setPosOpen}
              booking={null}
              posMode
              onSaved={() => {}}
            />
          )}

          {isModalOpen && (
            <BookingModal
              isOpen={isModalOpen}
              onClose={() => {
                setIsModalOpen(false);
                setEditingBooking(null);
                setSelectedSlot(null);
              }}
              selectedDate={selectedDate}
              selectedSlot={selectedSlot}
              editingBooking={editingBooking}
              userId={user.id}
            />
          )}
        </Suspense>

        {/* Date Confirmation Dialog */}
        <AlertDialog open={showDateConfirmation} onOpenChange={setShowDateConfirmation}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Konfirmasi Tanggal Booking</AlertDialogTitle>
              <AlertDialogDescription>
                Apakah Anda yakin ingin membuat booking untuk <strong>{getRelativeDateText()}</strong> ({format(selectedDate, "EEEE, d MMMM yyyy", { locale: idLocale })})?
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={handleCancelDateConfirmation}>
                Tidak
              </AlertDialogCancel>
              <AlertDialogAction onClick={handleDateConfirmation}>
                Ya, Lanjutkan
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
            </div>
          </div>
        </div>
      </div>

      {/* Profile Dialog */}
      <Dialog open={showProfileDialog} onOpenChange={setShowProfileDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserCircle className="h-5 w-5" />
              Profil Saya
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleProfileSave} className="space-y-4">
            <div className="space-y-2">
              <Label className="flex items-center gap-2"><UserCircle className="h-4 w-4" /> Nama</Label>
              <Input
                value={profileForm.name}
                onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                placeholder="Nama lengkap"
              />
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-2"><Mail className="h-4 w-4" /> Email</Label>
              <Input
                type="email"
                value={profileForm.email}
                onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                placeholder="email@contoh.com"
              />
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-2"><Lock className="h-4 w-4" /> Password Baru</Label>
              <PasswordInput
                value={profileForm.password}
                onChange={(e) => setProfileForm({ ...profileForm, password: e.target.value })}
                placeholder="Kosongkan jika tidak diubah"
              />
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-2"><Phone className="h-4 w-4" /> Nomor HP</Label>
              <Input
                value={profileForm.phone}
                onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                placeholder="08xxxxxxxxxx"
              />
            </div>
            <div className="flex gap-2 pt-2">
              <Button type="button" variant="outline" className="flex-1" onClick={() => setShowProfileDialog(false)}>
                Batal
              </Button>
              <Button type="submit" className="flex-1" disabled={profileSaving}>
                {profileSaving ? "Menyimpan..." : "Simpan"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </SidebarProvider>
  );
}

function CollapsibleSidebarMenu({
  isActive,
  label,
  icon: Icon,
  subItems,
  activeSubKey,
  onSelect,
}: {
  isActive: boolean;
  label: string;
  icon: any;
  subItems: { key: any; label: string; icon: any }[];
  activeSubKey: string | null;
  onSelect: (key: any) => void;
}) {
  const { state, isMobile } = useSidebar();
  const isCollapsed = !isMobile && state === "collapsed";

  if (isCollapsed) {
    return (
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              isActive={isActive}
              tooltip={label}
              className={cn(
                "gap-3",
                isActive &&
                  "bg-primary/10 text-primary font-bold hover:bg-primary/15 hover:text-primary [&>svg]:text-primary"
              )}
            >
              <Icon className="h-5 w-5 shrink-0" />
              <span className="flex-1 text-left">{label}</span>
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="start" className="min-w-48">
            <DropdownMenuLabel>{label}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {subItems.map((sub) => (
              <DropdownMenuItem
                key={sub.key}
                data-navigation
                aria-pressed={isActive && activeSubKey === sub.key}
                onSelect={() => onSelect(sub.key)}
                className={cn(
                  "gap-2 cursor-pointer",
                  isActive && activeSubKey === sub.key && "text-primary font-medium"
                )}
              >
                <sub.icon className="h-4 w-4 shrink-0" />
                <span>{sub.label}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    );
  }

  return (
    <Collapsible defaultOpen={isActive} className="group/collapsible">
      <SidebarMenuItem>
        <CollapsibleTrigger asChild>
          <SidebarMenuButton
            isActive={isActive}
            tooltip={label}
            className={cn(
              "gap-3",
              isActive &&
                "bg-primary/10 text-primary font-bold hover:bg-primary/15 hover:text-primary [&>svg]:text-primary"
            )}
          >
            <Icon className="h-5 w-5 shrink-0" />
            <span className="flex-1 text-left">{label}</span>
            <ChevronRight className="h-4 w-4 shrink-0 transition-transform group-data-[state=open]/collapsible:rotate-90" />
          </SidebarMenuButton>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <SidebarMenuSub>
            {subItems.map((sub) => (
              <SidebarMenuSubItem key={sub.key}>
                <SidebarMenuSubButton
                  isActive={isActive && activeSubKey === sub.key}
                  onClick={() => onSelect(sub.key)}
                  className={cn(
                    "gap-2 cursor-pointer",
                    isActive && activeSubKey === sub.key &&
                      "bg-primary/10 text-primary font-bold hover:bg-primary/15 hover:text-primary [&>svg]:text-primary"
                  )}
                >
                  <sub.icon className="h-4 w-4 shrink-0" />
                  <span>{sub.label}</span>
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            ))}
          </SidebarMenuSub>
        </CollapsibleContent>
      </SidebarMenuItem>
    </Collapsible>
  );
}
