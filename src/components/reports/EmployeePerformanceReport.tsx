import { useReportRefresh } from "@/hooks/useReportRefresh";
import { useState, useEffect } from "react";
import { useSearchParams } from "@/lib/router-compat";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { format, differenceInMinutes, parseISO } from "date-fns";
import { id as localeId } from "date-fns/locale";
import { useStore } from "@/contexts/StoreContext";
import { Users, CheckCircle, Award, ChevronDown, Download, Star, ListChecks, CalendarIcon, ChevronLeft, ChevronRight } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { availableReportMonths, currentReportMonth, employeeReportPeriod, REPORT_MONTHS } from "@/utils/employeeReportPeriod";
import { exportEmployeePerformanceReport, EmployeePerformanceExportData } from "@/utils/reportExport";
import { toast } from "sonner";
import { summarizeCleaningPerformance, cleaningRowScores, resolveRoomStatusActor, cleaningReviewInfo, type EmployeeCleaningPerformance, type CriterionScore } from "@/utils/cleaningPerformance";
import { splitCleaningCredit } from '@/utils/cleaningWork';
import { formatCleaningPoints } from "@/utils/cleaningPoints";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type EmployeePerformance = EmployeeCleaningPerformance;

interface RoomReadyLog {
  room_id: string;
  room_name: string;
  updated_by: string;
  user_name: string;
  is_cleaner: boolean;
  date: string;
  updated_at: string;
  // Booking info
  bid: string | null;
  customer_name: string | null;
  checked_in_at: string | null;
  checked_out_at: string | null;
  turnaround_minutes: number | null;
  points: number;
  criteria: { name: string; points: number }[];
  confirmed_by: string;
  rejected_count: number;
}

const EMPTY_STATS = { totalRoomsCleaned: 0, totalEmployees: 0, avgTurnaroundMinutes: 0, totalPoints: 0 };
const STATUS_PAGE_SIZE = 1000;

export default function EmployeePerformanceReport() {
  const { currentStore } = useStore();
  const [searchParams, setSearchParams] = useSearchParams();
  const currentMonth = currentReportMonth();
  const period = employeeReportPeriod(Number(searchParams.get('employeeYear') ?? currentMonth.year), Number(searchParams.get('employeeMonth') ?? currentMonth.month));
  const [periodOpen, setPeriodOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState(String(period.year));
  const [loading, setLoading] = useState(true);
  const [performances, setPerformances] = useState<EmployeePerformance[]>([]);
  const [logs, setLogs] = useState<RoomReadyLog[]>([]);
  const [criteriaTotals, setCriteriaTotals] = useState<CriterionScore[]>([]);
  const [stats, setStats] = useState(EMPTY_STATS);
  const [detailUserId, setDetailUserId] = useState<string | null>(null);

  useEffect(() => {
    if (!currentStore) return;
    fetchData();
  }, [period.year, period.month, currentStore]);

  useReportRefresh(currentStore?.id, ["rooms", "bookings"], () => { void fetchData(true); });

  const fetchData = async (silent = false) => {
    if (!currentStore) return;
    if (!silent) setLoading(true);
    
    try {
      const { startDateStr, endDateStr } = period;

      // Get rooms for this store
      const { data: roomsData, error: roomsError } = await supabase
        .from("rooms")
        .select("id, name")
        .eq("store_id", currentStore.id);

      if (roomsError) throw roomsError;

      if (!roomsData || roomsData.length === 0) {
        setPerformances([]);
        setLogs([]);
        setCriteriaTotals([]);
        setStats(EMPTY_STATS);
        setLoading(false);
        return;
      }

      const roomIds = roomsData.map((r) => r.id);
      const roomNameMap = Object.fromEntries(roomsData.map((r) => [r.id, r.name]));

      // Get room daily status where status was set to 'Aktif' (ready/clean)
      const statusData: {
        id: string; room_id: string; updated_by: string | null; date: string; updated_at: string;
        cleaning_points: number | null; cleaning_criteria: unknown; cleaning_work_items?: unknown;
        updated_by_name: string | null; changed_by_name: string | null;
        cleaning_confirmed_by: string | null; cleaning_confirmed_name: string | null; cleaning_rejected_count: number;
      }[] = [];
      for (let from = 0; ; from += STATUS_PAGE_SIZE) {
        const { data: page, error: statusError } = await supabase
          .from("room_daily_status")
          .select("id, room_id, updated_by, date, updated_at, cleaning_points, cleaning_criteria, updated_by_name, changed_by_name, cleaning_confirmed_by, cleaning_confirmed_name, cleaning_rejected_count, cleaning_work_items")
          .in("room_id", roomIds)
          .or("status.eq.Aktif,cleaning_work_items.neq.[]")
          .gte("date", startDateStr)
          .lte("date", endDateStr)
          .order("date", { ascending: false })
          .order("id", { ascending: true })
          .range(from, from + STATUS_PAGE_SIZE - 1);
        if (statusError) throw statusError;
        if (!page || page.length === 0) break;
        statusData.push(...page);
      }

      if (statusData.length === 0) {
        setPerformances([]);
        setLogs([]);
        setCriteriaTotals([]);
        setStats(EMPTY_STATS);
        setLoading(false);
        return;
      }

      const creditedStatuses = statusData.flatMap(splitCleaningCredit);

      // Get unique user IDs
      const userIds = Array.from(new Set(creditedStatuses.flatMap((s) => [s.updated_by, s.cleaning_confirmed_by]).filter(Boolean)));

      let profilesById: Record<string, string> = {};
      if (userIds.length > 0) {
        const { data: profiles } = await supabase
          .from("profiles")
          .select("id, name")
          .in("id", userIds);
        if (profiles) {
          profilesById = Object.fromEntries(profiles.map((p) => [p.id, p.name]));
        }
      }

      // Get bookings that checked out for these rooms
      // We look for bookings that were checked out within a reasonable window
      // The checkout could have happened on a previous date but room cleaned today
      const { data: bookingsData } = await supabase
        .from("bookings")
        .select("id, bid, room_id, customer_name, date, checked_in_at, checked_out_at")
        .eq("store_id", currentStore.id)
        .in("room_id", roomIds)
        .gte("checked_out_at", new Date(Math.min(...statusData.map(s => s.updated_at ? Date.parse(s.updated_at) : Date.now())) - 24 * 60 * 60 * 1000).toISOString())
        .lte("checked_out_at", new Date(Math.max(...statusData.map(s => s.updated_at ? Date.parse(s.updated_at) : Date.now()))).toISOString())
        .not("checked_out_at", "is", null)
        .order("checked_out_at", { ascending: false });

      // For each room status, find the most recent checkout that happened before or around the room ready time
      const mappedLogs: RoomReadyLog[] = creditedStatuses.map((s) => {
        let matchedBooking: typeof bookingsData[0] | null = null;
        
        if (bookingsData && s.updated_at) {
          const roomReadyTime = parseISO(s.updated_at);
          
          // Find the booking for this room that was checked out closest to (but before) the room ready time
          const roomBookings = bookingsData.filter(b => b.room_id === s.room_id && b.checked_out_at);
          
          for (const booking of roomBookings) {
            const checkoutTime = parseISO(booking.checked_out_at || "");
            const diffMinutes = differenceInMinutes(roomReadyTime, checkoutTime);
            
            // The checkout should be before the room was readied and within reasonable time (e.g., 24 hours)
            if (diffMinutes >= 0 && diffMinutes <= 24 * 60) {
              matchedBooking = booking;
              break; // Take the most recent one (already sorted desc)
            }
          }
        }
        
        const scores = cleaningRowScores(s);
        const actor = resolveRoomStatusActor(s, profilesById[s.updated_by || ""]);
        const review = cleaningReviewInfo(s, profilesById[s.cleaning_confirmed_by || ""]);
        let turnaroundMinutes: number | null = null;
        if (matchedBooking?.checked_out_at && s.updated_at) {
          turnaroundMinutes = differenceInMinutes(
            parseISO(s.updated_at),
            parseISO(matchedBooking.checked_out_at)
          );
          if (turnaroundMinutes < 0) turnaroundMinutes = null;
        }

        return {
          room_id: s.room_id,
          room_name: roomNameMap[s.room_id] || "Unknown",
          updated_by: actor.key,
          user_name: actor.name,
          is_cleaner: actor.isCleaner,
          date: s.date,
          updated_at: s.updated_at,
          bid: matchedBooking?.bid || null,
          customer_name: matchedBooking?.customer_name || null,
          checked_in_at: matchedBooking?.checked_in_at || null,
          checked_out_at: matchedBooking?.checked_out_at || null,
          turnaround_minutes: turnaroundMinutes,
          points: scores.total,
          criteria: scores.criteria,
          confirmed_by: review.confirmedBy,
          rejected_count: review.rejectedCount,
        };
      });

      // Aggregate by user, with the points earned per cleaning criterion
      const summary = summarizeCleaningPerformance(creditedStatuses.map((s, i) => ({
        user_id: mappedLogs[i]!.updated_by,
        user_name: mappedLogs[i]!.user_name,
        room_name: mappedLogs[i]!.room_name,
        cleaning_points: s.cleaning_points,
        cleaning_criteria: s.cleaning_criteria,
      })));
      const sortedPerformances = summary.employees;

      // Calculate average turnaround time
      const validTurnarounds = mappedLogs
        .map(l => l.turnaround_minutes)
        .filter((m): m is number => m !== null && m >= 0);
      const avgTurnaround = validTurnarounds.length > 0
        ? Math.round(validTurnarounds.reduce((a, b) => a + b, 0) / validTurnarounds.length)
        : 0;

      setPerformances(sortedPerformances);
      setLogs(mappedLogs);
      setCriteriaTotals(summary.criteria);
      setStats({
        totalPoints: summary.totalPoints,
        totalRoomsCleaned: new Set(mappedLogs.map(log => `${log.room_id}:${log.date}`)).size,
        totalEmployees: sortedPerformances.length,
        avgTurnaroundMinutes: avgTurnaround,
      });
    } catch (error) {
      console.error("Error fetching employee performance data:", error);
    } finally {
      setLoading(false);
    }
  };

  const formatTurnaround = (minutes: number | null): string => {
    if (minutes === null || minutes < 0) return '-';
    if (minutes < 60) return `${minutes} menit`;
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return mins > 0 ? `${hours} jam ${mins} menit` : `${hours} jam`;
  };

  const handleExport = () => {
    if (!currentStore) return;
    
    const exportData: EmployeePerformanceExportData = {
      performances: performances.map((p, idx) => ({
        rank: idx + 1,
        user_name: p.user_name,
        rooms_cleaned: p.rooms_cleaned,
        rooms_list: p.rooms_list,
        total_points: p.total_points,
        criteria: p.criteria,
      })),
      criteria: criteriaTotals,
      logs: logs.map(l => ({
        bid: l.bid || '-',
        customer_name: l.customer_name || '-',
        room_name: l.room_name,
        check_in_datetime: l.checked_in_at 
          ? format(parseISO(l.checked_in_at), "d MMM yyyy, HH:mm", { locale: localeId }) 
          : '-',
        check_out_datetime: l.checked_out_at 
          ? format(parseISO(l.checked_out_at), "d MMM yyyy, HH:mm", { locale: localeId }) 
          : '-',
        cleaned_by: l.user_name,
        cleaned_at: l.updated_at 
          ? format(parseISO(l.updated_at), "d MMM yyyy, HH:mm", { locale: localeId }) 
          : format(new Date(l.date), "d MMM yyyy", { locale: localeId }),
        turnaround_minutes: l.turnaround_minutes,
        points: l.points,
        criteria: l.criteria,
      })),
      summary: {
        total_points: stats.totalPoints,
        total_rooms_cleaned: stats.totalRoomsCleaned,
        total_employees: stats.totalEmployees,
        avg_turnaround_minutes: stats.avgTurnaroundMinutes,
      },
    };

    const dateRangeStr = period.label.replace(/\s/g, '_');
    exportEmployeePerformanceReport(exportData, currentStore.name, dateRangeStr);
    toast.success("Laporan berhasil di-export!");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h3 className="text-lg font-semibold">Laporan Kinerja Karyawan</h3>
          <p className="text-sm text-muted-foreground">
            Berdasarkan kamar yang di-set Ready dan nilai kriteria kebersihan • {period.label}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleExport}
            disabled={loading || performances.length === 0}
          >
            <Download className="h-4 w-4 mr-2" />
            Export Excel
          </Button>
          <Popover open={periodOpen} onOpenChange={open => { setPeriodOpen(open); if (open) setPickerYear(String(period.year)); }}>
            <PopoverTrigger asChild><Button size="sm" aria-label="Pilih bulan laporan kinerja"><CalendarIcon className="h-4 w-4 mr-2" />{period.label}</Button></PopoverTrigger>
            <PopoverContent align="end" className="w-80 max-w-[calc(100vw-2rem)] pointer-events-auto space-y-4">
              <div className="flex items-center gap-2">
                <Button variant="outline" size="icon" aria-label="Tahun sebelumnya" disabled={Number(pickerYear) <= 1 || !availableReportMonths(Number(pickerYear)).length} onClick={() => setPickerYear(String(Number(pickerYear) - 1))}><ChevronLeft className="h-4 w-4" /></Button>
                <Input aria-label="Tahun laporan kinerja" type="number" min={1} max={currentMonth.year} value={pickerYear} onChange={event => setPickerYear(event.target.value)} className="text-center flex-1" />
                <Button variant="outline" size="icon" aria-label="Tahun berikutnya" disabled={Number(pickerYear) >= currentMonth.year || !availableReportMonths(Number(pickerYear)).length} onClick={() => setPickerYear(String(Number(pickerYear) + 1))}><ChevronRight className="h-4 w-4" /></Button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {availableReportMonths(Number(pickerYear)).map(month => <Button key={month} variant="secondary" data-navigation aria-pressed={period.year === Number(pickerYear) && period.month === month} className="text-xs px-1" onClick={() => { setSearchParams(prev => { const next = new URLSearchParams(prev); next.set('employeeYear', pickerYear); next.set('employeeMonth', String(month)); return next; }); setPeriodOpen(false); }}>{REPORT_MONTHS[month - 1]}</Button>)}
              </div>
              {!availableReportMonths(Number(pickerYear)).length && <p className="text-sm text-muted-foreground">Pilih tahun sampai {currentMonth.year}.</p>}
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[1, 2].map((i) => (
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
          <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Total Nilai</CardTitle>
                <Star className="h-4 w-4 text-primary" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{formatCleaningPoints(stats.totalPoints)} <span className="text-sm font-normal text-muted-foreground">poin</span></div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Total Kamar Dibersihkan</CardTitle>
                <CheckCircle className="h-4 w-4 text-green-600" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{stats.totalRoomsCleaned}</div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Karyawan Aktif</CardTitle>
                <Users className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{stats.totalEmployees}</div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Rata-rata Turnaround</CardTitle>
                <CheckCircle className="h-4 w-4 text-blue-600" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{formatTurnaround(stats.avgTurnaroundMinutes)}</div>
              </CardContent>
            </Card>
          </div>

          {/* Points per criterion */}
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <ListChecks className="h-4 w-4 text-primary" />
                Nilai per Kriteria
              </CardTitle>
            </CardHeader>
            <CardContent>
              {criteriaTotals.length === 0 ? (
                <p className="text-sm text-muted-foreground">Belum ada nilai kriteria pada periode ini</p>
              ) : (
                <CriteriaTable criteria={criteriaTotals} total={stats.totalPoints} />
              )}
            </CardContent>
          </Card>

          {/* Employee Rankings */}
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <Award className="h-4 w-4 text-yellow-500" />
                Peringkat Karyawan
              </CardTitle>
            </CardHeader>
            <CardContent>
              {performances.length === 0 ? (
                <p className="text-sm text-muted-foreground">Tidak ada data kinerja karyawan</p>
              ) : (
                <div className="space-y-3">
                  {performances.map((emp, index) => (
                    <div key={emp.user_id} className="p-3 bg-muted/50 rounded space-y-3">
                    <button type="button" onClick={() => setDetailUserId(emp.user_id)} aria-label={`Lihat data pembersihan ${emp.user_name}`} className="w-full flex justify-between items-center gap-3 text-left rounded hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold ${
                          index === 0 ? "bg-yellow-500 text-white" :
                          index === 1 ? "bg-gray-400 text-white" :
                          index === 2 ? "bg-amber-700 text-white" :
                          "bg-muted text-muted-foreground"
                        }`}>
                          {index + 1}
                        </div>
                        <div>
                          <div className="font-medium">{emp.user_name}</div>
                          <div className="text-xs text-muted-foreground">
                            Kamar: {emp.rooms_list.slice(0, 3).join(", ")}
                            {emp.rooms_list.length > 3 && ` +${emp.rooms_list.length - 3} lainnya`}
                          </div>
                          <div className="text-xs text-primary font-medium flex items-center gap-1 mt-0.5">Lihat data <ChevronDown className="h-3 w-3 -rotate-90" /></div>
                        </div>
                      </div>
                      <div className="flex items-center gap-4 flex-shrink-0 text-right">
                        <div>
                          <div className="text-lg font-bold text-primary">{formatCleaningPoints(emp.total_points)}</div>
                          <div className="text-xs text-muted-foreground">poin</div>
                        </div>
                        <div>
                          <div className="text-lg font-bold text-green-600">{emp.rooms_cleaned}</div>
                          <div className="text-xs text-muted-foreground">kamar</div>
                        </div>
                      </div>
                    </button>
                    {emp.criteria.length > 0 && (
                      <CriteriaTable criteria={emp.criteria} total={emp.total_points} />
                    )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

        </>
      )}
      <CleaningDetailDialog
        employee={performances.find(p => p.user_id === detailUserId) ?? null}
        logs={logs.filter(l => l.updated_by === detailUserId)}
        periodLabel={period.label}
        onClose={() => setDetailUserId(null)}
      />
    </div>
  );
}

function CleaningDetailDialog({ employee, logs, periodLabel, onClose }: { employee: EmployeePerformance | null; logs: RoomReadyLog[]; periodLabel: string; onClose: () => void }) {
  const rejected = logs.reduce((sum, log) => sum + log.rejected_count, 0);
  return (
    <Dialog open={!!employee} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Data Pembersihan {employee?.user_name}</DialogTitle>
          <DialogDescription>{periodLabel} • {logs.length} kamar • ditolak {rejected}x</DialogDescription>
        </DialogHeader>
        <div className="overflow-auto rounded border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-background">
              <tr className="border-b text-xs text-muted-foreground">
                <th className="px-3 py-2 text-left font-medium whitespace-nowrap">Tanggal</th>
                <th className="px-3 py-2 text-left font-medium whitespace-nowrap">No. Kamar</th>
                <th className="px-3 py-2 text-left font-medium">Kriteria</th>
                <th className="hidden sm:table-cell px-3 py-2 text-left font-medium whitespace-nowrap">Dikonfirmasi oleh</th>
                <th className="hidden sm:table-cell px-3 py-2 text-right font-medium">Ditolak</th>
              </tr>
            </thead>
            <tbody>
              {logs.map(log => (
                <tr key={`${log.room_id}-${log.date}`} className="border-b last:border-b-0 align-top">
                  <td className="px-3 py-2 whitespace-nowrap">{format(parseISO(log.date), "d MMM yyyy", { locale: localeId })}</td>
                  <td className="px-3 py-2">{log.room_name}</td>
                  <td className="px-3 py-2">{log.criteria.length ? log.criteria.map(item => `${item.name} (${formatCleaningPoints(item.points)})`).join(", ") : "-"}
                    <div className="sm:hidden mt-1 text-xs text-muted-foreground">Dikonfirmasi oleh: <span className="text-foreground">{log.confirmed_by}</span> • Ditolak: <span className={log.rejected_count > 0 ? "text-destructive font-semibold" : "text-foreground"}>{log.rejected_count}x</span></div>
                  </td>
                  <td className="hidden sm:table-cell px-3 py-2">{log.confirmed_by}</td>
                  <td className={`hidden sm:table-cell px-3 py-2 text-right tabular-nums ${log.rejected_count > 0 ? "text-destructive font-semibold" : ""}`}>{log.rejected_count}x</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CriteriaTable({ criteria, total }: { criteria: CriterionScore[]; total: number }) {
  return (
    <div className="overflow-x-auto rounded border bg-background">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-xs text-muted-foreground">
            <th className="px-3 py-2 text-left font-medium">Kriteria</th>
            <th className="px-3 py-2 text-right font-medium">Jumlah</th>
            <th className="px-3 py-2 text-right font-medium">Nilai</th>
          </tr>
        </thead>
        <tbody>
          {criteria.map(item => (
            <tr key={item.name} className="border-b last:border-b-0">
              <td className="px-3 py-2">{item.name}</td>
              <td className="px-3 py-2 text-right tabular-nums">{item.count}x</td>
              <td className="px-3 py-2 text-right tabular-nums">{formatCleaningPoints(item.points)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t font-semibold">
            <td className="px-3 py-2" colSpan={2}>Total</td>
            <td className="px-3 py-2 text-right tabular-nums text-primary">{formatCleaningPoints(total)} poin</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
