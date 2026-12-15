import { useReportRefresh } from "@/hooks/useReportRefresh";
import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { format, differenceInMinutes, parseISO } from "date-fns";
import { id as localeId } from "date-fns/locale";
import { useStore } from "@/contexts/StoreContext";
import { Users, CheckCircle, Award, Download, Star, ListChecks } from "lucide-react";
import ReportDateFilter, { ReportTimeRange, getDateRange, getDateRangeDisplay } from "./ReportDateFilter";
import { DateRange } from "react-day-picker";
import { exportEmployeePerformanceReport, EmployeePerformanceExportData } from "@/utils/reportExport";
import { toast } from "sonner";
import { summarizeCleaningPerformance, cleaningRowScores, resolveRoomStatusActor, type EmployeeCleaningPerformance, type CriterionScore } from "@/utils/cleaningPerformance";
import { formatCleaningPoints } from "@/utils/cleaningPoints";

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
}

const EMPTY_STATS = { totalRoomsCleaned: 0, totalEmployees: 0, avgTurnaroundMinutes: 0, totalPoints: 0 };
const STATUS_PAGE_SIZE = 1000;

export default function EmployeePerformanceReport() {
  const { currentStore } = useStore();
  const [timeRange, setTimeRange] = useState<ReportTimeRange>("today");
  const [customDateRange, setCustomDateRange] = useState<DateRange | undefined>();
  const [loading, setLoading] = useState(true);
  const [performances, setPerformances] = useState<EmployeePerformance[]>([]);
  const [logs, setLogs] = useState<RoomReadyLog[]>([]);
  const [criteriaTotals, setCriteriaTotals] = useState<CriterionScore[]>([]);
  const [stats, setStats] = useState(EMPTY_STATS);

  useEffect(() => {
    if (!currentStore) return;
    fetchData();
  }, [timeRange, customDateRange, currentStore]);

  useReportRefresh(currentStore?.id, ["rooms", "bookings"], () => { void fetchData(true); });

  const fetchData = async (silent = false) => {
    if (!currentStore) return;
    if (!silent) setLoading(true);
    
    try {
      const { startDate, endDate } = getDateRange(timeRange, customDateRange);
      const startDateStr = format(startDate, "yyyy-MM-dd");
      const endDateStr = format(endDate, "yyyy-MM-dd");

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
        cleaning_points: number | null; cleaning_criteria: unknown;
        updated_by_name: string | null; changed_by_name: string | null;
      }[] = [];
      for (let from = 0; ; from += STATUS_PAGE_SIZE) {
        const { data: page, error: statusError } = await supabase
          .from("room_daily_status")
          .select("id, room_id, updated_by, date, updated_at, cleaning_points, cleaning_criteria, updated_by_name, changed_by_name")
          .in("room_id", roomIds)
          .eq("status", "Aktif")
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

      // Get unique user IDs
      const userIds = Array.from(new Set(statusData.map((s) => s.updated_by).filter(Boolean)));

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
      const mappedLogs: RoomReadyLog[] = statusData.map((s) => {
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
        };
      });

      // Aggregate by user, with the points earned per cleaning criterion
      const summary = summarizeCleaningPerformance(statusData.map((s, i) => ({
        user_id: mappedLogs[i].updated_by,
        user_name: mappedLogs[i].user_name,
        room_name: mappedLogs[i].room_name,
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
        totalRoomsCleaned: mappedLogs.length,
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

    const dateRangeStr = getDateRangeDisplay(timeRange, customDateRange).replace(/\s/g, '_');
    exportEmployeePerformanceReport(exportData, currentStore.name, dateRangeStr);
    toast.success("Laporan berhasil di-export!");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h3 className="text-lg font-semibold">Laporan Kinerja Karyawan</h3>
          <p className="text-sm text-muted-foreground">
            Berdasarkan kamar yang di-set Ready dan nilai kriteria kebersihan • {getDateRangeDisplay(timeRange, customDateRange)}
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
          <ReportDateFilter
            timeRange={timeRange}
            onTimeRangeChange={setTimeRange}
            customDateRange={customDateRange}
            onCustomDateRangeChange={setCustomDateRange}
          />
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
                    <div className="flex justify-between items-center gap-3">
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
                    </div>
                    {emp.criteria.length > 0 && (
                      <CriteriaTable criteria={emp.criteria} total={emp.total_points} />
                    )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Activity Log */}
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-medium">Log Aktivitas</CardTitle>
            </CardHeader>
            <CardContent>
              {logs.length === 0 ? (
                <p className="text-sm text-muted-foreground">Tidak ada aktivitas</p>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {logs.map((log, index) => (
                    <div key={`${log.room_id}-${log.date}-${index}`} className="flex flex-col sm:flex-row justify-between gap-2 p-3 bg-muted/50 rounded text-sm">
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{log.room_name}</span>
                          {log.bid && <span className="text-xs text-muted-foreground">({log.bid})</span>}
                        </div>
                        {log.customer_name && (
                          <div className="text-xs text-muted-foreground">Tamu: {log.customer_name}</div>
                        )}
                        {log.criteria.length > 0 && (
                          <div className="text-xs text-muted-foreground">
                            {log.criteria.map(c => `${c.name} ${formatCleaningPoints(c.points)}`).join(" · ")}
                          </div>
                        )}
                        {log.checked_out_at && (
                          <div className="text-xs text-muted-foreground">
                            Check-out: {format(parseISO(log.checked_out_at), "d MMM, HH:mm", { locale: localeId })}
                          </div>
                        )}
                      </div>
                      <div className="text-right flex-shrink-0">
                        <div className="text-sm font-medium">{log.user_name}</div>
                        {!log.is_cleaner && (
                          <div className="text-xs text-muted-foreground">
                            {log.user_name === "Tidak tercatat" ? "Data lama, pengguna tidak tersimpan" : "Mengubah status, bukan pembersihan"}
                          </div>
                        )}
                        <div className="text-xs font-semibold text-primary">{formatCleaningPoints(log.points)} poin</div>
                        <div className="text-xs text-green-600">
                          Ready {log.updated_at && format(parseISO(log.updated_at), "HH:mm", { locale: localeId })} ✓
                        </div>
                        {log.turnaround_minutes !== null && log.turnaround_minutes >= 0 && (
                          <div className="text-xs text-blue-600">
                            Selisih: {formatTurnaround(log.turnaround_minutes)}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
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
