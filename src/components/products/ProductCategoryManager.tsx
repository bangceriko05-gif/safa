import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Check, X, GripVertical, Eye, EyeOff, ArrowUp, ArrowDown } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { useStore } from "@/contexts/StoreContext";

interface Item {
  id: string;
  name: string;
  is_default?: boolean | undefined;
  qty?: number | undefined;
  sort_order?: number | undefined;
  pos_visible?: boolean | undefined;
  show_on_website?: boolean | undefined;
}

interface Props {
  table:
    | "product_categories"
    | "product_brands"
    | "product_collections"
    | "product_materials"
    | "product_storages";
  searchPlaceholder: string;
  onChanged?: (() => void) | undefined;
}

export default function ProductCategoryManager({ table, searchPlaceholder, onChanged }: Props) {
  const { currentStore } = useStore();
  const [items, setItems] = useState<Item[]>([]);
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [dragId, setDragId] = useState<string | null>(null);
  const isCategory = table === "product_categories";
  const isCollection = table === "product_collections";
  const hasVisibilityToggles = isCategory || isCollection;

  const fetchItems = async () => {
    if (!currentStore) return;
    const selectCols =
      table === "product_materials"
        ? "id, name, is_default"
        : isCategory
        ? "id, name, sort_order, pos_visible, show_on_website"
        : isCollection
        ? "id, name, pos_visible, show_on_website"
        : "id, name";
    let query = supabase
      .from(table as any)
      .select(selectCols)
      .eq("store_id", currentStore.id);
    query = isCategory
      ? query.order("sort_order", { ascending: true }).order("name")
      : query.order("name");
    const { data, error } = await query;
    if (error) {
      toast.error("Gagal memuat data");
      return;
    }
    let list: Item[] = (data as any) || [];
    if (table === "product_materials" && list.length) {
      const { data: prods } = await supabase
        .from("products")
        .select("material_id")
        .eq("store_id", currentStore.id);
      const counts: Record<string, number> = {};
      (prods || []).forEach((p: any) => {
        if (p.material_id) counts[p.material_id] = (counts[p.material_id] || 0) + 1;
      });
      list = list.map((i) => ({ ...i, qty: counts[i.id] || 0 }));
    }
    setItems(list);
  };

  useEffect(() => {
    fetchItems();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentStore?.id]);

  const handleAdd = async () => {
    if (!newName.trim() || !currentStore) return;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { error } = await supabase
      .from(table as any)
      .insert([
        {
          name: newName.trim(),
          store_id: currentStore.id,
          created_by: user.id,
          ...(isCategory
            ? { sort_order: items.reduce((m, i) => Math.max(m, i.sort_order || 0), 0) + 1 }
            : {}),
        },
      ]);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Berhasil ditambahkan");
    setNewName("");
    setAdding(false);
    fetchItems();
    onChanged?.();
  };

  const handleUpdate = async (id: string) => {
    if (!editingName.trim()) return;
    const { error } = await supabase
      .from(table as any)
      .update({ name: editingName.trim() })
      .eq("id", id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Berhasil diupdate");
    setEditingId(null);
    fetchItems();
    onChanged?.();
  };

  const handleDelete = async (item: Item) => {
    if (item.is_default) {
      toast.error("Jenis bahan default tidak dapat dihapus");
      return;
    }
    if (!confirm(`Hapus "${item.name}"?`)) return;
    const { error } = await supabase.from(table as any).delete().eq("id", item.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Berhasil dihapus");
    fetchItems();
    onChanged?.();
  };

  const filtered = items.filter((i) =>
    i.name.toLowerCase().includes(search.toLowerCase())
  );

  const persistOrder = async (list: Item[]) => {
    setItems(list);
    await Promise.all(
      list.map((it, idx) =>
        supabase
          .from(table as any)
          .update({ sort_order: idx + 1 })
          .eq("id", it.id)
      )
    );
    onChanged?.();
  };

  const moveItem = (id: string, dir: -1 | 1) => {
    const idx = items.findIndex((i) => i.id === id);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= items.length) return;
    const list = [...items];
    [list[idx]!, list[target]!] = [list[target], list[idx]];
    persistOrder(list);
  };

  const handleDragOverItem = (targetId: string) => {
    if (!dragId || dragId === targetId) return;
    setItems((prev) => {
      const from = prev.findIndex((i) => i.id === dragId);
      const to = prev.findIndex((i) => i.id === targetId);
      if (from < 0 || to < 0) return prev;
      const list = [...prev];
      const [moved] = list.splice(from, 1);
      list.splice(to, 0, moved);
      return list;
    });
  };

  const handleDrop = () => {
    if (!dragId) return;
    setDragId(null);
    persistOrder(items);
  };

  const toggleVisible = async (item: Item) => {
    const next = !(item.pos_visible ?? true);
    setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, pos_visible: next } : i)));
    const { error } = await supabase
      .from(table as any)
      .update({ pos_visible: next })
      .eq("id", item.id);
    if (error) {
      toast.error("Gagal mengubah tampilan");
      fetchItems();
      return;
    }
    toast.success(next ? "Tampil di POS" : "Disembunyikan dari POS");
    onChanged?.();
  };

  const toggleWebsite = async (item: Item) => {
    const next = !(item.show_on_website ?? true);
    setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, show_on_website: next } : i)));
    const { error } = await supabase
      .from(table as any)
      .update({ show_on_website: next })
      .eq("id", item.id);
    if (error) {
      toast.error("Gagal mengubah tampilan website");
      fetchItems();
      return;
    }
    toast.success(next ? "Tampil di website" : "Disembunyikan dari website");
    onChanged?.();
  };

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={searchPlaceholder}
          className="flex-1"
        />
        <Button onClick={() => setAdding(true)}>
          <Plus className="mr-2 h-4 w-4" />
          Tambah
        </Button>
      </div>

      {isCategory && (
        <p className="text-xs text-muted-foreground">
          Geser kategori untuk mengatur urutan tampil di POS, dan gunakan tombol aktif/nonaktif
          untuk menampilkan / menyembunyikan kategori.
        </p>
      )}

      {hasVisibilityToggles && items.length > 0 && (
        <div
          className={`grid gap-2 px-3 py-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground ${
            isCategory
              ? "grid-cols-[40px_1fr_92px_92px_80px]"
              : "grid-cols-[1fr_92px_92px_80px]"
          }`}
        >
          {isCategory && <span />}
          <span />
          <span className="text-center leading-tight">Tampil di Website</span>
          <span className="text-center leading-tight">Tampil di POS</span>
          <span />
        </div>
      )}

      <div className="border rounded-md divide-y max-h-[55vh] overflow-y-auto">
        {adding && (
          <div className="flex items-center gap-2 p-3">
            <Input
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nama baru..."
              onKeyDown={(e) => {
                if (e.key === "Enter") handleAdd();
                if (e.key === "Escape") {
                  setAdding(false);
                  setNewName("");
                }
              }}
              className="flex-1"
            />
            <Button size="icon" variant="outline" onClick={handleAdd}>
              <Check className="h-4 w-4" />
            </Button>
            <Button
              size="icon"
              variant="outline"
              onClick={() => {
                setAdding(false);
                setNewName("");
              }}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        )}

        {filtered.length === 0 && !adding ? (
          <div className="p-6 text-center text-sm text-muted-foreground">
            Belum ada data
          </div>
        ) : (
          filtered.map((item) => (
            <div
              key={item.id}
              draggable={isCategory && !search && editingId !== item.id}
              onDragStart={() => setDragId(item.id)}
              onDragEnd={() => {
                if (isCategory) handleDrop();
              }}
              onDragOver={(e) => {
                if (!isCategory) return;
                e.preventDefault();
                handleDragOverItem(item.id);
              }}
              onDrop={(e) => {
                if (!isCategory) return;
                e.preventDefault();
                handleDrop();
              }}
               className={`${
                 hasVisibilityToggles
                   ? "grid items-center gap-2 p-3"
                   : "flex items-center gap-2 p-3"
               } ${
                 isCategory
                   ? "grid-cols-[40px_1fr_92px_92px_80px]"
                   : hasVisibilityToggles
                   ? "grid-cols-[1fr_92px_92px_80px]"
                   : ""
               } ${isCategory && dragId === item.id ? "opacity-50 ring-1 ring-primary/40" : ""} ${
                 hasVisibilityToggles && item.pos_visible === false ? "bg-muted/40" : ""
               }`}
            >
              {isCategory && editingId !== item.id && (
                <div className="flex items-center gap-1">
                  <GripVertical className="h-4 w-4 text-muted-foreground cursor-grab" />
                  <div className="flex flex-col">
                    <button
                      type="button"
                      onClick={() => moveItem(item.id, -1)}
                      className="text-muted-foreground hover:text-foreground"
                      title="Naikkan"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveItem(item.id, 1)}
                      className="text-muted-foreground hover:text-foreground"
                      title="Turunkan"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              )}
              {editingId === item.id ? (
                <>
                  {isCategory && <span />}
                  <Input
                    autoFocus
                    value={editingName}
                    onChange={(e) => setEditingName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleUpdate(item.id);
                      if (e.key === "Escape") setEditingId(null);
                    }}
                    className={`${hasVisibilityToggles ? "col-span-3" : "flex-1"}`}
                  />
                  <div className="flex items-center justify-end gap-1">
                    <Button
                      size="icon"
                      variant="outline"
                      onClick={() => handleUpdate(item.id)}
                    >
                      <Check className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="outline"
                      onClick={() => setEditingId(null)}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <span className={`text-sm ${hasVisibilityToggles ? "truncate" : "flex-1"}`}>
                    {item.name}
                    {hasVisibilityToggles && item.pos_visible === false && (
                      <span className="ml-2 text-[10px] uppercase text-muted-foreground">
                        (disembunyikan)
                      </span>
                    )}
                    {table === "product_materials" && (
                      <span className="ml-2 text-xs text-muted-foreground">
                        (qty. {item.qty || 0} produk)
                      </span>
                    )}
                    {item.is_default && (
                      <span className="ml-2 text-[10px] uppercase text-muted-foreground">(default)</span>
                    )}
                  </span>
                  {hasVisibilityToggles && (
                    <>
                      <div className="flex items-center justify-center gap-1">
                        <Switch
                          checked={item.show_on_website ?? true}
                          onCheckedChange={() => toggleWebsite(item)}
                          aria-label="Tampilkan di Website"
                        />
                        {item.show_on_website === false ? (
                          <EyeOff className="h-4 w-4 text-muted-foreground" />
                        ) : (
                          <Eye className="h-4 w-4 text-muted-foreground" />
                        )}
                      </div>
                      <div className="flex items-center justify-center gap-1">
                        <Switch
                          checked={item.pos_visible ?? true}
                          onCheckedChange={() => toggleVisible(item)}
                          aria-label="Tampilkan di POS"
                        />
                        {item.pos_visible === false ? (
                          <EyeOff className="h-4 w-4 text-muted-foreground" />
                        ) : (
                          <Eye className="h-4 w-4 text-muted-foreground" />
                        )}
                      </div>
                    </>
                  )}
                  {!item.is_default && (
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => {
                          setEditingId(item.id);
                          setEditingName(item.name);
                        }}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => handleDelete(item)}
                        className="text-destructive hover:text-destructive"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  )}
                </>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}