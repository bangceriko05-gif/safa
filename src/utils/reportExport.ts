import * as XLSX from 'xlsx';
import { format } from 'date-fns';
import { id as localeId } from 'date-fns/locale';

export const formatCurrencyPlain = (amount: number): string => {
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: 0,
  }).format(amount);
};

export const exportToExcel = (
  data: Record<string, unknown>[],
  sheetName: string,
  fileName: string
) => {
  const worksheet = XLSX.utils.json_to_sheet(data);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  XLSX.writeFile(workbook, `${fileName}.xlsx`);
};

export const exportMultipleSheets = (
  sheets: { name: string; data: Record<string, unknown>[] }[],
  fileName: string
) => {
  const workbook = XLSX.utils.book_new();
  sheets.forEach(sheet => {
    if (sheet.data.length > 0) {
      const worksheet = XLSX.utils.json_to_sheet(sheet.data);
      XLSX.utils.book_append_sheet(workbook, worksheet, sheet.name.substring(0, 31));
    }
  });
  XLSX.writeFile(workbook, `${fileName}.xlsx`);
};

export const getExportFileName = (reportType: string, storeName: string, dateRange: string): string => {
  const sanitizedStore = storeName.replace(/[^a-zA-Z0-9]/g, '_');
  const timestamp = format(new Date(), 'yyyyMMdd_HHmm');
  return `${reportType}_${sanitizedStore}_${dateRange}_${timestamp}`;
};

// Sales Report Export Types
export type SalesTabType = 'details' | 'source' | 'profit-loss' | 'cancelled' | 'items';

export interface BookingExportData {
  bid: string;
  customer_name: string;
  room_name: string;
  date: string;
  duration: number;
  price: number;
  price_2: number;
  payment_method: string;
  payment_method_2: string;
  status: string;
  source: string;
  products?: { product_name: string; quantity: number; subtotal: number }[] | undefined;
}

export interface ExpenseExportData {
  description: string;
  category: string;
  amount: number;
  date: string;
}

export interface ProductExportData {
  product_name: string;
  quantity: number;
  subtotal: number;
  booking_id: string;
}

export interface SalesExportData {
  bookings: BookingExportData[];
  expenses: ExpenseExportData[];
  products: ProductExportData[];
  summary: {
    total_booking: number;
    total_revenue: number;
    walk_in_count: number;
    walk_in_revenue: number;
    ota_count: number;
    ota_revenue: number;
    cancelled_count: number;
    cancelled_revenue: number;
    total_expenses: number;
    net_profit: number;
    product_sales_count: number;
    product_sales_revenue: number;
  };
  paymentMethodTotals: { method: string; total: number }[];
  groupedRooms: { [key: string]: { count: number; hours: number; revenue: number } };
  groupedProducts: { [key: string]: { quantity: number; subtotal: number } };
}

// Export Rincian (Details) Tab
export const exportSalesDetailsTab = (data: SalesExportData, storeName: string, dateRange: string) => {
  const activeBookings = data.bookings.filter(b => b.status !== 'BATAL');
  
  const summarySheet = [{
    'Laporan': 'Rincian Penjualan',
    'Periode': dateRange,
    'Cabang': storeName,
  }, {
    'Laporan': '',
    'Periode': '',
  }, {
    'Laporan': 'Total Booking',
    'Periode': data.summary.total_booking,
  }, {
    'Laporan': 'Total Pendapatan',
    'Periode': `Rp ${formatCurrencyPlain(data.summary.total_revenue)}`,
  }, {
    'Laporan': '',
    'Periode': '',
  }, {
    'Laporan': '--- Breakdown per Metode Pembayaran ---',
    'Periode': '',
  }, ...data.paymentMethodTotals.map(p => ({
    'Laporan': p.method,
    'Periode': `Rp ${formatCurrencyPlain(p.total)}`,
  }))];

  const bookingsSheet = activeBookings.map(b => ({
    'No. Booking': b.bid,
    'Nama Pelanggan': b.customer_name,
    'Kamar': b.room_name,
    'Tanggal': b.date,
    'Durasi (jam)': b.duration,
    'Harga 1': b.price,
    'Metode Bayar 1': b.payment_method || '-',
    'Harga 2': b.price_2 || 0,
    'Metode Bayar 2': b.payment_method_2 || '-',
    'Total': b.price + b.price_2,
    'Sumber': b.source,
  }));

  // Detail per BID dengan produk
  const detailPerBidSheet: Record<string, unknown>[] = [];
  activeBookings.forEach(b => {
    detailPerBidSheet.push({
      'No. Booking': b.bid,
      'Nama Pelanggan': b.customer_name,
      'Kamar': b.room_name,
      'Tanggal': b.date,
      'Durasi (jam)': b.duration,
      'Sumber': b.source,
      'Status': b.status || 'Aktif',
      'Harga Kamar': b.price + b.price_2,
      'Produk': '-',
      'Qty Produk': '-',
      'Harga Produk': '-',
    });
    // Add products for this booking
    if (b.products && b.products.length > 0) {
      b.products.forEach(p => {
        detailPerBidSheet.push({
          'No. Booking': b.bid,
          'Nama Pelanggan': '',
          'Kamar': '',
          'Tanggal': '',
          'Durasi (jam)': '',
          'Sumber': '',
          'Status': '',
          'Harga Kamar': '',
          'Produk': p.product_name,
          'Qty Produk': p.quantity,
          'Harga Produk': p.subtotal,
        });
      });
    }
  });

  exportMultipleSheets([
    { name: 'Ringkasan', data: summarySheet },
    { name: 'Daftar Booking', data: bookingsSheet },
    { name: 'Detail per BID', data: detailPerBidSheet },
  ], getExportFileName('Rincian_Penjualan', storeName, dateRange));
};

// Export Sumber (Source) Tab
export const exportSalesSourceTab = (data: SalesExportData, storeName: string, dateRange: string) => {
  const activeBookings = data.bookings.filter(b => b.status !== 'BATAL');
  const walkInBookings = activeBookings.filter(b => b.source === 'Walk-in');
  const otaBookings = activeBookings.filter(b => b.source === 'OTA');

  const summarySheet = [{
    'Laporan': 'Sumber Penjualan',
    'Periode': dateRange,
    'Cabang': storeName,
  }, {
    'Laporan': '',
    'Periode': '',
  }, {
    'Laporan': 'Walk-in',
    'Periode': `${data.summary.walk_in_count} booking`,
  }, {
    'Laporan': 'Pendapatan Walk-in',
    'Periode': `Rp ${formatCurrencyPlain(data.summary.walk_in_revenue)}`,
  }, {
    'Laporan': '',
    'Periode': '',
  }, {
    'Laporan': 'OTA',
    'Periode': `${data.summary.ota_count} booking`,
  }, {
    'Laporan': 'Pendapatan OTA',
    'Periode': `Rp ${formatCurrencyPlain(data.summary.ota_revenue)}`,
  }];

  const walkInSheet = walkInBookings.map(b => ({
    'No. Booking': b.bid,
    'Nama Pelanggan': b.customer_name,
    'Kamar': b.room_name,
    'Tanggal': b.date,
    'Durasi (jam)': b.duration,
    'Total': b.price + b.price_2,
    'Metode Bayar': b.payment_method || '-',
  }));

  const otaSheet = otaBookings.map(b => ({
    'No. Booking': b.bid,
    'Nama Pelanggan': b.customer_name,
    'Kamar': b.room_name,
    'Tanggal': b.date,
    'Durasi (jam)': b.duration,
    'Total': b.price + b.price_2,
    'Metode Bayar': b.payment_method || '-',
  }));

  exportMultipleSheets([
    { name: 'Ringkasan', data: summarySheet },
    { name: 'Walk-in', data: walkInSheet },
    { name: 'OTA', data: otaSheet },
  ], getExportFileName('Sumber_Penjualan', storeName, dateRange));
};

// Export Laba/Rugi (Profit-Loss) Tab
export const exportSalesProfitLossTab = (data: SalesExportData, storeName: string, dateRange: string) => {
  const roomRevenue = data.summary.total_revenue - data.summary.product_sales_revenue;
  
  const summarySheet = [{
    'Laporan': 'Laba/Rugi',
    'Periode': dateRange,
    'Cabang': storeName,
  }, {
    'Laporan': '',
    'Periode': '',
  }, {
    'Laporan': '=== PENDAPATAN ===',
    'Periode': '',
  }, {
    'Laporan': 'Penjualan Kamar',
    'Periode': `Rp ${formatCurrencyPlain(roomRevenue)}`,
  }, {
    'Laporan': 'Penjualan Produk',
    'Periode': `Rp ${formatCurrencyPlain(data.summary.product_sales_revenue)}`,
  }, {
    'Laporan': 'Total Pendapatan',
    'Periode': `Rp ${formatCurrencyPlain(data.summary.total_revenue)}`,
  }, {
    'Laporan': '',
    'Periode': '',
  }, {
    'Laporan': '=== PENGELUARAN ===',
    'Periode': '',
  }, {
    'Laporan': 'Total Pengeluaran',
    'Periode': `Rp ${formatCurrencyPlain(data.summary.total_expenses)}`,
  }, {
    'Laporan': '',
    'Periode': '',
  }, {
    'Laporan': '=== LABA BERSIH ===',
    'Periode': `Rp ${formatCurrencyPlain(data.summary.net_profit)}`,
  }];

  const expensesSheet = data.expenses.map(e => ({
    'Deskripsi': e.description,
    'Kategori': e.category,
    'Jumlah': e.amount,
    'Tanggal': e.date,
  }));

  exportMultipleSheets([
    { name: 'Ringkasan Laba Rugi', data: summarySheet },
    { name: 'Rincian Pengeluaran', data: expensesSheet },
  ], getExportFileName('Laba_Rugi', storeName, dateRange));
};

// Export Dibatalkan (Cancelled) Tab
export const exportSalesCancelledTab = (data: SalesExportData, storeName: string, dateRange: string) => {
  const cancelledBookings = data.bookings.filter(b => b.status === 'BATAL');

  const summarySheet = [{
    'Laporan': 'Booking Dibatalkan',
    'Periode': dateRange,
    'Cabang': storeName,
  }, {
    'Laporan': '',
    'Periode': '',
  }, {
    'Laporan': 'Total Dibatalkan',
    'Periode': `${data.summary.cancelled_count} booking`,
  }, {
    'Laporan': 'Potensi Pendapatan Hilang',
    'Periode': `Rp ${formatCurrencyPlain(data.summary.cancelled_revenue)}`,
  }];

  const cancelledSheet = cancelledBookings.map(b => ({
    'No. Booking': b.bid,
    'Nama Pelanggan': b.customer_name,
    'Kamar': b.room_name,
    'Tanggal': b.date,
    'Durasi (jam)': b.duration,
    'Harga': b.price + b.price_2,
    'Metode Bayar': b.payment_method || '-',
    'Status': 'BATAL',
  }));

  exportMultipleSheets([
    { name: 'Ringkasan', data: summarySheet },
    { name: 'Daftar Dibatalkan', data: cancelledSheet },
  ], getExportFileName('Booking_Dibatalkan', storeName, dateRange));
};

// Export Item Tab
export const exportSalesItemsTab = (data: SalesExportData, storeName: string, dateRange: string) => {
  const roomRevenue = data.summary.total_revenue - data.summary.product_sales_revenue;

  const summarySheet = [{
    'Laporan': 'Penjualan Item',
    'Periode': dateRange,
    'Cabang': storeName,
  }, {
    'Laporan': '',
    'Periode': '',
  }, {
    'Laporan': 'Penjualan Kamar',
    'Periode': `${data.summary.total_booking} kamar`,
  }, {
    'Laporan': 'Pendapatan Kamar',
    'Periode': `Rp ${formatCurrencyPlain(roomRevenue)}`,
  }, {
    'Laporan': '',
    'Periode': '',
  }, {
    'Laporan': 'Penjualan Produk',
    'Periode': `${data.summary.product_sales_count} item`,
  }, {
    'Laporan': 'Pendapatan Produk',
    'Periode': `Rp ${formatCurrencyPlain(data.summary.product_sales_revenue)}`,
  }];

  const roomsSheet = Object.entries(data.groupedRooms).map(([name, d]) => ({
    'Nama Kamar': name,
    'Jumlah Booking': d.count,
    'Total Durasi (jam)': d.hours.toFixed(1),
    'Pendapatan': d.revenue,
  }));

  const productsSheet = Object.entries(data.groupedProducts).map(([name, d]) => ({
    'Nama Produk': name,
    'Qty Terjual': d.quantity,
    'Pendapatan': d.subtotal,
  }));

  exportMultipleSheets([
    { name: 'Ringkasan', data: summarySheet },
    { name: 'Penjualan Kamar', data: roomsSheet },
    { name: 'Penjualan Produk', data: productsSheet },
  ], getExportFileName('Penjualan_Item', storeName, dateRange));
};

// Legacy export function (all data)
export const exportSalesReport = (data: SalesExportData, storeName: string, dateRange: string) => {
  const activeBookings = data.bookings.filter(b => b.status !== 'BATAL');
  
  const summarySheet = [{
    'Ringkasan': 'Laporan Penjualan (Lengkap)',
    'Periode': dateRange,
    'Cabang': storeName,
    '': '',
  }, {
    'Ringkasan': 'Total Booking',
    'Periode': data.summary.total_booking,
  }, {
    'Ringkasan': 'Total Pendapatan',
    'Periode': `Rp ${formatCurrencyPlain(data.summary.total_revenue)}`,
  }, {
    'Ringkasan': 'Walk-in',
    'Periode': `${data.summary.walk_in_count} booking (Rp ${formatCurrencyPlain(data.summary.walk_in_revenue)})`,
  }, {
    'Ringkasan': 'OTA',
    'Periode': `${data.summary.ota_count} booking (Rp ${formatCurrencyPlain(data.summary.ota_revenue)})`,
  }, {
    'Ringkasan': 'Dibatalkan',
    'Periode': `${data.summary.cancelled_count} booking (Rp ${formatCurrencyPlain(data.summary.cancelled_revenue)})`,
  }, {
    'Ringkasan': 'Total Pengeluaran',
    'Periode': `Rp ${formatCurrencyPlain(data.summary.total_expenses)}`,
  }, {
    'Ringkasan': 'Laba Bersih',
    'Periode': `Rp ${formatCurrencyPlain(data.summary.net_profit)}`,
  }, {
    'Ringkasan': 'Penjualan Produk',
    'Periode': `${data.summary.product_sales_count} item (Rp ${formatCurrencyPlain(data.summary.product_sales_revenue)})`,
  }];

  // Detail per BID dengan produk
  const detailPerBidSheet: Record<string, unknown>[] = [];
  activeBookings.forEach(b => {
    detailPerBidSheet.push({
      'No. Booking': b.bid,
      'Nama Pelanggan': b.customer_name,
      'Kamar': b.room_name,
      'Tanggal': b.date,
      'Durasi (jam)': b.duration,
      'Sumber': b.source,
      'Status': b.status || 'Aktif',
      'Harga Kamar': b.price + b.price_2,
      'Metode Bayar 1': b.payment_method || '-',
      'Metode Bayar 2': b.payment_method_2 || '-',
      'Produk': '-',
      'Qty Produk': '-',
      'Harga Produk': '-',
    });
    if (b.products && b.products.length > 0) {
      b.products.forEach(p => {
        detailPerBidSheet.push({
          'No. Booking': b.bid,
          'Nama Pelanggan': '',
          'Kamar': '',
          'Tanggal': '',
          'Durasi (jam)': '',
          'Sumber': '',
          'Status': '',
          'Harga Kamar': '',
          'Metode Bayar 1': '',
          'Metode Bayar 2': '',
          'Produk': p.product_name,
          'Qty Produk': p.quantity,
          'Harga Produk': p.subtotal,
        });
      });
    }
  });

  const expensesSheet = data.expenses.map(e => ({
    'Deskripsi': e.description,
    'Kategori': e.category,
    'Jumlah': e.amount,
    'Tanggal': e.date,
  }));

  exportMultipleSheets([
    { name: 'Ringkasan', data: summarySheet },
    { name: 'Detail per BID', data: detailPerBidSheet },
    { name: 'Pengeluaran', data: expensesSheet },
  ], getExportFileName('Laporan_Penjualan_Lengkap', storeName, dateRange));
};

// Income/Expense Report Export
export interface IncomeExpenseExportData {
  incomes: {
    customer_name: string;
    description: string;
    amount: number;
    payment_method: string;
    date: string;
    creator_name: string;
  }[];
  expenses: {
    description: string;
    category: string;
    amount: number;
    date: string;
    creator_name: string;
  }[];
  summary: {
    total_incomes: number;
    total_expenses: number;
    net_profit: number;
    expense_categories: { category: string; total: number }[];
    income_payment_methods: { method: string; total: number }[];
  };
}

export const exportIncomeExpenseReport = (data: IncomeExpenseExportData, storeName: string, dateRange: string) => {
  const summarySheet = [{
    'Ringkasan': 'Laporan Pemasukan/Pengeluaran',
    'Nilai': dateRange,
  }, {
    'Ringkasan': 'Cabang',
    'Nilai': storeName,
  }, {
    'Ringkasan': '',
    'Nilai': '',
  }, {
    'Ringkasan': 'Total Pemasukan',
    'Nilai': `Rp ${formatCurrencyPlain(data.summary.total_incomes)}`,
  }, {
    'Ringkasan': 'Total Pengeluaran',
    'Nilai': `Rp ${formatCurrencyPlain(data.summary.total_expenses)}`,
  }, {
    'Ringkasan': 'Selisih Bersih',
    'Nilai': `Rp ${formatCurrencyPlain(data.summary.net_profit)}`,
  }, {
    'Ringkasan': '',
    'Nilai': '',
  }, {
    'Ringkasan': '--- Pengeluaran per Kategori ---',
    'Nilai': '',
  }, ...data.summary.expense_categories.map(c => ({
    'Ringkasan': c.category,
    'Nilai': `Rp ${formatCurrencyPlain(c.total)}`,
  })), {
    'Ringkasan': '',
    'Nilai': '',
  }, {
    'Ringkasan': '--- Pemasukan per Metode Bayar ---',
    'Nilai': '',
  }, ...data.summary.income_payment_methods.map(m => ({
    'Ringkasan': m.method,
    'Nilai': `Rp ${formatCurrencyPlain(m.total)}`,
  }))];

  const incomesSheet = data.incomes.map(i => ({
    'Nama Pelanggan': i.customer_name || '-',
    'Deskripsi': i.description || '-',
    'Jumlah': i.amount,
    'Metode Bayar': i.payment_method,
    'Tanggal': i.date,
    'Dibuat Oleh': i.creator_name,
  }));

  const expensesSheet = data.expenses.map(e => ({
    'Deskripsi': e.description,
    'Kategori': e.category,
    'Jumlah': e.amount,
    'Tanggal': e.date,
    'Dibuat Oleh': e.creator_name,
  }));

  exportMultipleSheets([
    { name: 'Ringkasan', data: summarySheet },
    { name: 'Daftar Pemasukan', data: incomesSheet },
    { name: 'Daftar Pengeluaran', data: expensesSheet },
  ], getExportFileName('Laporan_Pemasukan_Pengeluaran', storeName, dateRange));
};

// Purchase Report Export
export interface PurchaseExportData {
  transactions: {
    product_name: string;
    quantity: number;
    product_price: number;
    subtotal: number;
    customer_name: string;
    date: string;
  }[];
  productSales: {
    product_name: string;
    total_quantity: number;
    total_revenue: number;
  }[];
  summary: {
    total_transactions: number;
    total_products_sold: number;
    total_revenue: number;
  };
}

export const exportPurchaseReport = (data: PurchaseExportData, storeName: string, dateRange: string) => {
  const summarySheet = [{
    'Ringkasan': 'Laporan Pembelian Produk',
    'Nilai': dateRange,
  }, {
    'Ringkasan': 'Cabang',
    'Nilai': storeName,
  }, {
    'Ringkasan': '',
    'Nilai': '',
  }, {
    'Ringkasan': 'Total Transaksi',
    'Nilai': data.summary.total_transactions,
  }, {
    'Ringkasan': 'Total Produk Terjual',
    'Nilai': data.summary.total_products_sold,
  }, {
    'Ringkasan': 'Total Pendapatan',
    'Nilai': `Rp ${formatCurrencyPlain(data.summary.total_revenue)}`,
  }];

  const productSalesSheet = data.productSales.map((p, idx) => ({
    'Ranking': idx + 1,
    'Nama Produk': p.product_name,
    'Jumlah Terjual': p.total_quantity,
    'Total Pendapatan': p.total_revenue,
  }));

  const transactionsSheet = data.transactions.map(t => ({
    'Nama Produk': t.product_name,
    'Qty': t.quantity,
    'Harga Satuan': t.product_price,
    'Subtotal': t.subtotal,
    'Pelanggan': t.customer_name || '-',
    'Tanggal': t.date,
  }));

  exportMultipleSheets([
    { name: 'Ringkasan', data: summarySheet },
    { name: 'Produk Terlaris', data: productSalesSheet },
    { name: 'Detail Transaksi', data: transactionsSheet },
  ], getExportFileName('Laporan_Pembelian', storeName, dateRange));
};

// Employee Performance Report Export
export interface EmployeePerformanceExportData {
  performances: {
    rank: number;
    user_name: string;
    rooms_cleaned: number;
    rooms_list: string[];
    total_points?: number | undefined;
    criteria?: { name: string; count: number; points: number }[] | undefined;
  }[];
  criteria?: { name: string; count: number; points: number }[] | undefined;
  logs: {
    bid: string;
    customer_name: string;
    room_name: string;
    check_in_datetime: string;
    check_out_datetime: string;
    cleaned_by: string;
    cleaned_at: string;
    turnaround_minutes: number | null;
    points?: number | undefined;
    criteria?: { name: string; points: number }[] | undefined;
  }[];
  summary: {
    total_points?: number | undefined;
    total_rooms_cleaned: number;
    total_employees: number;
    avg_turnaround_minutes: number;
  };
}

export const exportEmployeePerformanceReport = (data: EmployeePerformanceExportData, storeName: string, dateRange: string) => {
  const formatTurnaround = (minutes: number | null): string => {
    if (minutes === null || minutes < 0) return '-';
    if (minutes < 60) return `${minutes} menit`;
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return mins > 0 ? `${hours} jam ${mins} menit` : `${hours} jam`;
  };

  const summarySheet = [{
    'Ringkasan': 'Laporan Kinerja Karyawan',
    'Nilai': dateRange,
  }, {
    'Ringkasan': 'Cabang',
    'Nilai': storeName,
  }, {
    'Ringkasan': '',
    'Nilai': '',
  }, {
    'Ringkasan': 'Total Kamar Dibersihkan',
    'Nilai': data.summary.total_rooms_cleaned,
  }, {
    'Ringkasan': 'Karyawan Aktif',
    'Nilai': data.summary.total_employees,
  }, {
    'Ringkasan': 'Total Nilai (poin)',
    'Nilai': data.summary.total_points ?? 0,
  }, {
    'Ringkasan': 'Rata-rata Waktu Turnaround',
    'Nilai': formatTurnaround(data.summary.avg_turnaround_minutes),
  }];

  for (const c of data.criteria ?? []) {
    summarySheet.push({ 'Ringkasan': `Nilai ${c.name} (${c.count}x)`, 'Nilai': c.points });
  }

  // One column per criterion so each employee's score can be compared side by side.
  const criteriaNames = (data.criteria ?? []).map(c => c.name);
  const performancesSheet = data.performances.map(p => {
    const row: Record<string, string | number> = {
      'Ranking': p.rank,
      'Nama Karyawan': p.user_name,
      'Jumlah Kamar': p.rooms_cleaned,
    };
    for (const name of criteriaNames) {
      row[`Nilai ${name}`] = p.criteria?.find(c => c.name.toLowerCase() === name.toLowerCase())?.points ?? 0;
    }
    row['Total Nilai'] = p.total_points ?? 0;
    row['Daftar Kamar'] = p.rooms_list.join(', ');
    return row;
  });

  const criteriaSheet: Record<string, string | number>[] = [];
  for (const p of data.performances) {
    for (const c of p.criteria ?? []) {
      criteriaSheet.push({ 'Nama Karyawan': p.user_name, 'Kriteria': c.name, 'Jumlah Dikerjakan': c.count, 'Nilai': c.points });
    }
    criteriaSheet.push({ 'Nama Karyawan': p.user_name, 'Kriteria': 'TOTAL', 'Jumlah Dikerjakan': p.rooms_cleaned, 'Nilai': p.total_points ?? 0 });
  }
  for (const c of data.criteria ?? []) {
    criteriaSheet.push({ 'Nama Karyawan': 'SEMUA KARYAWAN', 'Kriteria': c.name, 'Jumlah Dikerjakan': c.count, 'Nilai': c.points });
  }
  criteriaSheet.push({ 'Nama Karyawan': 'SEMUA KARYAWAN', 'Kriteria': 'TOTAL', 'Jumlah Dikerjakan': data.summary.total_rooms_cleaned, 'Nilai': data.summary.total_points ?? 0 });

  // Log/detail pembersihan (sesuai permintaan user)
  const logsSheet = data.logs.map(l => ({
    'BID': l.bid || '-',
    'Nama Tamu': l.customer_name || '-',
    'Check-in (tgl & jam)': l.check_in_datetime || '-',
    'Check-out (tgl & jam)': l.check_out_datetime || '-',
    'No/Nama Kamar': l.room_name,
    'Dibersihkan Oleh': l.cleaned_by,
    'Dibersihkan Pada (tgl & jam)': l.cleaned_at,
    'Kriteria': (l.criteria ?? []).map(c => `${c.name} (${c.points})`).join(', ') || '-',
    'Nilai': l.points ?? 0,
    'Selisih Check-out → Ready': formatTurnaround(l.turnaround_minutes),
  }));

  // Pastikan sheet tetap dibuat walaupun data kosong (biar user selalu lihat tabnya)
  const performancesSheetSafe = performancesSheet.length
    ? performancesSheet
    : [{ 'Ranking': '', 'Nama Karyawan': '', 'Jumlah Kamar': '', 'Total Nilai': '', 'Daftar Kamar': '' }];
  const logsSheetSafe = logsSheet.length
    ? logsSheet
    : [{
        'BID': '',
        'Nama Tamu': '',
        'Check-in (tgl & jam)': '',
        'Check-out (tgl & jam)': '',
        'No/Nama Kamar': '',
        'Dibersihkan Oleh': '',
        'Dibersihkan Pada (tgl & jam)': '',
        'Kriteria': '',
        'Nilai': '',
        'Selisih Check-out → Ready': '',
      }];

  exportMultipleSheets([
    // Letakkan log sebagai sheet pertama supaya saat file dibuka, user langsung lihat detail.
    { name: 'Log Pembersihan', data: logsSheetSafe },
    { name: 'Peringkat Karyawan', data: performancesSheetSafe },
    { name: 'Nilai per Kriteria', data: criteriaSheet },
    { name: 'Ringkasan', data: summarySheet },
  ], getExportFileName('Laporan_Kinerja', storeName, dateRange));
};
