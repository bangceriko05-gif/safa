import RetainedReportPanel from "./RetainedReportPanel";
import { useState, useEffect, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { format } from "date-fns";
import { id as localeId } from "date-fns/locale";
import { useStore } from "@/contexts/StoreContext";
import { ShoppingCart, Download, Search, Copy, FileText } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import ReportDateFilter, { ReportTimeRange, getDateRange, getDateRangeDisplay } from "./ReportDateFilter";
import { DateRange } from "react-day-picker";
import { exportToExcel, getExportFileName } from "@/utils/reportExport";
import { toast } from "sonner";
import { getReportCache, setReportCache } from "@/utils/reportCache";
import MonthlyPurchaseAnalysis from "./MonthlyPurchaseAnalysis";
import ReportPagination, { usePagination } from "./ReportPagination";
import useReportColumnFilters, { ReportFilterColumn } from "./useReportColumnFilters";

type SubView = "active" | "cancelled" | "items" | "monthly";

interface PurchaseRow {
  id: string;
  bid: string;
  date: string;
  supplier_name: string | null;
  amount: number;
  payment_method: string | null;
  process_status: string;
  notes: string | null;
  payment_proof_url?: string | null | undefined;
}

interface PurchaseItemRow {
  purchase_id: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  subtotal: number;
}

const purchaseColumns: ReportFilterColumn[] = [
  { key: "bid", label: "BID" }, { key: "date", label: "Tanggal", date: true },
  { key: "item", label: "Item" }, { key: "quantity", label: "Jumlah", numeric: true },
  { key: "amount", label: "Total", numeric: true, currency: true },
  { key: "payment_method", label: "Metode Bayar" }, { key: "proof", label: "Nota" },
  { key: "process_status", label: "Status" },
];
const purchaseItemColumns: ReportFilterColumn[] = [
  { key: "bid", label: "BID" }, { key: "date", label: "Tanggal", date: true },
  { key: "product_name", label: "Produk" }, { key: "quantity", label: "Qty", numeric: true },
  { key: "unit_price", label: "Harga Satuan", numeric: true, currency: true },
  { key: "subtotal", label: "Subtotal", numeric: true, currency: true },
  { key: "supplier_name", label: "Supplier" }, { key: "process_status", label: "Status" },
];
const purchaseStatus = (status: string) => status === "selesai" ? "Selesai" : status === "batal" ? "Batal" : "Proses";

export default function PurchaseTransactionReport() {
  const { currentStore } = useStore();
  const [subView, setSubView] = useState<SubView>("active");
  const [timeRange, setTimeRange] = useState<ReportTimeRange>("thisMonth");
  const [customDateRange, setCustomDateRange] = useState<DateRange | undefined>();
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<PurchaseRow[]>([]);
  const [items, setItems] = useState<Record<string, PurchaseItemRow[]>>({});
  const [searchQuery, setSearchQuery] = useState("");
  const [proofPreview, setProofPreview] = useState<string | null>(null);

  useEffect(() => {
    if (!currentStore) return;
    if (subView === "monthly") return;
    fetchData();
  }, [timeRange, customDateRange, currentStore?.id, subView]);

  // Realtime: silently refresh when purchases change so the report never
  // shows stale data (no loading spinner on background refresh).
  useEffect(() => {
    if (!currentStore || subView === "monthly") return;
    const channel = supabase
      .channel(`purchase-report-${currentStore.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "purchases", filter: `store_id=eq.${currentStore.id}` },
        () => fetchData(true)
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentStore, subView, timeRange, customDateRange]);

  const fetchData = async (silent = false) => {
    if (!currentStore) return;
    const range = getDateRange(timeRange, customDateRange);
    const cacheKey = `PurchaseTransactionReport:${currentStore.id}:${format(range.startDate, "yyyy-MM-dd")}:${format(range.endDate, "yyyy-MM-dd")}:${(subView === "cancelled" ? "batal" : "active")}`;
    const cached = getReportCache<{ rows: PurchaseRow[]; items: Record<string, PurchaseItemRow[]> }>(cacheKey);
    if (cached) { setRows(cached.rows); setItems(cached.items); }
    setLoading(!cached && !silent);
    try {
      const { startDate, endDate } = getDateRange(timeRange, customDateRange);
      const startStr = format(startDate, "yyyy-MM-dd");
      const endStr = format(endDate, "yyyy-MM-dd");

      const statusFilter =
        subView === "cancelled" ? ["batal"] : ["proses", "selesai"];

      // Single round-trip: purchases + their items via embedded select
      const { data, error } = await supabase
        .from("purchases" as any)
        .select("id, bid, date, supplier_name, amount, payment_method, process_status, notes, payment_proof_url, purchase_items(purchase_id, product_name, quantity, unit_price, subtotal)")
        .eq("store_id", currentStore.id)
        .in("process_status", statusFilter)
        .gte("date", startStr)
        .lte("date", endStr)
        .order("date", { ascending: false })
        .order("created_at", { ascending: false });

      if (error) throw error;
      const rawList = (data || []) as any[];
      const list = rawList.map(({ purchase_items, ...r }) => r) as PurchaseRow[];
      const map: Record<string, PurchaseItemRow[]> = {};
      rawList.forEach((r) => {
        if (Array.isArray(r.purchase_items) && r.purchase_items.length > 0) {
          map[r.id] = r.purchase_items;
        }
      });
      setRows(list);
      setItems(map);
      setReportCache(cacheKey, { rows: list, items: map });
    } catch (err) {
      console.error("Error loading purchases:", err);
      if (!silent) toast.error("Gagal memuat data pembelian");
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const formatCurrency = (n: number) =>
    new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", minimumFractionDigits: 0 }).format(n);

  const purchaseValue = (r: PurchaseRow, key: string): string | number => {
    const list = items[r.id] || [];
    switch (key) {
      case "item": return list.length ? list.map(i => i.product_name).join(", ") : r.supplier_name || "-";
      case "quantity": return list.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);
      case "amount": return Number(r.amount) || 0;
      case "proof": return r.payment_proof_url ? "Tersedia" : "Tidak ada";
      case "process_status": return purchaseStatus(r.process_status);
      default: return String(r[key as keyof PurchaseRow] || "-");
    }
  };
  const searched = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return !q ? rows : rows.filter(r => [r.bid, r.supplier_name, r.notes, ...(items[r.id] || []).map(i => i.product_name)]
      .some(value => (value || "").toLowerCase().includes(q)));
  }, [rows, items, searchQuery]);
  const rowFilters = useReportColumnFilters(searched, purchaseColumns, purchaseValue, `${currentStore?.id}:${subView}`);
  const filtered = rowFilters.filtered;

  const stats = useMemo(() => {
    const total = filtered.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const count = filtered.length;
    const avg = count > 0 ? total / count : 0;
    return { total, count, avg };
  }, [filtered]);

  // Flatten purchase items for the "Laporan Pembelian Item" sub-view.
  const searchedItemRows = useMemo(() => {
    if (subView !== "items") return [] as Array<PurchaseItemRow & { bid: string; date: string; supplier_name: string | null; payment_method: string | null; process_status: string }>;
    const q = searchQuery.trim().toLowerCase();
    const out: Array<PurchaseItemRow & { bid: string; date: string; supplier_name: string | null; payment_method: string | null; process_status: string }> = [];
    rows.forEach((r) => {
      (items[r.id] || []).forEach((it) => {
        const matches =
          !q ||
          (r.bid || "").toLowerCase().includes(q) ||
          (r.supplier_name || "").toLowerCase().includes(q) ||
          (it.product_name || "").toLowerCase().includes(q);
        if (matches) {
          out.push({
            ...it,
            bid: r.bid,
            date: r.date,
            supplier_name: r.supplier_name,
            payment_method: r.payment_method,
            process_status: r.process_status,
          });
        }
      });
    });
    return out;
  }, [rows, items, subView, searchQuery]);

  const itemValue = (r: typeof searchedItemRows[number], key: string): string | number => {
    if (key === "process_status") return purchaseStatus(r.process_status);
    if (["quantity", "unit_price", "subtotal"].includes(key)) return Number(r[key as keyof typeof r]) || 0;
    return String(r[key as keyof typeof r] || "-");
  };
  const itemFilters = useReportColumnFilters(searchedItemRows, purchaseItemColumns, itemValue, `${currentStore?.id}:${subView}`);
  const itemRows = itemFilters.filtered;

  const itemStats = useMemo(() => {
    // stats always computed on the full filtered set
    const totalQty = itemRows.reduce((s, r) => s + (Number(r.quantity) || 0), 0);
    const totalAmt = itemRows.reduce((s, r) => s + (Number(r.subtotal) || 0), 0);
    return { count: itemRows.length, totalQty, totalAmt };
  }, [itemRows]);

  const itemPg = usePagination(itemRows, [searchQuery, timeRange, customDateRange, subView, itemFilters.selections, itemFilters.sort]);
  const rowPg = usePagination(filtered, [searchQuery, timeRange, customDateRange, subView, rowFilters.selections, rowFilters.sort]);

  const handleExport = () => {
    if (!currentStore) return;
    if (subView === "items") {
      if (itemRows.length === 0) return;
      const data = itemRows.map((r) => ({
        BID: r.bid || "-",
        Tanggal: format(new Date(r.date), "dd/MM/yyyy", { locale: localeId }),
        Supplier: r.supplier_name || "-",
        Produk: r.product_name,
        Qty: r.quantity,
        "Harga Satuan": r.unit_price,
        Subtotal: r.subtotal,
        "Metode Bayar": r.payment_method || "-",
        Status: r.process_status,
      }));
      const dateRangeStr = getDateRangeDisplay(timeRange, customDateRange).replace(/\s/g, "_");
      exportToExcel(data, "Pembelian Item", getExportFileName("Pembelian_Item", currentStore.name, dateRangeStr));
      toast.success("Export berhasil");
      return;
    }
    if (filtered.length === 0) return;
    const data = filtered.map((r) => {
      const it = items[r.id] || [];
      const itemsText = it.length > 0 ? it.map((i) => `${i.product_name} x${i.quantity}`).join(", ") : "-";
      return {
        BID: r.bid || "-",
        Tanggal: format(new Date(r.date), "dd/MM/yyyy", { locale: localeId }),
        Supplier: r.supplier_name || "-",
        Produk: itemsText,
        Total: r.amount,
        "Metode Bayar": r.payment_method || "-",
        Status: r.process_status,
      };
    });
    const dateRangeStr = getDateRangeDisplay(timeRange, customDateRange).replace(/\s/g, "_");
    const reportType = subView === "cancelled" ? "Pembatalan_Pembelian" : "Pembelian";
    exportToExcel(data, "Pembelian", getExportFileName(reportType, currentStore.name, dateRangeStr));
    toast.success("Export berhasil");
  };

  const copyBid = (bid: string) => {
    navigator.clipboard.writeText(bid);
    toast.success("BID disalin");
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div className="flex items-center gap-2">
          <Select value={subView} onValueChange={(v) => setSubView(v as SubView)}>
            <SelectTrigger className="w-[260px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="active">Laporan Pembelian</SelectItem>
              <SelectItem value="items">Laporan Pembelian Item</SelectItem>
              <SelectItem value="monthly">Laporan Analisa Pembelian Bulanan</SelectItem>
              <SelectItem value="cancelled">Laporan Pembatalan Pembelian</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {subView !== "monthly" && (
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Cari BID, supplier, produk..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 w-[260px]"
            />
          </div>
          <ReportDateFilter
            timeRange={timeRange}
            onTimeRangeChange={setTimeRange}
            customDateRange={customDateRange}
            onCustomDateRangeChange={setCustomDateRange}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={handleExport}
            disabled={loading || (subView === "items" ? itemRows.length === 0 : filtered.length === 0)}
          >
            <Download className="h-4 w-4 mr-2" />
            Export
          </Button>
        </div>
        )}
      </div>

      <RetainedReportPanel active={subView === "monthly"}><MonthlyPurchaseAnalysis /></RetainedReportPanel>
      {subView === "monthly" ? null : loading ? (
        <div className="grid gap-4 md:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <Card key={i}>
              <CardHeader className="pb-2">
                <Skeleton className="h-4 w-24" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-8 w-32" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">
                  {subView === "items" ? "Total Item" : "Total Transaksi"}
                </CardTitle>
                <ShoppingCart className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">
                  {subView === "items" ? itemStats.count : stats.count}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">
                  {subView === "cancelled" ? "Total Dibatalkan" : subView === "items" ? "Total Nilai Item" : "Total Pembelian"}
                </CardTitle>
                <ShoppingCart className={`h-4 w-4 ${subView === "cancelled" ? "text-destructive" : "text-orange-600"}`} />
              </CardHeader>
              <CardContent>
                <div className={`text-2xl font-bold ${subView === "cancelled" ? "text-destructive" : "text-orange-600"}`}>
                  {formatCurrency(subView === "items" ? itemStats.totalAmt : stats.total)}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">
                  {subView === "items" ? "Total Qty" : "Rata-rata per Transaksi"}
                </CardTitle>
                <ShoppingCart className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">
                  {subView === "items" ? itemStats.totalQty : formatCurrency(stats.avg)}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardContent className="p-0">
              {subView === "items" ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      {itemFilters.headers}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {itemPg.paginated.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                          Tidak ada item pembelian
                        </TableCell>
                      </TableRow>
                    ) : (
                      itemPg.paginated.map((r, idx) => (
                        <TableRow key={`${r.purchase_id}-${idx}`}>
                          <TableCell className="font-mono text-xs">
                            <div className="flex items-center gap-1">
                              <span className="text-primary">{r.bid || "-"}</span>
                              {r.bid && (
                                <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => copyBid(r.bid)}>
                                  <Copy className="h-3 w-3" />
                                </Button>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>{format(new Date(r.date), "d MMM yyyy", { locale: localeId })}</TableCell>
                          <TableCell>{r.product_name}</TableCell>
                          <TableCell className="text-right">{r.quantity}</TableCell>
                          <TableCell className="text-right">{formatCurrency(Number(r.unit_price) || 0)}</TableCell>
                          <TableCell className="text-right font-medium">{formatCurrency(Number(r.subtotal) || 0)}</TableCell>
                          <TableCell>{r.supplier_name || "-"}</TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                r.process_status === "selesai"
                                  ? "default"
                                  : r.process_status === "batal"
                                  ? "destructive"
                                  : "secondary"
                              }
                            >
                              {r.process_status === "selesai"
                                ? "Selesai"
                                : r.process_status === "batal"
                                ? "Batal"
                                : "Proses"}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    {rowFilters.headers}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rowPg.paginated.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                        Tidak ada data pembelian
                      </TableCell>
                    </TableRow>
                  ) : (
                    rowPg.paginated.map((r) => {
                      const it = items[r.id] || [];
                      const itemLabel = it.length > 0 ? it.map((i) => i.product_name).join(", ") : (r.supplier_name || "-");
                      const totalQty = it.reduce((s, i) => s + (Number(i.quantity) || 0), 0);
                      return (
                        <TableRow key={r.id}>
                          <TableCell className="font-mono text-xs">
                            <div className="flex items-center gap-1">
                              <span className="text-primary">{r.bid || "-"}</span>
                              {r.bid && (
                                <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => copyBid(r.bid)}>
                                  <Copy className="h-3 w-3" />
                                </Button>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>{format(new Date(r.date), "d MMM yyyy", { locale: localeId })}</TableCell>
                          <TableCell className="max-w-[260px] truncate" title={itemLabel}>{itemLabel}</TableCell>
                          <TableCell className="text-right">{totalQty || "-"}</TableCell>
                          <TableCell className="text-right font-medium">{formatCurrency(Number(r.amount) || 0)}</TableCell>
                          <TableCell>{r.payment_method || "-"}</TableCell>
                          <TableCell>
                            {r.payment_proof_url ? (
                              <button
                                className="inline-flex items-center gap-1 text-primary hover:underline text-sm"
                                onClick={() => setProofPreview(r.payment_proof_url || null)}
                              >
                                <FileText className="h-3.5 w-3.5" />
                                Lihat Nota
                              </button>
                            ) : (
                              <span className="text-muted-foreground text-sm">-</span>
                            )}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                r.process_status === "selesai"
                                  ? "default"
                                  : r.process_status === "batal"
                                  ? "destructive"
                                  : "secondary"
                              }
                            >
                              {r.process_status === "selesai"
                                ? "Selesai"
                                : r.process_status === "batal"
                                ? "Batal"
                                : "Proses"}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
              )}
            </CardContent>
          </Card>

          {subView === "items" ? (
            <ReportPagination
              page={itemPg.page}
              totalPages={itemPg.totalPages}
              total={itemPg.total}
              pageSize={itemPg.pageSize}
              onPageChange={itemPg.setPage}
              onPageSizeChange={itemPg.setPageSize}
            />
          ) : (
            <ReportPagination
              page={rowPg.page}
              totalPages={rowPg.totalPages}
              total={rowPg.total}
              pageSize={rowPg.pageSize}
              onPageChange={rowPg.setPage}
              onPageSizeChange={rowPg.setPageSize}
            />
          )}
        </>
      )}

      <Dialog open={!!proofPreview} onOpenChange={() => setProofPreview(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Bukti Bayar / Nota</DialogTitle>
          </DialogHeader>
          {proofPreview && (
            <img src={proofPreview} alt="Bukti" className="w-full max-h-[70vh] object-contain rounded-md" />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
