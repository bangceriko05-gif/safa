import AnkaLoadingIcon from "@/components/AnkaLoadingIcon";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ArrowLeft, Plus, Star, Trash2, Upload, Settings2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { useStore } from "@/contexts/StoreContext";
import { usePermissions } from "@/hooks/usePermissions";
import { logActivity } from "@/utils/activityLogger";
import ProductCategoryManager from "./ProductCategoryManager";
import ProductVariantsTab from "./ProductVariantsTab";
import ProductPriceTiersTab from "./ProductPriceTiersTab";
import ProductRecipeTab from "./ProductRecipeTab";
import ProductUnitConversionTab from "./ProductUnitConversionTab";

const formatThousand = (n: number) =>
  n && n > 0 ? Number(n).toLocaleString("id-ID") : "";
const parseThousand = (s: string) => {
  const digits = String(s).replace(/\D/g, "");
  return digits ? parseInt(digits, 10) : 0;
};

export interface EditorProduct {
  id?: string | undefined;
  name: string;
  sku: string;
  barcode: string;
  category_id: string | null;
  collection_id: string | null;
  brand_id: string | null;
  material_id: string | null;
  storage_id: string | null;
  unit_id: string | null;
  purchase_price: number;
  price: number;
  track_inventory: boolean;
  stock_qty: number;
  min_stock: number;
  is_active: boolean;
  tax_enabled: boolean;
  tax_mode: "include" | "exclude";
  show_on_website: boolean;
  is_featured: boolean;
  images: string[];
  description?: string | undefined;
  dynamic_price?: boolean | undefined;
}

interface Props {
  productId: string | null;
  copyMode?: boolean | undefined;
  onClose: () => void;
  onSaved: () => void;
}

const empty: EditorProduct = {
  name: "",
  sku: "",
  barcode: "",
  category_id: null,
  collection_id: null,
  brand_id: null,
  material_id: null,
  storage_id: null,
  unit_id: null,
  purchase_price: 0,
  price: 0,
  track_inventory: true,
  stock_qty: 0,
  min_stock: 0,
  is_active: true,
  tax_enabled: false,
  tax_mode: "exclude",
  show_on_website: false,
  is_featured: false,
  images: [],
  description: "",
  dynamic_price: false,
};

export default function ProductEditorModal({ productId, copyMode = false, onClose, onSaved }: Props) {
  const { currentStore } = useStore();
  const { hasPermission, loading: permissionLoading } = usePermissions();
  const [tab, setTab] = useState("edit");
  const [data, setData] = useState<EditorProduct>(empty);
  const [initialData, setInitialData] = useState<EditorProduct>(empty);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [brands, setBrands] = useState<{ id: string; name: string }[]>([]);
  const [collections, setCollections] = useState<{ id: string; name: string }[]>([]);
  const [materials, setMaterials] = useState<{ id: string; name: string }[]>([]);
  const [storages, setStorages] = useState<{ id: string; name: string }[]>([]);
  const [units, setUnits] = useState<{ id: string; name: string }[]>([]);
  const [savedId, setSavedId] = useState<string | null>(copyMode ? null : productId);
  const originalNameRef = useRef<string>("");
  const originalSkuRef = useRef<string>("");
  const [copySyncImages, setCopySyncImages] = useState(true);
  const [managerTable, setManagerTable] = useState<
    null | "product_categories" | "product_brands" | "product_collections" | "product_materials" | "product_storages"
  >(null);

  const managerLabels: Record<string, string> = {
    product_categories: "Kelola Kategori",
    product_brands: "Kelola Brand",
    product_collections: "Kelola Koleksi",
    product_materials: "Kelola Jenis Bahan",
    product_storages: "Kelola Penyimpanan",
  };
  const canCreate = hasPermission("create_products");
  const canUpdate = hasPermission("manage_products");
  const canDelete = hasPermission("delete_products");
  const canSaveCurrent = savedId ? canUpdate : canCreate;

  const deepEqual = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);
  const isDirty = useMemo(() => {
    const baseChanged = !deepEqual(data, initialData);
    const copySyncChanged = copyMode ? copySyncImages !== true : false;
    return baseChanged || copySyncChanged;
  }, [data, initialData, copyMode, copySyncImages]);

  const loadProduct = async () => {
    if (!productId) {
      setData(empty);
      setInitialData(empty);
      setSavedId(null);
      return;
    }
    setLoading(true);
    const { data: p } = await supabase
      .from("products")
      .select("*")
      .eq("id", productId)
      .maybeSingle();
    if (p) {
      const loaded: EditorProduct = {
        id: copyMode ? undefined : p.id,
        name: p.name ?? "",
        sku: (p as any).sku ?? "",
        barcode: (p as any).barcode ?? "",
        category_id: (p as any).category_id ?? null,
        collection_id: (p as any).collection_id ?? null,
        brand_id: (p as any).brand_id ?? null,
        material_id: (p as any).material_id ?? null,
        storage_id: (p as any).storage_id ?? null,
        unit_id: (p as any).unit_id ?? null,
        purchase_price: Number((p as any).purchase_price ?? 0),
        price: Number(p.price ?? 0),
        track_inventory: (p as any).track_inventory ?? true,
        stock_qty: Number(p.stock_qty ?? 0),
        min_stock: Number((p as any).min_stock ?? 0),
        is_active: (p as any).is_active ?? true,
        tax_enabled: (p as any).tax_enabled ?? false,
        tax_mode: ((p as any).tax_mode ?? "exclude") as "include" | "exclude",
        show_on_website: (p as any).show_on_website ?? false,
        is_featured: (p as any).is_featured ?? false,
        images: Array.isArray((p as any).images) ? (p as any).images : [],
        description: (p as any).description ?? "",
        dynamic_price: (p as any).dynamic_price ?? false,
      };
      setData(loaded);
      setInitialData(loaded);
      setSavedId(copyMode ? null : p.id);
      originalNameRef.current = copyMode ? "" : (p.name ?? "").trim().toLowerCase();
      originalSkuRef.current = copyMode ? "" : ((p as any).sku ?? "").trim().toLowerCase();
    }
    setLoading(false);
  };

  const loadOptions = async () => {
    if (!currentStore) return;
    const [{ data: cats }, { data: brs }, { data: cols }, { data: mats }, { data: stos }] = await Promise.all([
      supabase
        .from("product_categories")
        .select("id, name")
        .eq("store_id", currentStore.id)
        .order("name"),
      supabase
        .from("product_brands")
        .select("id, name")
        .eq("store_id", currentStore.id)
        .order("name"),
      supabase
        .from("product_collections" as any)
        .select("id, name")
        .eq("store_id", currentStore.id)
        .order("name"),
      supabase
        .from("product_materials" as any)
        .select("id, name")
        .eq("store_id", currentStore.id)
        .order("name"),
      supabase
        .from("product_storages" as any)
        .select("id, name")
        .eq("store_id", currentStore.id)
        .order("name"),
    ]);
    setCategories(cats || []);
    setBrands(brs || []);
    setCollections((cols as any) || []);
    setMaterials((mats as any) || []);
    setStorages((stos as any) || []);
    const { data: us } = await supabase
      .from("product_units" as any)
      .select("id, name")
      .eq("store_id", currentStore.id)
      .order("name");
    setUnits(((us as any) || []) as any);
  };

  useEffect(() => {
    setTab("edit");
    setSavedId(copyMode ? null : productId);
    loadProduct();
    loadOptions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId, currentStore?.id, copyMode]);

  const handleUpload = async (files: FileList | null) => {
    if (!files || files.length === 0 || !currentStore) return;
    setUploading(true);
    try {
      const newUrls: string[] = [];
      for (const file of Array.from(files)) {
        if (file.size > 5 * 1024 * 1024) {
          toast.error(`${file.name} terlalu besar (max 5MB)`);
          continue;
        }
        const ext = file.name.split(".").pop();
        const path = `${currentStore.id}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
        const { error } = await supabase.storage
          .from("product-images")
          .upload(path, file, { cacheControl: "3600", upsert: false });
        if (error) {
          toast.error(error.message);
          continue;
        }
        const { data: pub } = supabase.storage.from("product-images").getPublicUrl(path);
        newUrls.push(pub.publicUrl);
      }
      setData((prev) => ({ ...prev, images: [...prev.images, ...newUrls] }));
    } finally {
      setUploading(false);
    }
  };

  const removeImage = (idx: number) => {
    setData((prev) => ({
      ...prev,
      images: prev.images.filter((_, i) => i !== idx),
    }));
  };

  const setMain = (idx: number) => {
    setData((prev) => {
      const arr = [...prev.images];
      const [m] = arr.splice(idx, 1);
      return { ...prev, images: [m, ...arr] };
    });
  };

  const handleSave = async () => {
    if (!canSaveCurrent) {
      toast.error(savedId ? "Anda tidak memiliki permission ubah produk" : "Anda tidak memiliki permission tambah produk");
      return;
    }
    if (!currentStore) {
      toast.error("Pilih cabang terlebih dahulu");
      return;
    }
    if (!data.name.trim()) {
      toast.error("Nama produk wajib diisi");
      return;
    }
    // Harga beli tidak wajib
    // Duplicate validation (same store)
    {
      const trimmedName = data.name.trim();
      const trimmedSku = data.sku.trim();
      const nameChanged = !savedId || trimmedName.toLowerCase() !== originalNameRef.current;
      const skuChanged = !savedId || trimmedSku.toLowerCase() !== originalSkuRef.current;
      if (nameChanged) {
      let nameQ = supabase
        .from("products")
        .select("id, name, sku")
        .eq("store_id", currentStore.id)
        .ilike("name", trimmedName);
      if (savedId) nameQ = nameQ.neq("id", savedId);
      const { data: nameDup } = await nameQ.limit(1);
      if (nameDup && nameDup.length > 0) {
        toast.error(`Nama produk "${trimmedName}" sudah ada di cabang ini`);
        return;
      }
      }
      if (trimmedSku && skuChanged) {
        let skuQ = supabase
          .from("products")
          .select("id, sku")
          .eq("store_id", currentStore.id)
          .eq("sku", trimmedSku);
        if (savedId) skuQ = skuQ.neq("id", savedId);
        const { data: skuDup } = await skuQ.limit(1);
        if (skuDup && skuDup.length > 0) {
          toast.error(`SKU "${trimmedSku}" sudah digunakan produk lain`);
          return;
        }
      }
    }
    setSaving(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Belum login");

      const payload: any = {
        name: data.name.trim(),
        sku: data.sku.trim() || null,
        barcode: data.barcode.trim() || null,
        category_id: data.category_id,
        collection_id: data.collection_id,
        brand_id: data.brand_id,
        material_id: data.material_id,
        storage_id: data.storage_id,
        unit_id: data.unit_id,
        purchase_price: Number(data.purchase_price) || 0,
        price: Number(data.price) || 0,
        track_inventory: data.track_inventory,
        stock_qty: Number(data.stock_qty) || 0,
        min_stock: Number(data.min_stock) || 0,
        is_active: data.is_active,
        tax_enabled: data.tax_enabled,
        tax_mode: data.tax_mode,
        show_on_website: data.show_on_website,
        is_featured: data.is_featured,
        images: copyMode && !copySyncImages ? [] : data.images,
        description: data.description?.trim() || null,
        dynamic_price: !!data.dynamic_price,
      };

      let id = savedId;
      if (id) {
        const { data: updated, error } = await supabase
          .from("products")
          .update(payload)
          .eq("id", id)
          .select("id")
          .maybeSingle();
        if (error) throw error;
        if (!updated) throw new Error("Produk tidak diperbarui. Periksa permission ubah produk dan akses toko.");
        await logActivity({
          actionType: "updated",
          entityType: "Produk",
          entityId: id,
          description: `Mengubah produk ${payload.name}`,
          storeId: currentStore.id,
        });
        toast.success("Produk berhasil diperbarui");
        setInitialData({ ...data });
      } else {
        const { data: created, error } = await supabase
          .from("products")
          .insert([{ ...payload, store_id: currentStore.id, created_by: user.id }])
          .select()
          .single();
        if (error) throw error;
        id = created.id;
        setSavedId(id);
        const createdData = { ...data, id };
        setData(createdData);
        setInitialData(createdData);
        await logActivity({
          actionType: "created",
          entityType: "Produk",
          entityId: id!,
          description: `Menambahkan produk ${payload.name}`,
          storeId: currentStore.id,
        });
        toast.success("Produk berhasil ditambahkan");
      }
      onSaved();
    } catch (e: any) {
      toast.error(e.message || "Gagal menyimpan");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!savedId) return;
    if (!canDelete) {
      toast.error("Anda tidak memiliki permission hapus produk");
      return;
    }
    if (!confirm(`Hapus produk "${data.name}"?`)) return;
    const { data: deleted, error } = await supabase
      .from("products")
      .delete()
      .eq("id", savedId)
      .select("id")
      .maybeSingle();
    if (error) {
      toast.error(error.message);
      return;
    }
    if (!deleted) {
      toast.error("Produk tidak terhapus. Periksa permission hapus produk dan akses toko.");
      return;
    }
    await logActivity({
      actionType: "deleted",
      entityType: "Produk",
      entityId: savedId,
      description: `Menghapus produk ${data.name}`,
      storeId: currentStore?.id,
    });
    toast.success("Produk dihapus");
    onSaved();
    onClose();
  };

  return (
    <div className="w-full">
      <div className="border-b bg-card rounded-t-xl">
        <div className="flex min-w-0 items-center gap-3 px-4 py-4 sm:px-6">
          <Button variant="ghost" size="icon" onClick={onClose}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <h2 className="min-w-0 truncate text-lg font-semibold sm:text-xl">
            {copyMode
              ? `Katalog Produk / Product Copy`
              : savedId
              ? `Edit Produk: ${data.name || "-"}`
              : "Tambah Produk Baru"}
          </h2>
        </div>
      </div>

      <div className="px-4 py-6 sm:px-6">
          {copyMode && (
            <div className="mb-4 flex items-center gap-3 p-3 border rounded-md bg-muted/30">
              <div className="flex-1">
                <div className="font-medium">Salin Foto</div>
                <div className="text-xs text-muted-foreground">
                  Salin foto dari produk asli
                </div>
              </div>
              <Switch
                checked={copySyncImages}
                onCheckedChange={setCopySyncImages}
              />
              <span className="text-sm w-8">{copySyncImages ? "Ya" : "Tidak"}</span>
            </div>
          )}
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="flex h-auto w-full justify-start gap-1 overflow-x-auto bg-muted p-1 [&>button]:min-w-fit [&>button]:flex-1 [&>button]:px-3">
              <TabsTrigger value="edit">Profil</TabsTrigger>
              <TabsTrigger value="variants">Varian</TabsTrigger>
              <TabsTrigger value="recipe">Bahan/Resep</TabsTrigger>
              <TabsTrigger value="tiers">Tingkatan Harga</TabsTrigger>
              <TabsTrigger value="units">Satuan</TabsTrigger>
            </TabsList>

            {/* EDIT */}
            <TabsContent value="edit" className="mt-6 space-y-6">
              {/* Images */}
              <div className="space-y-2">
                <Label>Gambar Produk (Katalog)</Label>
                <div className="flex flex-wrap gap-3">
                  {data.images.map((url, idx) => (
                    <div
                      key={idx}
                      className="relative w-32 h-32 rounded-md border overflow-hidden bg-muted group"
                    >
                      <img src={url} alt="" className="w-full h-full object-cover" />
                      {idx === 0 && (
                        <span className="absolute top-1 left-1 bg-primary text-primary-foreground text-[10px] px-2 py-0.5 rounded inline-flex items-center gap-1">
                          <Star className="h-3 w-3" /> Utama
                        </span>
                      )}
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-1">
                        {idx !== 0 && (
                          <Button
                            type="button"
                            size="icon"
                            variant="secondary"
                            onClick={() => setMain(idx)}
                            className="h-7 w-7"
                          >
                            <Star className="h-3 w-3" />
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="icon"
                          variant="destructive"
                          onClick={() => removeImage(idx)}
                          className="h-7 w-7"
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                  ))}
                  <label className="w-32 h-32 rounded-md border-2 border-dashed flex flex-col items-center justify-center text-xs text-muted-foreground cursor-pointer hover:bg-muted/50">
                    {uploading ? (
                      <AnkaLoadingIcon className="h-5 w-5" />
                    ) : (
                      <>
                        <Upload className="h-5 w-5 mb-1" />
                        Upload Gambar
                      </>
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={(e) => handleUpload(e.target.files)}
                    />
                  </label>
                </div>
                <p className="text-xs text-muted-foreground">
                  Format: JPG, PNG, WebP. Max 5MB per gambar.
                </p>
              </div>

              {/* Basic info */}
              <div className="space-y-2">
                <Label>
                  Nama Produk <span className="text-destructive">*</span>
                </Label>
                <Input
                  value={data.name}
                  onChange={(e) => setData({ ...data, name: e.target.value })}
                  placeholder="Nama produk"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>SKU</Label>
                  <Input
                    value={data.sku}
                    onChange={(e) => setData({ ...data, sku: e.target.value })}
                    placeholder="SKU"
                  />
                </div>
                <div className="space-y-2">
                  <Label>Barcode</Label>
                  <Input
                    value={data.barcode}
                    onChange={(e) => setData({ ...data, barcode: e.target.value })}
                    placeholder="8991234567890"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Kategori</Label>
                  <div className="flex gap-2">
                  <Select
                    value={data.category_id ?? "none"}
                    onValueChange={(v) =>
                      setData({ ...data, category_id: v === "none" ? null : v })
                    }
                  >
                    <SelectTrigger className="flex-1">
                      <SelectValue placeholder="Pilih kategori" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">— Tidak ada —</SelectItem>
                      {categories.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button type="button" variant="outline" size="icon" onClick={() => setManagerTable("product_categories")} title="Kelola Kategori">
                    <Settings2 className="h-4 w-4" />
                  </Button>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Koleksi</Label>
                  <div className="flex gap-2">
                  <Select
                    value={data.collection_id ?? "none"}
                    onValueChange={(v) =>
                      setData({ ...data, collection_id: v === "none" ? null : v })
                    }
                  >
                    <SelectTrigger className="flex-1">
                      <SelectValue placeholder="Pilih koleksi" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">— Tidak ada —</SelectItem>
                      {collections.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button type="button" variant="outline" size="icon" onClick={() => setManagerTable("product_collections")} title="Kelola Koleksi">
                    <Settings2 className="h-4 w-4" />
                  </Button>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Brand</Label>
                  <div className="flex gap-2">
                  <Select
                    value={data.brand_id ?? "none"}
                    onValueChange={(v) =>
                      setData({ ...data, brand_id: v === "none" ? null : v })
                    }
                  >
                    <SelectTrigger className="flex-1">
                      <SelectValue placeholder="Pilih brand" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">— Tidak ada —</SelectItem>
                      {brands.map((b) => (
                        <SelectItem key={b.id} value={b.id}>
                          {b.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button type="button" variant="outline" size="icon" onClick={() => setManagerTable("product_brands")} title="Kelola Brand">
                    <Settings2 className="h-4 w-4" />
                  </Button>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Jenis Bahan</Label>
                  <div className="flex gap-2">
                  <Select
                    value={data.material_id ?? "none"}
                    onValueChange={(v) =>
                      setData({ ...data, material_id: v === "none" ? null : v })
                    }
                  >
                    <SelectTrigger className="flex-1">
                      <SelectValue placeholder="Pilih jenis bahan" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">— Tidak ada —</SelectItem>
                      {materials.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button type="button" variant="outline" size="icon" onClick={() => setManagerTable("product_materials")} title="Kelola Jenis Bahan">
                    <Settings2 className="h-4 w-4" />
                  </Button>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Penyimpanan</Label>
                  <div className="flex gap-2">
                  <Select
                    value={data.storage_id ?? "none"}
                    onValueChange={(v) =>
                      setData({ ...data, storage_id: v === "none" ? null : v })
                    }
                  >
                    <SelectTrigger className="flex-1">
                      <SelectValue placeholder="Pilih lokasi penyimpanan" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">— Tidak ada —</SelectItem>
                      {storages.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button type="button" variant="outline" size="icon" onClick={() => setManagerTable("product_storages")} title="Kelola Penyimpanan">
                    <Settings2 className="h-4 w-4" />
                  </Button>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Satuan</Label>
                  <Select
                    value={data.unit_id ?? "none"}
                    onValueChange={(v) =>
                      setData({ ...data, unit_id: v === "none" ? null : v })
                    }
                  >
                    <SelectTrigger className="flex-1">
                      <SelectValue placeholder="Pilih satuan umum (mis. pcs, botol, kg)" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">— Tidak ada —</SelectItem>
                      {units.map((u) => (
                        <SelectItem key={u.id} value={u.id}>
                          {u.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Harga Beli</Label>
                  <Input
                    inputMode="numeric"
                    value={formatThousand(data.purchase_price)}
                    onChange={(e) =>
                      setData({ ...data, purchase_price: parseThousand(e.target.value) })
                    }
                    placeholder="0"
                  />
                </div>
                <div className="space-y-2">
                  <Label>Harga Jual</Label>
                  <Input
                    inputMode="numeric"
                    value={formatThousand(data.price)}
                    onChange={(e) =>
                      setData({ ...data, price: parseThousand(e.target.value) })
                    }
                    placeholder="0"
                  />
                </div>
              </div>

              {/* Inventory & featured toggles */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="flex items-center justify-between rounded-md border p-3">
                  <div>
                    <p className="font-medium text-sm">Aktifkan Inventori Stok</p>
                    <p className="text-xs text-muted-foreground">
                      Lacak stok produk ini secara otomatis.
                    </p>
                  </div>
                  <Switch
                    checked={data.track_inventory}
                    onCheckedChange={(v) => setData({ ...data, track_inventory: v })}
                  />
                </div>
                <div className="flex items-center justify-between rounded-md border p-3">
                  <div>
                    <p className="font-medium text-sm">Produk Terbaik</p>
                    <p className="text-xs text-muted-foreground">
                      Akan tampil di halaman depan website.
                    </p>
                  </div>
                  <Switch
                    checked={data.is_featured}
                    onCheckedChange={(v) => setData({ ...data, is_featured: v })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Qty Stok</Label>
                  <Input
                    type="number"
                    value={data.stock_qty}
                    disabled={data.track_inventory}
                    readOnly={data.track_inventory}
                    onChange={(e) =>
                      setData({ ...data, stock_qty: Number(e.target.value) })
                    }
                    title={data.track_inventory ? "Stok dihitung otomatis dari produk masuk & keluar" : undefined}
                  />
                  {data.track_inventory && (
                    <p className="text-xs text-muted-foreground">
                      Stok dihitung otomatis dari produk masuk & keluar.
                    </p>
                  )}
                </div>
                <div className="space-y-2">
                  <Label>Peringatan Stok</Label>
                  <Input
                    type="number"
                    value={data.min_stock}
                    onChange={(e) =>
                      setData({ ...data, min_stock: Number(e.target.value) })
                    }
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label>Deskripsi</Label>
                <Textarea
                  value={data.description ?? ""}
                  onChange={(e) => setData({ ...data, description: e.target.value })}
                  placeholder="Deskripsi produk (opsional)"
                  rows={3}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="flex items-center justify-between rounded-md border p-3">
                  <div>
                    <p className="font-medium text-sm">Harga Dinamis</p>
                    <p className="text-xs text-muted-foreground">
                      Harga bisa diubah di POS.
                    </p>
                  </div>
                  <Switch
                    checked={!!data.dynamic_price}
                    onCheckedChange={(v) => setData({ ...data, dynamic_price: v })}
                  />
                </div>
                <div className="flex items-center justify-between rounded-md border p-3">
                  <div>
                    <p className="font-medium text-sm">Produk Aktif</p>
                    <p className="text-xs text-muted-foreground">Tampil di POS / penjualan.</p>
                  </div>
                  <Switch
                    checked={data.is_active}
                    onCheckedChange={(v) => setData({ ...data, is_active: v })}
                  />
                </div>
                <div className="flex items-center justify-between rounded-md border p-3">
                  <div className="w-full space-y-2">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="font-medium text-sm">Aktifkan PPN</p>
                        <p className="text-xs text-muted-foreground">
                          Kenakan pajak PPN pada produk ini.
                        </p>
                      </div>
                      <Switch
                        checked={data.tax_enabled}
                        onCheckedChange={(v) => setData({ ...data, tax_enabled: v })}
                      />
                    </div>
                    {data.tax_enabled && (
                      <Select
                        value={data.tax_mode}
                        onValueChange={(v) =>
                          setData({ ...data, tax_mode: v as "include" | "exclude" })
                        }
                      >
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="include">Include (sudah termasuk harga)</SelectItem>
                          <SelectItem value="exclude">Exclude (ditambahkan ke harga)</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                </div>
                <div className="flex items-center justify-between rounded-md border p-3">
                  <div>
                    <p className="font-medium text-sm">Aktifkan di Website</p>
                    <p className="text-xs text-muted-foreground">
                      Tampilkan di katalog publik.
                    </p>
                  </div>
                  <Switch
                    checked={data.show_on_website}
                    onCheckedChange={(v) => setData({ ...data, show_on_website: v })}
                  />
                </div>
              </div>

              {/* Footer */}
              <div className="flex flex-col-reverse md:flex-row md:items-center md:justify-between gap-2 pt-4 border-t">
                <div>
                  {savedId && canDelete && (
                    <Button variant="destructive" onClick={handleDelete}>
                      <Trash2 className="mr-2 h-4 w-4" /> Hapus Produk
                    </Button>
                  )}
                </div>
                <div className="flex gap-2 justify-end">
                  <Button variant="outline" onClick={onClose}>
                    Batal
                  </Button>
                  <Button onClick={handleSave} disabled={saving || loading || permissionLoading || !canSaveCurrent || !isDirty}>
                    {saving ? <AnkaLoadingIcon className="mr-2 h-4 w-4" /> : null}
                    Simpan
                  </Button>
                </div>
              </div>
            </TabsContent>

            <TabsContent value="variants" className="mt-6">
              <ProductVariantsTab productId={savedId} />
            </TabsContent>

            <TabsContent value="recipe" className="mt-6">
              <ProductRecipeTab productId={savedId} productPrice={data.price} />
            </TabsContent>

            <TabsContent value="tiers" className="mt-6">
              <ProductPriceTiersTab productId={savedId} />
            </TabsContent>

            <TabsContent value="units" className="mt-6">
              <ProductUnitConversionTab productId={savedId} />
            </TabsContent>
          </Tabs>
      </div>

      <Dialog open={managerTable !== null} onOpenChange={(o) => !o && setManagerTable(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{managerTable ? managerLabels[managerTable] : ""}</DialogTitle>
          </DialogHeader>
          {managerTable && (
            <ProductCategoryManager
              table={managerTable}
              searchPlaceholder={`Cari ${managerLabels[managerTable]!.replace("Kelola ", "").toLowerCase()}...`}
              onChanged={loadOptions}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}