import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Users, Upload, Eye, X, CreditCard, Search, Filter, CheckSquare, Download, Sparkles, Settings } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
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
import { useStore } from "@/contexts/StoreContext";
import { validateCustomerInput } from "@/utils/customerValidation";
import { usePermissions } from "@/hooks/usePermissions";
import CustomerDetailDialog, { DetailCustomer, DetailTxn } from "@/components/crm/CustomerDetailDialog";
import DuplicatePrediction from "@/components/crm/DuplicatePrediction";
import NoAccessMessage from "./NoAccessMessage";
import AnkaLoader from "./AnkaLoader";
import { exportToExcel, getExportFileName } from "@/utils/reportExport";
import { useNavigate, useLocation } from "@/lib/router-compat";

import CustomerTypeManager, { fetchCustomerTypes, DEFAULT_CUSTOMER_TYPES } from "@/components/crm/CustomerTypeManager";

const CUSTOMER_TYPE_CLASS: Record<string, string> = {
  Reguler: "bg-slate-500/10 text-slate-700 border-slate-500/30",
  Member: "bg-emerald-500/10 text-emerald-700 border-emerald-500/30",
  VIP: "bg-amber-500/10 text-amber-700 border-amber-500/30",
  Korporat: "bg-sky-500/10 text-sky-700 border-sky-500/30",
  OTA: "bg-violet-500/10 text-violet-700 border-violet-500/30",
  Grup: "bg-rose-500/10 text-rose-700 border-rose-500/30",
};

interface Customer {
  id: string;

  name: string;
  phone: string;
  email: string | null;
  customer_type: string | null;
  notes: string | null;
  birth_date: string | null;
  domicile: string | null;
  identity_type: string | null;
  identity_number: string | null;
  identity_document_url: string | null;
  created_at: string;
  created_by: string;
}

export default function CustomerManagement() {
  const { currentStore } = useStore();
  const [customerTypes, setCustomerTypes] = useState<string[]>(DEFAULT_CUSTOMER_TYPES);
  const [typeManagerOpen, setTypeManagerOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { hasPermission, hasAnyPermission, loading: permLoading } = usePermissions();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [deleteCustomerId, setDeleteCustomerId] = useState<string | null>(null);
  const [userId, setUserId] = useState<string>("");
  const [userRole, setUserRole] = useState<string>("user");
  const [formData, setFormData] = useState({
    name: "",
    phone: "",
    email: "",
    customer_type: "Reguler",
    notes: "",
    birth_date: "",
    domicile: "",
    identity_type: "",
    identity_number: "",
  });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [identityFile, setIdentityFile] = useState<File | null>(null);
  const [identityPreview, setIdentityPreview] = useState<string | null>(null);
  const [uploadingIdentity, setUploadingIdentity] = useState(false);
  const [viewingIdentity, setViewingIdentity] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [identityFilter, setIdentityFilter] = useState<string>("all"); // all, KTP, SIM, Passport
  const [showMissingKtp, setShowMissingKtp] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(30);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [crmCustomer, setCrmCustomer] = useState<DetailCustomer | null>(null);
  const [crmTxns, setCrmTxns] = useState<DetailTxn[]>([]);
  const [dupOpen, setDupOpen] = useState(false);
  const activeStoreIdRef = useRef(currentStore?.id);

  activeStoreIdRef.current = currentStore?.id;

  useLayoutEffect(() => {
    setCustomers([]);
    setSelectedIds(new Set());
    setCrmCustomer(null);
    setCrmTxns([]);
  }, [currentStore?.id]);

  const normPhone = (p?: string | null) => (p || "").replace(/\D/g, "").replace(/^0/, "62");

  const openCrmDetail = async (customer: Customer) => {
    const storeId = currentStore?.id;
    if (!storeId) return;
    const phone = normPhone(customer.phone);
    const [bRes, oRes] = await Promise.all([
      supabase.from("bookings").select("id,customer_name,phone,date,price,status,bid").eq("store_id", storeId),
      supabase.from("booking_orders").select("id,customer_name,customer_phone,date,total_amount,process_status,bid").eq("store_id", storeId),
    ]);
    if (activeStoreIdRef.current !== storeId) return;
    const all: DetailTxn[] = [];
    (bRes.data || []).forEach((b: any) => {
      if ((b.status || "").toUpperCase() === "BATAL") return;
      all.push({ phone: normPhone(b.phone), name: b.customer_name || "", date: b.date, amount: Number(b.price) || 0, source: "booking", bid: b.bid, status: b.status, id: b.id });
    });
    (oRes.data || []).forEach((o: any) => {
      if ((o.process_status || "") === "batal") return;
      all.push({ phone: normPhone(o.customer_phone), name: o.customer_name || "", date: o.date, amount: Number(o.total_amount) || 0, source: "pos", bid: o.bid, status: o.process_status, id: o.id });
    });
    const mine = all.filter((t) => phone && t.phone === phone);
    const visits = mine.length;
    const totalSpend = mine.reduce((s, t) => s + t.amount, 0);
    const lastVisit = mine.reduce<string | null>((acc, t) => (!acc || t.date > acc ? t.date : acc), null);
    let segmentLabel = "Baru";
    let segmentClass = "bg-sky-500/15 text-sky-700 border-sky-500/30";
    if (visits >= 5) { segmentLabel = "VIP"; segmentClass = "bg-amber-500/15 text-amber-700 border-amber-500/30"; }
    else if (visits >= 2) { segmentLabel = "Loyal"; segmentClass = "bg-emerald-500/15 text-emerald-700 border-emerald-500/30"; }
    if (visits === 0) { segmentLabel = "Belum Ada Transaksi"; segmentClass = "bg-muted text-muted-foreground border-border"; }
    setCrmTxns(all);
    setCrmCustomer({
      id: customer.id,
      name: customer.name,
      phone: customer.phone,
      email: customer.email,
      birth_date: customer.birth_date,
      domicile: customer.domicile,
      createdAt: customer.created_at,
      visits,
      totalSpend,
      lastVisit,
      segmentLabel,
      segmentClass,
    });
  };

  useEffect(() => {
    if (!currentStore) return;
    fetchCustomers();
    getCurrentUser();
    loadCustomerTypes();
  }, [currentStore]);

  const loadCustomerTypes = async () => {
    if (!currentStore) return;
    const rows = await fetchCustomerTypes(currentStore.id);
    if (rows.length) setCustomerTypes(rows.map((r) => r.name));
  };

  const getCurrentUser = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      setUserId(user.id);
      
      // Get user role
      const { data: roleData } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id)
        .maybeSingle();
      
      if (roleData) {
        setUserRole(roleData.role);
      }
    }
  };

  const fetchCustomers = async () => {
    try {
      if (!currentStore) return;
      const requestedStoreId = currentStore.id;

      const { data, error } = await supabase
        .from("customers")
        .select("*")
        .eq("store_id", requestedStoreId)
        .order("name");

      if (error) throw error;
      if (activeStoreIdRef.current !== requestedStoreId) return;
      setCustomers(data || []);
    } catch (error) {
      console.error("Error fetching customers:", error);
    }
  };

  const handleIdentityFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 5 * 1024 * 1024) {
        toast.error("Ukuran file maksimal 5MB");
        return;
      }
      setIdentityFile(file);
      const reader = new FileReader();
      reader.onloadend = () => {
        setIdentityPreview(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const uploadIdentityDocument = async (customerId: string): Promise<string | null> => {
    if (!identityFile) return null;
    
    setUploadingIdentity(true);
    try {
      const fileExt = identityFile.name.split('.').pop();
      const fileName = `${customerId}-${Date.now()}.${fileExt}`;
      const filePath = `${currentStore?.id}/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('identity-documents')
        .upload(filePath, identityFile);

      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage
        .from('identity-documents')
        .getPublicUrl(filePath);

      return filePath;
    } catch (error) {
      console.error("Error uploading identity:", error);
      toast.error("Gagal mengupload dokumen identitas");
      return null;
    } finally {
      setUploadingIdentity(false);
    }
  };

  const getIdentityDocumentUrl = async (path: string) => {
    const { data, error } = await supabase.storage
      .from('identity-documents')
      .createSignedUrl(path, 3600); // 1 hour expiry
    if (error || !data?.signedUrl) {
      toast.error("Gagal membuka dokumen identitas");
      return null;
    }
    return data.signedUrl;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Validate input
    const validation = validateCustomerInput({
      name: formData.name,
      phone: formData.phone,
      email: formData.email,
      notes: formData.notes,
      identity_type: formData.identity_type,
      identity_number: formData.identity_number,
    });
    if (!validation.success) {
      setFormErrors(validation.errors);
      const firstError = Object.values(validation.errors)[0];
      toast.error(firstError);
      return;
    }

    // Validate identity document is required for all customers
    if (!editingCustomer) {
      // New customer - identity file is mandatory
      if (!identityFile) {
        toast.error("Upload dokumen identitas wajib diisi");
        return;
      }
    } else {
      // Existing customer - only required if no existing document
      if (!editingCustomer.identity_document_url && !identityFile) {
        toast.error("Upload dokumen identitas wajib diisi");
        return;
      }
    }

    setFormErrors({});

    try {
      if (editingCustomer) {
        let identityDocUrl = editingCustomer.identity_document_url;
        
        // Upload new identity if provided
        if (identityFile) {
          const uploadedPath = await uploadIdentityDocument(editingCustomer.id);
          if (uploadedPath) {
            identityDocUrl = uploadedPath;
          }
        }

        const { error } = await supabase
          .from("customers")
          .update({
            name: formData.name,
            phone: formData.phone,
            email: formData.email || null,
            customer_type: formData.customer_type || "Reguler",
            notes: formData.notes || null,
            birth_date: formData.birth_date || null,
            domicile: formData.domicile || null,
            identity_type: formData.identity_type || null,
            identity_number: formData.identity_number || null,
            identity_document_url: identityDocUrl,
          })
          .eq("id", editingCustomer.id)
          .eq("store_id", currentStore?.id || "");

        if (error) throw error;

        await logActivity({
          actionType: 'updated',
          entityType: 'Pelanggan',
          entityId: editingCustomer.id,
          description: `Mengubah data pelanggan ${formData.name}`,
          storeId: currentStore?.id,
        });

        toast.success("Pelanggan berhasil diupdate");
      } else {
        if (!currentStore) {
          toast.error("Pilih cabang terlebih dahulu");
          return;
        }

        // Create customer first
        const { data: newCustomer, error } = await supabase
          .from("customers")
          .insert([{
            name: formData.name,
            phone: formData.phone,
            email: formData.email || null,
            customer_type: formData.customer_type || "Reguler",
            notes: formData.notes || null,
            birth_date: formData.birth_date || null,
            domicile: formData.domicile || null,
            identity_type: formData.identity_type || null,
            identity_number: formData.identity_number || null,
            created_by: userId,
            store_id: currentStore.id,
          }])
          .select()
          .single();

        if (error) throw error;

        // Upload identity document if provided
        if (identityFile && newCustomer) {
          const uploadedPath = await uploadIdentityDocument(newCustomer.id);
          if (uploadedPath) {
            await supabase
              .from("customers")
              .update({ identity_document_url: uploadedPath })
              .eq("id", newCustomer.id)
              .eq("store_id", currentStore.id);
          }
        }

        await logActivity({
          actionType: 'created',
          entityType: 'Pelanggan',
          entityId: newCustomer.id,
          description: `Menambahkan pelanggan baru: ${formData.name}`,
          storeId: currentStore?.id,
        });

        toast.success("Pelanggan berhasil ditambahkan");
      }

      const { invalidateCustomerCache } = await import("@/utils/customerCache");
      invalidateCustomerCache(currentStore?.id);
      fetchCustomers();
      handleCloseDialog();
    } catch (error: any) {
      if (error.code === '23505') {
        toast.error("Nomor HP sudah terdaftar");
      } else {
        toast.error(error.message || "Terjadi kesalahan");
      }
      console.error(error);
    }
  };

  const handleEdit = (customer: Customer) => {
    setEditingCustomer(customer);
    setFormData({
      name: customer.name,
      phone: customer.phone,
      email: customer.email || "",
      customer_type: customer.customer_type || "Reguler",
      notes: customer.notes || "",
      birth_date: customer.birth_date || "",
      domicile: customer.domicile || "",
      identity_type: customer.identity_type || "",
      identity_number: customer.identity_number || "",
    });
    if (customer.identity_document_url) {
      getIdentityDocumentUrl(customer.identity_document_url).then(url => {
        if (url) setIdentityPreview(url);
      });
    }
    setIsDialogOpen(true);
  };

  const handleDelete = async () => {
    if (!deleteCustomerId) return;

    try {
      const customerToDelete = customers.find(c => c.id === deleteCustomerId);
      
      const { error } = await supabase
        .from("customers")
        .delete()
        .eq("id", deleteCustomerId)
        .eq("store_id", currentStore?.id || "");

      if (error) throw error;

      if (customerToDelete) {
        await logActivity({
          actionType: 'deleted',
          entityType: 'Pelanggan',
          entityId: deleteCustomerId,
          description: `Menghapus pelanggan: ${customerToDelete.name}`,
          storeId: currentStore?.id,
        });
      }

      toast.success("Pelanggan berhasil dihapus");
      {
        const { invalidateCustomerCache } = await import("@/utils/customerCache");
        invalidateCustomerCache(currentStore?.id);
      }
      fetchCustomers();
    } catch (error: any) {
      toast.error("Gagal menghapus pelanggan");
      console.error(error);
    } finally {
      setDeleteCustomerId(null);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    try {
      const idsArray = Array.from(selectedIds);
      const { error } = await supabase
        .from("customers")
        .delete()
        .in("id", idsArray)
        .eq("store_id", currentStore?.id || "");

      if (error) throw error;

      await logActivity({
        actionType: 'deleted',
        entityType: 'Pelanggan',
        entityId: idsArray[0],
        description: `Menghapus ${idsArray.length} pelanggan sekaligus`,
        storeId: currentStore?.id,
      });

      toast.success(`${idsArray.length} pelanggan berhasil dihapus`);
      setSelectedIds(new Set());
      setIsSelectionMode(false);
      {
        const { invalidateCustomerCache } = await import("@/utils/customerCache");
        invalidateCustomerCache(currentStore?.id);
      }
      fetchCustomers();
    } catch (error: any) {
      toast.error("Gagal menghapus pelanggan");
      console.error(error);
    } finally {
      setBulkDeleteOpen(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === paginatedCustomers.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(paginatedCustomers.map(c => c.id)));
    }
  };

  const handleCloseDialog = () => {
    setIsDialogOpen(false);
    setEditingCustomer(null);
    setFormData({
      name: "",
      phone: "",
      email: "",
      customer_type: "Reguler",
      notes: "",
      birth_date: "",
      domicile: "",
      identity_type: "",
      identity_number: "",
    });
    setFormErrors({});
    setIdentityFile(null);
    setIdentityPreview(null);
  };

  const filteredCustomers = customers.filter((customer) => {
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      const matchesSearch =
        customer.name.toLowerCase().includes(query) ||
        customer.phone.toLowerCase().includes(query) ||
        (customer.email && customer.email.toLowerCase().includes(query)) ||
        (customer.identity_number && customer.identity_number.toLowerCase().includes(query));
      if (!matchesSearch) return false;
    }
    if (identityFilter !== "all") {
      if (customer.identity_type !== identityFilter) return false;
    }
    if (showMissingKtp) {
      if (customer.identity_document_url) return false;
    }
    return true;
  });

  const totalPages = Math.ceil(filteredCustomers.length / pageSize);
  const paginatedCustomers = filteredCustomers.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, identityFilter, showMissingKtp, pageSize]);

  if (permLoading) {
    return <AnkaLoader />;
  }
  if (!hasAnyPermission(["view_customers", "manage_customers"])) {
    return <NoAccessMessage featureName="Pelanggan" />;
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h2 className="text-2xl font-bold text-foreground">Data Pelanggan</h2>
          <p className="text-muted-foreground mt-1">Kelola database pelanggan {currentStore?.name}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => setDupOpen(true)}>
            <Sparkles className="mr-2 h-4 w-4" />
            Prediksi Ganda
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              if (filteredCustomers.length === 0) {
                toast.error("Tidak ada data untuk diekspor");
                return;
              }
              const rows = filteredCustomers.map((c) => ({
                Nama: c.name,
                "Nomor HP": c.phone,
                "Jenis Identitas": c.identity_type || "",
                "Nomor Identitas": c.identity_number || "",
                Email: c.email || "",
                "Tgl Lahir": c.birth_date
                  ? new Date(c.birth_date).toLocaleDateString("id-ID", {
                      day: "2-digit",
                      month: "2-digit",
                      year: "numeric",
                    })
                  : "",
                Domisili: c.domicile || "",
                Catatan: c.notes || "",
                "Tanggal Dibuat": new Date(c.created_at).toLocaleDateString("id-ID", {
                  day: "2-digit",
                  month: "2-digit",
                  year: "numeric",
                }),
              }));
              const fileName = getExportFileName(
                "Data_Pelanggan",
                currentStore?.name || "Outlet",
                "all"
              );
              exportToExcel(rows, "Pelanggan", fileName);
              toast.success(`${rows.length} pelanggan berhasil diekspor`);
            }}
          >
            <Download className="mr-2 h-4 w-4" />
            Export Excel
          </Button>
          {hasPermission("manage_customers") && (
            <Button onClick={() => setIsDialogOpen(true)} className="bg-primary hover:bg-primary/90">
              <Plus className="mr-2 h-4 w-4" />
              Tambah Pelanggan
            </Button>
          )}
        </div>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-col gap-4">
            <CardTitle className="flex items-center gap-2">
              <Users className="h-5 w-5" />
              Daftar Pelanggan ({filteredCustomers.length})
            </CardTitle>
            <div className="flex flex-wrap items-center gap-3">
              {/* Search */}
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Cari nama, nomor HP, email..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9"
                />
              </div>
              {/* Identity type filter */}
              <Select value={identityFilter} onValueChange={setIdentityFilter}>
                <SelectTrigger className="w-[150px]">
                  <SelectValue placeholder="Identitas" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Semua</SelectItem>
                  <SelectItem value="KTP">KTP</SelectItem>
                  <SelectItem value="SIM">SIM</SelectItem>
                  <SelectItem value="Passport">Passport</SelectItem>
                </SelectContent>
              </Select>
              {/* Missing KTP filter */}
              <Button
                variant={showMissingKtp ? "default" : "outline"}
                size="sm"
                onClick={() => setShowMissingKtp(!showMissingKtp)}
              >
                <CreditCard className="mr-2 h-4 w-4" />
                Belum Upload KTP
              </Button>
              {hasPermission("manage_customers") && (
                <Button
                  variant={isSelectionMode ? "default" : "outline"}
                  size="sm"
                  onClick={() => {
                    setIsSelectionMode(!isSelectionMode);
                    setSelectedIds(new Set());
                  }}
                >
                  <CheckSquare className="mr-2 h-4 w-4" />
                  {isSelectionMode ? "Batal Pilih" : "Pilih"}
                </Button>
              )}
              {isSelectionMode && selectedIds.size > 0 && (
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => setBulkDeleteOpen(true)}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Hapus ({selectedIds.size})
                </Button>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="rounded-lg border overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50">
                  {isSelectionMode && (
                    <TableHead className="w-10">
                      <input
                        type="checkbox"
                        checked={paginatedCustomers.length > 0 && selectedIds.size === paginatedCustomers.length}
                        onChange={toggleSelectAll}
                        className="h-4 w-4 rounded border-input"
                      />
                    </TableHead>
                  )}
                  <TableHead>Nama</TableHead>
                  <TableHead>Nomor HP</TableHead>
                  <TableHead>Identitas</TableHead>
                  <TableHead>Tipe Pelanggan</TableHead>
                  <TableHead>Tgl Lahir</TableHead>
                  <TableHead>Domisili</TableHead>
                  <TableHead>Catatan</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredCustomers.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={isSelectionMode ? 8 : 7} className="text-center text-muted-foreground py-8">
                      {customers.length === 0 ? "Belum ada data pelanggan" : "Tidak ada pelanggan yang cocok dengan filter"}
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedCustomers.map((customer) => {
                    const canModify = hasPermission("manage_customers");
                    
                    return (
                      <TableRow key={customer.id} className={selectedIds.has(customer.id) ? "bg-primary/5" : ""}>
                        {isSelectionMode && (
                          <TableCell className="w-10">
                            <input
                              type="checkbox"
                              checked={selectedIds.has(customer.id)}
                              onChange={() => toggleSelect(customer.id)}
                              className="h-4 w-4 rounded border-input"
                            />
                          </TableCell>
                        )}
                        <TableCell className="font-medium">
                          <button
                            type="button"
                            className="text-left text-primary hover:underline"
                            title="Lihat detail pelanggan (CRM)"
                            onClick={() => openCrmDetail(customer)}
                          >
                            {customer.name}
                          </button>
                        </TableCell>
                        <TableCell>{customer.phone}</TableCell>
                        <TableCell>
                          {customer.identity_type && customer.identity_number ? (
                            <div className="flex items-center gap-2">
                              <Badge variant="outline" className="text-xs">
                                {customer.identity_type}
                              </Badge>
                              <span className="text-sm">{customer.identity_number}</span>
                              {customer.identity_document_url && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-6 w-6 p-0"
                                  onClick={async () => {
                                    const url = await getIdentityDocumentUrl(customer.identity_document_url!);
                                    if (url) window.open(url, '_blank');
                                  }}
                                >
                                  <Eye className="h-3 w-3" />
                                </Button>
                              )}
                            </div>
                          ) : (
                            <span className="text-gray-400">-</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className={CUSTOMER_TYPE_CLASS[customer.customer_type || "Reguler"] || CUSTOMER_TYPE_CLASS["Reguler"]}>
                            {customer.customer_type || "Reguler"}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          {customer.birth_date
                            ? new Date(customer.birth_date).toLocaleDateString("id-ID", { day: "2-digit", month: "2-digit", year: "numeric" })
                            : "-"}
                        </TableCell>
                        <TableCell>{customer.domicile || "-"}</TableCell>
                        <TableCell className="max-w-xs truncate">
                          {customer.notes || "-"}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
          
          {/* Pagination controls */}
          {filteredCustomers.length > 0 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mt-4">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <span>Tampilkan</span>
                <Select value={String(pageSize)} onValueChange={(v) => setPageSize(Number(v))}>
                  <SelectTrigger className="w-[80px] h-8">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="30">30</SelectItem>
                    <SelectItem value="50">50</SelectItem>
                    <SelectItem value="100">100</SelectItem>
                    <SelectItem value="200">200</SelectItem>
                  </SelectContent>
                </Select>
                <span>dari {filteredCustomers.length} data</span>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => p - 1)}
                >
                  Sebelumnya
                </Button>
                {Array.from({ length: totalPages }, (_, i) => i + 1)
                  .filter((p) => p === 1 || p === totalPages || Math.abs(p - currentPage) <= 1)
                  .reduce<(number | "...")[]>((acc, p, idx, arr) => {
                    if (idx > 0 && p - (arr[idx - 1])! > 1) acc.push("...");
                    acc.push(p);
                    return acc;
                  }, [])
                  .map((p, idx) =>
                    p === "..." ? (
                      <span key={`ellipsis-${idx}`} className="px-2 text-muted-foreground">...</span>
                    ) : (
                      <Button
                        key={p}
                        variant={currentPage === p ? "default" : "outline"}
                        size="sm"
                        className="w-8 h-8 p-0"
                        onClick={() => setCurrentPage(p)}
                      >
                        {p}
                      </Button>
                    )
                  )}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => p + 1)}
                >
                  Berikutnya
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      <Dialog open={isDialogOpen} onOpenChange={handleCloseDialog}>
    <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingCustomer ? "Edit Pelanggan" : "Tambah Pelanggan"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name">Nama Lengkap *</Label>
              <Input
                id="name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                maxLength={100}
                className={formErrors["name"] ? "border-red-500" : ""}
              />
              {formErrors["name"] && (
                <p className="text-sm text-red-500">{formErrors["name"]}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="phone">Nomor HP *</Label>
              <Input
                id="phone"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                maxLength={20}
                className={formErrors["phone"] ? "border-red-500" : ""}
              />
              {formErrors["phone"] && (
                <p className="text-sm text-red-500">{formErrors["phone"]}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                maxLength={255}
                className={formErrors["email"] ? "border-red-500" : ""}
              />
              {formErrors["email"] && (
                <p className="text-sm text-red-500">{formErrors["email"]}</p>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="customer_type">Tipe Pelanggan</Label>
                <Button type="button" variant="ghost" size="sm" onClick={() => setTypeManagerOpen(true)}>
                  <Settings className="h-4 w-4 mr-1" /> Kelola Tipe
                </Button>
              </div>
              <Select
                value={formData.customer_type || "Reguler"}
                onValueChange={(v) => setFormData({ ...formData, customer_type: v })}
              >
                <SelectTrigger id="customer_type">
                  <SelectValue placeholder="Pilih tipe pelanggan" />
                </SelectTrigger>
                <SelectContent>
                  {Array.from(new Set([...customerTypes, formData.customer_type].filter(Boolean) as string[])).map((t) => (
                    <SelectItem key={t} value={t}>{t}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="birth_date">Tanggal Lahir</Label>
                <Input
                  id="birth_date"
                  type="date"
                  value={formData.birth_date}
                  onChange={(e) => setFormData({ ...formData, birth_date: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="domicile">Domisili</Label>
                <Input
                  id="domicile"
                  value={formData.domicile}
                  onChange={(e) => setFormData({ ...formData, domicile: e.target.value })}
                  placeholder="Kota/Kabupaten"
                  maxLength={200}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="notes">Catatan</Label>
              <Textarea
                id="notes"
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                rows={3}
                maxLength={500}
                className={formErrors["notes"] ? "border-red-500" : ""}
              />
              {formErrors["notes"] && (
                <p className="text-sm text-red-500">{formErrors["notes"]}</p>
              )}
            </div>

            {/* Identity Section */}
            <div className="border-t pt-4 mt-4">
              <div className="flex items-center gap-2 mb-4">
                <CreditCard className="h-4 w-4" />
                <Label className="text-base font-semibold">Data Identitas *</Label>
              </div>
              
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="identity_type">Jenis Identitas *</Label>
                  <Select
                    value={formData.identity_type}
                    onValueChange={(value) => setFormData({ ...formData, identity_type: value })}
                  >
                    <SelectTrigger className={formErrors["identity_type"] ? "border-red-500" : ""}>
                      <SelectValue placeholder="Pilih jenis" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="KTP">KTP</SelectItem>
                      <SelectItem value="SIM">SIM</SelectItem>
                      <SelectItem value="PASSPORT">Passport</SelectItem>
                    </SelectContent>
                  </Select>
                  {formErrors["identity_type"] && (
                    <p className="text-sm text-red-500">{formErrors["identity_type"]}</p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="identity_number">Nomor Identitas *</Label>
                  <Input
                    id="identity_number"
                    value={formData.identity_number}
                    onChange={(e) => setFormData({ ...formData, identity_number: e.target.value })}
                    placeholder="Masukkan nomor identitas"
                    className={formErrors["identity_number"] ? "border-red-500" : ""}
                  />
                  {formErrors["identity_number"] && (
                    <p className="text-sm text-red-500">{formErrors["identity_number"]}</p>
                  )}
                </div>
              </div>

              <div className="space-y-2 mt-4">
                <Label>
                  Upload Dokumen Identitas *
                </Label>
                
                {identityPreview ? (
                  <div className="relative border rounded-lg p-2">
                    <img 
                      src={identityPreview} 
                      alt="Preview identitas" 
                      className="max-h-40 mx-auto object-contain rounded"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="absolute top-1 right-1"
                      onClick={() => {
                        setIdentityFile(null);
                        setIdentityPreview(null);
                      }}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ) : (
                  <div className="border-2 border-dashed rounded-lg p-4 text-center">
                    <input
                      type="file"
                      id="identity_file"
                      accept="image/*"
                      onChange={handleIdentityFileChange}
                      className="hidden"
                    />
                    <label 
                      htmlFor="identity_file" 
                      className="cursor-pointer flex flex-col items-center gap-2"
                    >
                      <Upload className="h-8 w-8 text-gray-400" />
                      <span className="text-sm text-gray-500">
                        Klik untuk upload foto identitas
                      </span>
                      <span className="text-xs text-gray-400">
                        Format: JPG, PNG (Maks. 5MB)
                      </span>
                    </label>
                  </div>
                )}
              </div>
            </div>

            <div className="flex gap-2 justify-end">
              <Button type="button" variant="outline" onClick={handleCloseDialog}>
                Batal
              </Button>
              <Button 
                type="submit" 
                className="bg-[#1f7acb] hover:bg-[#1a6ab0]"
                disabled={uploadingIdentity}
              >
                {uploadingIdentity ? "Mengupload..." : editingCustomer ? "Update" : "Simpan"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={!!deleteCustomerId} onOpenChange={() => setDeleteCustomerId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus Pelanggan</AlertDialogTitle>
            <AlertDialogDescription>
              Apakah Anda yakin ingin menghapus pelanggan ini? Tindakan ini tidak dapat dibatalkan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-red-500 hover:bg-red-600">
              Hapus
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk Delete Confirmation */}
      <AlertDialog open={bulkDeleteOpen} onOpenChange={setBulkDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus {selectedIds.size} Pelanggan</AlertDialogTitle>
            <AlertDialogDescription>
              Apakah Anda yakin ingin menghapus {selectedIds.size} pelanggan yang dipilih? Tindakan ini tidak dapat dibatalkan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={handleBulkDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Hapus Semua
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!viewingIdentity} onOpenChange={() => setViewingIdentity(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Dokumen Identitas</DialogTitle>
          </DialogHeader>
          {viewingIdentity && (
            <div className="flex justify-center">
              <img 
                src={viewingIdentity} 
                alt="Dokumen identitas" 
                className="max-h-[70vh] object-contain rounded-lg"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>

      <CustomerDetailDialog
        customer={crmCustomer}
        txns={crmTxns}
        storeId={currentStore?.id}
        storeName={currentStore?.name}
        onClose={() => setCrmCustomer(null)}
        customerType={customers.find((c) => c.id === crmCustomer?.id)?.customer_type || "Reguler"}
        onEdit={hasPermission("manage_customers") ? () => {
          const c = customers.find((x) => x.id === crmCustomer?.id);
          if (!c) return;
          setCrmCustomer(null);
          handleEdit(c);
        } : undefined}
        onDelete={hasPermission("manage_customers") ? () => {
          const id = crmCustomer?.id;
          if (!id) return;
          setCrmCustomer(null);
          setDeleteCustomerId(id);
        } : undefined}
      />

      <DuplicatePrediction
        open={dupOpen}
        onOpenChange={setDupOpen}
        customers={customers as any}
        storeId={currentStore?.id}
        onMerged={fetchCustomers}
      />

      <CustomerTypeManager
        open={typeManagerOpen}
        onOpenChange={setTypeManagerOpen}
        storeId={currentStore?.id}
        onChanged={loadCustomerTypes}
      />
    </div>
  );
}
