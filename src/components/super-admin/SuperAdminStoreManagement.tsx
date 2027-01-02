import AnkaLoadingIcon from "@/components/AnkaLoadingIcon";
import React, { useEffect, useState } from "react";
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
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Upload, ImageIcon, X, Building2, Users, DoorOpen, Package, RefreshCw, CalendarClock, ToggleRight } from "lucide-react";
import { useNavigate } from "@/lib/router-compat";
import { format, differenceInCalendarDays, parseISO, addMonths } from "date-fns";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CalendarIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { id as localeId } from "date-fns/locale";
import { logActivity } from "@/utils/activityLogger";
import { MoneyInput } from "@/components/ui/money-input";
import StoreFeatureToggle from "./StoreFeatureToggle";

interface Store {
  id: string;
  name: string;
  description: string | null;
  location: string | null;
  is_active: boolean;
  image_url: string | null;
  created_at: string;
  updated_at: string;
  subscription_start_date: string | null;
  subscription_end_date: string | null;
  subscription_price: number | null;
  room_limit: number;
  qr_logo_mode?: string | null | undefined;
}

interface StoreStats {
  rooms: number;
  products: number;
  users: number;
}

const getSubscriptionDaysLeft = (endDate?: string | null) => {
  if (!endDate) return null;
  const parsedEndDate = parseISO(endDate);
  if (Number.isNaN(parsedEndDate.getTime())) return null;
  return differenceInCalendarDays(parsedEndDate, new Date());
};

const isSubscriptionExpired = (store: Pick<Store, "subscription_end_date">) => {
  const daysLeft = getSubscriptionDaysLeft(store.subscription_end_date);
  return daysLeft !== null && daysLeft <= 0;
};

export default function SuperAdminStoreManagement() {
  const navigate = useNavigate();
  const [stores, setStores] = useState<Store[]>([]);
  const [storeStats, setStoreStats] = useState<Record<string, StoreStats>>({});
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingStore, setEditingStore] = useState<Store | null>(null);
  const [uploading, setUploading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [expandedStoreId, setExpandedStoreId] = useState<string | null>(null);
  const [subscriptionEditStore, setSubscriptionEditStore] = useState<Store | null>(null);
  const [subscriptionForm, setSubscriptionForm] = useState({ start: "", end: "", price: 0 });
  const [recordSubscriptionPayment, setRecordSubscriptionPayment] = useState(false);
  const [roomLimitEditStore, setRoomLimitEditStore] = useState<Store | null>(null);
  const [roomLimitValue, setRoomLimitValue] = useState("");
  const [formData, setFormData] = useState({
    name: "",
    description: "",
    location: "",
    image_url: "",
    is_active: true,
    subscription_start_date: "",
    subscription_end_date: "",
    room_limit: "25",
    qr_logo_mode: "anka",
  }); 

  useEffect(() => {
    fetchStores();
  }, []);

  const fetchStores = async () => {
    try {
      setIsLoading(true);
      // Auto-deactivate expired stores before fetching
      await supabase.rpc("check_expired_stores");
      const { data, error } = await supabase
        .from("stores")
        .select("*")
        .order("name");

      if (error) throw error;
      setStores((data as Store[]) || []);

      // Fetch stats for each store
      if (data) {
        const stats: Record<string, StoreStats> = {};
        for (const store of data) {
          const [roomsRes, productsRes, usersRes] = await Promise.all([
            supabase.from("rooms").select("id", { count: "exact" }).eq("store_id", store.id),
            supabase.from("products").select("id", { count: "exact" }).eq("store_id", store.id),
            supabase.from("user_store_access").select("id", { count: "exact" }).eq("store_id", store.id),
          ]);
          stats[store.id] = {
            rooms: roomsRes.count || 0,
            products: productsRes.count || 0,
            users: usersRes.count || 0,
          };
        }
        setStoreStats(stats);
      }
    } catch (error) {
      console.error("Error fetching stores:", error);
      toast.error("Gagal memuat data outlet");
    } finally {
      setIsLoading(false);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast.error("File harus berupa gambar");
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      toast.error("Ukuran file maksimal 2MB");
      return;
    }

    setUploading(true);

    try {
      const fileExt = file.name.split(".").pop();
      const fileName = `${Date.now()}-${Math.random().toString(36).substring(7)}.${fileExt}`;

      const { error: uploadError } = await supabase.storage
        .from("store-images")
        .upload(fileName, file);

      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage
        .from("store-images")
        .getPublicUrl(fileName);

      setFormData({ ...formData, image_url: publicUrl });
      setPreviewUrl(publicUrl);
      toast.success("Foto berhasil diupload");
    } catch (error: any) {
      console.error("Error uploading image:", error);
      toast.error(error.message || "Gagal mengupload foto");
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveImage = async () => {
    if (formData.image_url) {
      const url = formData.image_url;
      const fileName = url.split("/").pop();
      
      if (fileName) {
        try {
          await supabase.storage.from("store-images").remove([fileName]);
        } catch (error) {
          console.error("Error removing old image:", error);
        }
      }
    }
    
    setFormData({ ...formData, image_url: "" });
    setPreviewUrl(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    try {
      const storeData = {
        name: formData.name.trim(),
        description: formData.description.trim() || null,
        location: formData.location.trim() || null,
        image_url: formData.image_url || null,
        is_active: formData.is_active,
        subscription_start_date: formData.subscription_start_date || null,
        subscription_end_date: formData.subscription_end_date || null,
        room_limit: parseInt(formData.room_limit) || 25,
        qr_logo_mode: formData.qr_logo_mode || "anka",
        slug: formData.name.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, ''),
      };

      if (editingStore) {
        const { error } = await supabase
          .from("stores")
          .update(storeData)
          .eq("id", editingStore.id);

        if (error) throw error;
        
        await logActivity({
          actionType: 'updated',
          entityType: 'Outlet',
          entityId: editingStore.id,
          description: `[Super Admin] Mengubah data outlet ${storeData.name}`,
        });
        
        toast.success("Outlet berhasil diupdate");
      } else {
        const { data: newStore, error } = await supabase
          .from("stores")
          .insert([storeData])
          .select()
          .single();

        if (error) throw error;
        
        await logActivity({
          actionType: 'created',
          entityType: 'Outlet',
          entityId: newStore.id,
          description: `[Super Admin] Menambahkan outlet baru: ${storeData.name}`,
        });
        
        toast.success("Outlet berhasil ditambahkan");
      }

      fetchStores();
      handleCloseDialog();
    } catch (error: any) {
      toast.error(error.message || "Terjadi kesalahan");
      console.error(error);
    }
  };

  const handleEdit = (store: Store) => {
    setEditingStore(store);
    setFormData({
      name: store.name,
      description: store.description || "",
      location: store.location || "",
      image_url: store.image_url || "",
      is_active: store.is_active,
      subscription_start_date: store.subscription_start_date || "",
      subscription_end_date: store.subscription_end_date || "",
      room_limit: String(store.room_limit || 25),
      qr_logo_mode: (store as any).qr_logo_mode || "anka",
    });
    setPreviewUrl(store.image_url || null);
    setIsDialogOpen(true);
  };

  const handleDelete = async (store: Store) => {
    if (!confirm(`Yakin ingin menghapus outlet "${store.name}"?\n\nSemua data terkait (kamar, produk, booking, dll) akan ikut terhapus. Tindakan ini tidak dapat dibatalkan.`)) return;

    try {
      if (store.image_url) {
        const fileName = store.image_url.split("/").pop();
        if (fileName) {
          await supabase.storage.from("store-images").remove([fileName]);
        }
      }

      const { error } = await supabase
        .from("stores")
        .delete()
        .eq("id", store.id);

      if (error) throw error;

      await logActivity({
        actionType: 'deleted',
        entityType: 'Outlet',
        entityId: store.id,
        description: `[Super Admin] Menghapus outlet ${store.name}`,
      });

      toast.success("Outlet berhasil dihapus");
      fetchStores();
    } catch (error: any) {
      toast.error(error.message || "Gagal menghapus outlet");
      console.error(error);
    }
  };

  const handleToggleActive = async (store: Store) => {
    if (!store.is_active && isSubscriptionExpired(store)) {
      toast.error("Outlet sudah expired. Perpanjang tanggal langganan terlebih dahulu untuk mengaktifkan kembali.");
      fetchStores();
      return;
    }

    const newStatus = !store.is_active;
    const actionText = newStatus ? 'mengaktifkan' : 'menonaktifkan (jatuh tempo pembayaran)';
    
    if (!newStatus) {
      // Confirm before deactivating
      if (!confirm(`Yakin ingin menonaktifkan outlet "${store.name}"?\n\nSemua pengguna tidak akan dapat mengakses PMS di outlet ini dan akan melihat pesan jatuh tempo pembayaran.`)) {
        return;
      }
    }
    
    try {
      const { error } = await supabase
        .from("stores")
        .update({ is_active: newStatus })
        .eq("id", store.id);

      if (error) throw error;

      await logActivity({
        actionType: 'updated',
        entityType: 'Outlet',
        entityId: store.id,
        description: `[Super Admin] ${newStatus ? 'Mengaktifkan' : 'Menonaktifkan (jatuh tempo)'} outlet ${store.name}`,
      });

      toast.success(`Outlet berhasil ${newStatus ? 'diaktifkan' : 'dinonaktifkan'}`);
      fetchStores();
    } catch (error: any) {
      console.error("Error toggling store status:", error);
      toast.error(error.message || "Gagal mengubah status outlet");
    }
  };

  const handleCloseDialog = () => {
    setIsDialogOpen(false);
    setEditingStore(null);
    setPreviewUrl(null);
    setFormData({
      name: "",
      description: "",
      location: "",
      image_url: "",
      is_active: true,
      qr_logo_mode: "anka",
      subscription_start_date: "",
      subscription_end_date: "",
      room_limit: "25",
    });
  };

  if (isLoading) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center py-12">
          <AnkaLoadingIcon className="h-8 w-8 text-muted-foreground" />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex justify-between items-center">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5" />
              Kelola Semua Outlet
            </CardTitle>
            <CardDescription>
              Tambah, edit, dan kelola semua outlet dalam sistem
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="icon" onClick={fetchStores} disabled={isLoading}>
              {isLoading ? <AnkaLoadingIcon className="h-4 w-4" /> : <RefreshCw className="h-4 w-4" />}
            </Button>
            <Button onClick={() => setIsDialogOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              Tambah Outlet
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-20">Foto</TableHead>
                <TableHead>Nama Hotel</TableHead>
                <TableHead>Lokasi</TableHead>
                <TableHead>Langganan</TableHead>
                <TableHead className="text-center">Kamar</TableHead>
                <TableHead className="text-center">Produk</TableHead>
                <TableHead className="text-center">User</TableHead>
                <TableHead className="text-center">Status</TableHead>
                <TableHead className="text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stores.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="text-center text-muted-foreground py-8">
                    Belum ada outlet. Klik tombol "Tambah Outlet" untuk menambahkan.
                  </TableCell>
                </TableRow>
              ) : (
                stores.map((store) => {
                  const expired = isSubscriptionExpired(store);
                  const displayedActive = store.is_active && !expired;

                  return (
                  <React.Fragment key={store.id}>
                    <TableRow>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          {store.image_url ? (
                            <img
                              src={store.image_url}
                              alt={store.name}
                              className="w-12 h-12 object-cover rounded-md"
                            />
                          ) : (
                            <div className="w-12 h-12 bg-muted rounded-md flex items-center justify-center">
                              <ImageIcon className="h-6 w-6 text-muted-foreground" />
                            </div>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div
                          className="cursor-pointer hover:text-primary transition-colors"
                          onClick={() => {
                            localStorage.setItem("current_store_id", store.id);
                            navigate("/dashboard");
                          }}
                        >
                          <p className="font-medium hover:underline underline-offset-2">{store.name}</p>
                          {store.description && (
                            <p className="text-sm text-muted-foreground truncate max-w-xs">
                              {store.description}
                            </p>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>{store.location || "-"}</TableCell>
                      <TableCell>
                        {store.subscription_end_date ? (
                          <div
                            className="text-xs space-y-0.5 cursor-pointer hover:bg-muted/50 rounded p-1 -m-1 transition-colors"
                            onClick={() => {
                              setSubscriptionEditStore(store);
                              setRecordSubscriptionPayment(false);
                              setSubscriptionForm({
                                start: store.subscription_start_date || "",
                                end: store.subscription_end_date || "",
                                price: Number(store.subscription_price) || 0,
                              });
                            }}
                            title="Klik untuk edit tanggal langganan"
                          >
                            <div className="flex items-center gap-1">
                              <CalendarClock className="h-3.5 w-3.5 text-muted-foreground" />
                              <span>{format(parseISO(store.subscription_start_date!), "d MMM yyyy", { locale: localeId })}</span>
                            </div>
                            <div className="text-muted-foreground">s/d {format(parseISO(store.subscription_end_date), "d MMM yyyy", { locale: localeId })}</div>
                            {Number(store.subscription_price) > 0 && (
                              <div className="text-[11px] font-medium text-green-600">
                                {new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", minimumFractionDigits: 0 }).format(Number(store.subscription_price))}
                              </div>
                            )}
                            {(() => {
                              const daysLeft = getSubscriptionDaysLeft(store.subscription_end_date) ?? 0;
                              if (daysLeft <= 0) return <Badge variant="destructive" className="text-[10px] px-1.5 py-0">Expired</Badge>;
                              if (daysLeft <= 7) return <Badge variant="destructive" className="text-[10px] px-1.5 py-0">{daysLeft} hari lagi</Badge>;
                              if (daysLeft <= 30) return <Badge className="text-[10px] px-1.5 py-0 bg-amber-500">{daysLeft} hari lagi</Badge>;
                              return <Badge variant="secondary" className="text-[10px] px-1.5 py-0">{daysLeft} hari lagi</Badge>;
                            })()}
                          </div>
                        ) : (
                          <span
                            className="text-xs text-muted-foreground cursor-pointer hover:text-primary hover:underline"
                            onClick={() => {
                              setSubscriptionEditStore(store);
                              setRecordSubscriptionPayment(false);
                              setSubscriptionForm({ start: "", end: "", price: 0 });
                            }}
                          >
                            Belum diatur
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-center">
                        <div
                          className="flex flex-col items-center gap-1 cursor-pointer hover:bg-muted/50 rounded p-1 -m-1 transition-colors"
                          onClick={() => {
                            setRoomLimitEditStore(store);
                            setRoomLimitValue(String(store.room_limit));
                          }}
                          title="Klik untuk edit batas kamar"
                        >
                          <div className="flex items-center justify-center gap-1">
                            <DoorOpen className="h-4 w-4 text-muted-foreground" />
                            <span className={`${(storeStats[store.id]?.rooms || 0) >= store.room_limit ? 'text-destructive font-bold' : ''}`}>
                              {storeStats[store.id]?.rooms || 0}
                            </span>
                            <span className="text-muted-foreground text-xs">/ {store.room_limit}</span>
                          </div>
                          {(storeStats[store.id]?.rooms || 0) >= store.room_limit && (
                            <span className="text-[10px] text-destructive leading-tight text-center max-w-[120px]">
                              Melebihi batas
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-center">
                        <div className="flex items-center justify-center gap-1">
                          <Package className="h-4 w-4 text-muted-foreground" />
                          <span>{storeStats[store.id]?.products || 0}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-center">
                        <div className="flex items-center justify-center gap-1">
                          <Users className="h-4 w-4 text-muted-foreground" />
                          <span>{storeStats[store.id]?.users || 0}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-center">
                        <Switch
                          checked={displayedActive}
                          disabled={expired}
                          onCheckedChange={() => handleToggleActive(store)}
                          title={expired ? "Outlet expired. Perpanjang langganan untuk mengaktifkan kembali." : undefined}
                        />
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex gap-2 justify-end">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setExpandedStoreId(expandedStoreId === store.id ? null : store.id)}
                            title="Kelola Fitur"
                          >
                            <ToggleRight className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleEdit(store)}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleDelete(store)}
                            className="text-destructive hover:text-destructive"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                    {expandedStoreId === store.id && (
                      <TableRow>
                        <TableCell colSpan={9} className="bg-muted/30 p-4">
                          <div className="space-y-2">
                            <div className="flex items-center gap-2 text-sm font-medium">
                              <ToggleRight className="h-4 w-4 text-primary" />
                              Fitur Aktif untuk {store.name}
                            </div>
                            <StoreFeatureToggle storeId={store.id} storeName={store.name} />
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </React.Fragment>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>

      {/* Add/Edit Store Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={handleCloseDialog}>
        <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingStore ? "Edit Outlet" : "Tambah Outlet Baru"}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Image Upload */}
            <div className="space-y-2">
              <Label>Foto Outlet</Label>
              {previewUrl ? (
                <div className="relative w-full h-40 rounded-lg overflow-hidden border">
                  <img
                    src={previewUrl}
                    alt="Preview"
                    className="w-full h-full object-cover"
                  />
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    className="absolute top-2 right-2"
                    onClick={handleRemoveImage}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ) : (
                <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed rounded-lg cursor-pointer hover:bg-muted/50 transition-colors">
                  <div className="flex flex-col items-center justify-center pt-5 pb-6">
                    {uploading ? (
                      <AnkaLoadingIcon className="h-8 w-8 text-muted-foreground" />
                    ) : (
                      <>
                        <Upload className="h-8 w-8 text-muted-foreground mb-2" />
                        <p className="text-sm text-muted-foreground">
                          Klik untuk upload foto
                        </p>
                        <p className="text-xs text-muted-foreground">
                          PNG, JPG (maks. 2MB)
                        </p>
                      </>
                    )}
                  </div>
                  <input
                    type="file"
                    className="hidden"
                    accept="image/*"
                    onChange={handleImageUpload}
                    disabled={uploading}
                  />
                </label>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="name">Nama Outlet *</Label>
              <Input
                id="name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="Contoh: Treebox Malang"
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="description">Deskripsi</Label>
              <Textarea
                id="description"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder="Deskripsi singkat outlet..."
                rows={2}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="location">Lokasi</Label>
              <Input
                id="location"
                value={formData.location}
                onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                placeholder="Contoh: Malang"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="subscription_start_date">Mulai Langganan</Label>
                <Input
                  id="subscription_start_date"
                  type="date"
                  value={formData.subscription_start_date}
                  onChange={(e) => setFormData({ ...formData, subscription_start_date: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="subscription_end_date">Akhir Langganan</Label>
                <Input
                  id="subscription_end_date"
                  type="date"
                  value={formData.subscription_end_date}
                  onChange={(e) => setFormData({ ...formData, subscription_end_date: e.target.value })}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="room_limit">Batas Maksimal Kamar</Label>
              <Input
                id="room_limit"
                type="number"
                min="1"
                value={formData.room_limit}
                onChange={(e) => setFormData({ ...formData, room_limit: e.target.value })}
                placeholder="25"
              />
              <p className="text-xs text-muted-foreground">Jumlah maksimal kamar yang dapat dibuat di outlet ini</p>
            </div>

            <div className="space-y-2">
              <Label>Logo di Tengah QR Kamar</Label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { v: "anka", l: "Logo ANKA" },
                  { v: "outlet", l: "Logo Outlet" },
                  { v: "none", l: "Tanpa Logo" },
                ].map((opt) => (
                  <Button
                    key={opt.v}
                    type="button"
                    size="sm"
                    variant={formData.qr_logo_mode === opt.v ? "default" : "outline"}
                    onClick={() => setFormData({ ...formData, qr_logo_mode: opt.v })}
                  >
                    {opt.l}
                  </Button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">Logo ini tampil di tengah QR barcode kamar outlet ini.</p>
            </div>

            <div className="flex items-center justify-between">
              <Label htmlFor="is_active">Status Aktif</Label>
              <Switch
                id="is_active"
                checked={formData.is_active}
                onCheckedChange={(checked) => setFormData({ ...formData, is_active: checked })}
              />
            </div>

            <div className="flex gap-2 pt-4">
              <Button type="button" variant="outline" onClick={handleCloseDialog} className="flex-1">
                Batal
              </Button>
              <Button type="submit" className="flex-1" disabled={uploading}>
                {editingStore ? "Update" : "Tambah"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Subscription Edit Dialog */}
      <Dialog open={!!subscriptionEditStore} onOpenChange={(open) => !open && setSubscriptionEditStore(null)}>
        <DialogContent className="max-w-md p-0 overflow-hidden">
          <div className="bg-gradient-to-br from-primary/10 via-primary/5 to-transparent px-6 pt-6 pb-4 border-b">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2.5 text-lg">
                <div className="h-9 w-9 rounded-lg bg-primary/15 flex items-center justify-center">
                  <CalendarClock className="h-5 w-5 text-primary" />
                </div>
                <div className="flex flex-col">
                  <span className="text-xs font-normal text-muted-foreground">Edit Langganan</span>
                  <span className="text-base font-semibold">{subscriptionEditStore?.name}</span>
                </div>
              </DialogTitle>
            </DialogHeader>
          </div>

          <div className="p-6 space-y-5">
            {/* Start date */}
            <div className="space-y-2">
              <Label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Mulai Langganan</Label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    className={cn(
                      "w-full justify-start text-left font-normal h-11",
                      !subscriptionForm.start && "text-muted-foreground"
                    )}
                  >
                    <CalendarIcon className="mr-2 h-4 w-4 text-primary" />
                    {subscriptionForm.start
                      ? format(parseISO(subscriptionForm.start), "d MMMM yyyy", { locale: localeId })
                      : "Pilih tanggal mulai"}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={subscriptionForm.start ? parseISO(subscriptionForm.start) : undefined}
                    onSelect={(d) => {
                      if (!d) return;
                      setSubscriptionForm((prev) => ({ ...prev, start: format(d, "yyyy-MM-dd") }));
                    }}
                    initialFocus
                    locale={localeId}
                    className={cn("p-3 pointer-events-auto")}
                  />
                </PopoverContent>
              </Popover>
            </div>

            {/* Quick presets */}
            <div className="space-y-2">
              <Label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Perpanjang Dari Akhir Langganan
              </Label>
              <div className="grid grid-cols-3 gap-2">
                {[1, 2, 3].map((m) => {
                  const base = subscriptionForm.end || subscriptionForm.start;
                  return (
                    <Button
                      key={m}
                      type="button"
                      variant="outline"
                      className={cn("h-11 flex flex-col gap-0.5", !base && "opacity-60")}
                      disabled={!base}
                      onClick={() => {
                        if (!base) return;
                        const end = addMonths(parseISO(base), m);
                        setSubscriptionForm((prev) => ({ ...prev, end: format(end, "yyyy-MM-dd") }));
                      }}
                    >
                      <span className="text-sm font-semibold leading-none">+{m} Bulan</span>
                    </Button>
                  );
                })}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Menambah durasi mulai dari tanggal akhir langganan saat ini.
              </p>
            </div>

            {/* End date - manual pick */}
            <div className="space-y-2">
              <Label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Akhir Langganan</Label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    className={cn(
                      "w-full justify-start text-left font-normal h-11",
                      !subscriptionForm.end && "text-muted-foreground"
                    )}
                  >
                    <CalendarIcon className="mr-2 h-4 w-4 text-primary" />
                    {subscriptionForm.end
                      ? format(parseISO(subscriptionForm.end), "d MMMM yyyy", { locale: localeId })
                      : "Pilih tanggal akhir"}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={subscriptionForm.end ? parseISO(subscriptionForm.end) : undefined}
                    onSelect={(d) => {
                      if (!d) return;
                      setSubscriptionForm((prev) => ({ ...prev, end: format(d, "yyyy-MM-dd") }));
                    }}
                    initialFocus
                    locale={localeId}
                    className={cn("p-3 pointer-events-auto")}
                  />
                </PopoverContent>
              </Popover>
            </div>

            {/* Nominal */}
            <div className="space-y-2">
              <Label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Nominal Langganan</Label>
              <MoneyInput
                value={subscriptionForm.price}
                onChange={(n) => setSubscriptionForm((prev) => ({ ...prev, price: n }))}
                placeholder="0"
                className="h-11"
              />
              <p className="text-[11px] text-muted-foreground">
                Biaya langganan PMS per bulan. Kosongkan (0) jika gratis.
              </p>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/30 p-3">
              <div>
                <Label htmlFor="record-subscription-payment" className="text-sm font-medium">Catat pembayaran lunas</Label>
                <p className="text-xs text-muted-foreground">Aktifkan hanya jika pembayaran PMS sudah diterima.</p>
              </div>
              <Switch id="record-subscription-payment" checked={recordSubscriptionPayment} onCheckedChange={setRecordSubscriptionPayment} />
            </div>

            <div className="flex gap-2 pt-2">
              <Button variant="outline" className="flex-1" onClick={() => setSubscriptionEditStore(null)}>
                Batal
              </Button>
              <Button
                className="flex-1"
                onClick={async () => {
                  if (!subscriptionEditStore) return;
                  try {
                    const { error } = await supabase
                      .from("stores")
                      .update({
                        subscription_start_date: subscriptionForm.start || null,
                        subscription_end_date: subscriptionForm.end || null,
                        subscription_price: subscriptionForm.price || 0,
                      })
                      .eq("id", subscriptionEditStore.id);
                    if (error) throw error;
                    if (recordSubscriptionPayment && subscriptionForm.price > 0) {
                      const { data: { user } } = await supabase.auth.getUser();
                      const { error: paymentError } = await supabase.from("subscription_payments").insert({
                        store_id: subscriptionEditStore.id,
                        feature_key: "pms",
                        feature_name: "PMS",
                        amount: subscriptionForm.price,
                        period_start: subscriptionForm.start || null,
                        period_end: subscriptionForm.end || null,
                        status: "paid",
                        payment_method: "Transfer Bank",
                        paid_at: new Date().toISOString(),
                        created_by: user?.id || null,
                      });
                      if (paymentError) throw paymentError;
                    }
                    await logActivity({
                      actionType: 'updated',
                      entityType: 'Outlet',
                      entityId: subscriptionEditStore.id,
                      description: `[Super Admin] Mengubah data langganan outlet ${subscriptionEditStore.name}`,
                    });
                    toast.success(recordSubscriptionPayment ? "Langganan dan riwayat pembayaran berhasil disimpan" : "Data langganan berhasil diupdate");
                    setSubscriptionEditStore(null);
                    fetchStores();
                  } catch (error: any) {
                    toast.error(error.message || "Gagal mengupdate langganan");
                  }
                }}
              >
                Simpan
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Room Limit Edit Dialog */}
      <Dialog open={!!roomLimitEditStore} onOpenChange={(open) => !open && setRoomLimitEditStore(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <DoorOpen className="h-5 w-5" />
              Batas Kamar - {roomLimitEditStore?.name}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Kamar saat ini: <span className="font-bold">{storeStats[roomLimitEditStore?.id || ""]?.rooms || 0}</span></Label>
            </div>
            <div className="space-y-2">
              <Label htmlFor="room_limit_edit">Batas Maksimal Kamar</Label>
              <Input
                id="room_limit_edit"
                type="number"
                min="1"
                value={roomLimitValue}
                onChange={(e) => setRoomLimitValue(e.target.value)}
              />
            </div>
            <div className="flex gap-2 pt-2">
              <Button variant="outline" className="flex-1" onClick={() => setRoomLimitEditStore(null)}>
                Batal
              </Button>
              <Button
                className="flex-1"
                onClick={async () => {
                  if (!roomLimitEditStore) return;
                  try {
                    const { error } = await supabase
                      .from("stores")
                      .update({ room_limit: parseInt(roomLimitValue) || 25 })
                      .eq("id", roomLimitEditStore.id);
                    if (error) throw error;
                    await logActivity({
                      actionType: 'updated',
                      entityType: 'Outlet',
                      entityId: roomLimitEditStore.id,
                      description: `[Super Admin] Mengubah batas kamar outlet ${roomLimitEditStore.name} menjadi ${roomLimitValue}`,
                    });
                    toast.success("Batas kamar berhasil diupdate");
                    setRoomLimitEditStore(null);
                    fetchStores();
                  } catch (error: any) {
                    toast.error(error.message || "Gagal mengupdate batas kamar");
                  }
                }}
              >
                Simpan
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
