import { splitCleaningCredit } from '@/utils/cleaningWork';
import { useEffect, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Bed, Calendar, CheckCircle2, Clock, MapPin, Star, Trophy } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { jakartaDate } from '@/utils/housekeeping';
import {
  computeCleaningPointStats,
  computeCleaningStats,
  filterCleaningHistory,
  formatCleaningCount,
  formatCleaningDate,
  formatCleaningTime,
  formatRoomLabel,
  profileFirstName,
  profileInitials,
  type CleaningHistoryRange,
  type CleaningHistoryRow,
} from '@/utils/cleaningProfile';
import { formatCleaningPoints, parseCleaningCriteriaSnapshot } from '@/utils/cleaningPoints';

interface CleaningProfileViewProps {
  userId: string;
  profile: { name: string; email: string; roleLabel: string };
  storeId: string;
  storeName: string;
  isActive?: boolean | undefined;
  title: string;
  embedded?: boolean | undefined;
  onBack: () => void;
  headerAction?: ReactNode | undefined;
}

const RANGE_OPTIONS: readonly { value: CleaningHistoryRange; label: string }[] = [
  { value: '30d', label: '30 Hari Terakhir' },
  { value: '7d', label: '7 Hari Terakhir' },
  { value: 'today', label: 'Hari Ini' },
  { value: 'month', label: 'Bulan Ini' },
  { value: 'all', label: 'Semua' },
];

const PAGE_SIZE = 50;

export default function CleaningProfileView({
  userId,
  profile,
  storeId,
  storeName,
  isActive = true,
  title,
  embedded = false,
  onBack,
  headerAction,
}: CleaningProfileViewProps) {
  const queryClient = useQueryClient();
  const [range, setRange] = useState<CleaningHistoryRange>('30d');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [today, setToday] = useState(jakartaDate());
  const queryKey = ['cleaning-profile-history', storeId, userId];

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [range, userId, storeId]);

  useEffect(() => {
    const timer = setInterval(() => setToday(jakartaDate()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const { data: rows = [], isPending, isError, refetch } = useQuery({
    queryKey,
    enabled: Boolean(storeId && userId),
    queryFn: async (): Promise<CleaningHistoryRow[]> => {
      const { data: rooms, error: roomsError } = await supabase.from('rooms').select('id,name').eq('store_id', storeId);
      if (roomsError) throw roomsError;
      if (!rooms?.length) return [];
      const roomMap = new Map(rooms.map(room => [room.id, room.name]));
      const roomIds = rooms.map(room => room.id);
      const history: CleaningHistoryRow[] = [];
      for (let offset = 0; ; offset += 1000) {
        const historyPage = () => supabase.from('room_daily_status')
          .select('id,room_id,date,updated_at,cleaning_started_at,cleaning_points,cleaning_criteria,cleaning_work_items,updated_by,updated_by_name')
          .in('room_id', roomIds)
          .order('updated_at', { ascending: false }).order('id', { ascending: false })
          .range(offset, offset + 999);
        const [legacy, perCriterion] = await Promise.all([
          historyPage().eq('status', 'Aktif').eq('updated_by', userId).eq('cleaning_work_items', '[]'),
          historyPage().contains('cleaning_work_items', JSON.stringify([{ cleaner_id: userId, state: 'confirmed' }])),
        ]);
        if (legacy.error) throw legacy.error;
        if (perCriterion.error) throw perCriterion.error;
        const batch = [...(legacy.data ?? []), ...(perCriterion.data ?? [])];
        for (const item of batch.flatMap(splitCleaningCredit).filter(item => item.updated_by === userId)) {
          history.push({
            id: item.id,
            room_id: item.room_id,
            room_name: roomMap.get(item.room_id) ?? 'Kamar',
            date: item.date,
            updated_at: item.updated_at,
            cleaning_started_at: item.cleaning_started_at,
            cleaning_points: Number(item.cleaning_points ?? 0),
            cleaning_criteria: parseCleaningCriteriaSnapshot(item.cleaning_criteria),
          });
        }
        if ((legacy.data?.length ?? 0) < 1000 && (perCriterion.data?.length ?? 0) < 1000) break;
      }
      return history;
    },
  });

  useEffect(() => {
    if (!storeId || !userId) return;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { void queryClient.invalidateQueries({ queryKey }); }, 400);
    };
    const channel = supabase
      .channel(`cleaning-profile-${storeId}-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_daily_status' }, refresh)
      .subscribe();
    window.addEventListener('booking-changed', refresh);
    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
      window.removeEventListener('booking-changed', refresh);
    };
  }, [storeId, userId, queryClient]);

  const stats = computeCleaningStats(rows, today);
  const pointStats = computeCleaningPointStats(rows, today);
  const filtered = filterCleaningHistory(rows, range, today);
  const shown = filtered.slice(0, visibleCount);
  const displayName = profile.name || profile.email || 'Pengguna';
  const initials = profileInitials(profile.name, profile.email);
  const firstName = profileFirstName(profile.name, profile.email);

  const statCards = [
    { key: 'today', label: 'Hari Ini', value: stats.today, points: pointStats.today, cardClass: 'cleaning-stat-today', iconClass: 'cleaning-stat-today-icon', Icon: Calendar },
    { key: 'week', label: 'Minggu Ini', value: stats.week, points: pointStats.week, cardClass: 'cleaning-stat-week', iconClass: 'cleaning-stat-week-icon', Icon: Calendar },
    { key: 'month', label: 'Bulan Ini', value: stats.month, points: pointStats.month, cardClass: 'cleaning-stat-month', iconClass: 'cleaning-stat-month-icon', Icon: Calendar },
    { key: 'total', label: 'Total Keseluruhan', value: stats.total, points: pointStats.total, cardClass: 'cleaning-stat-total', iconClass: 'cleaning-stat-total-icon', Icon: Trophy },
  ] as const;

  return (
    <main className={`${embedded ? 'rounded-2xl' : 'min-h-screen'} cleaning-profile-canvas text-foreground pb-8`}>
      <div className="mx-auto max-w-2xl px-4 sm:px-6">
        <header className="flex items-center justify-between gap-2 py-5">
          <div className="flex items-center gap-2 min-w-0">
            <Button variant="ghost" size="icon" aria-label="Kembali" onClick={onBack} className="shrink-0">
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <h1 className="text-xl sm:text-2xl font-bold truncate">{title}</h1>
          </div>
          {headerAction && <div className="shrink-0">{headerAction}</div>}
        </header>

        <section aria-label="Kartu profil" className="bg-card border border-border/60 rounded-2xl p-5 shadow-sm flex items-center gap-4">
          <div className="relative shrink-0">
            <div className="h-20 w-20 sm:h-24 sm:w-24 rounded-full cleaning-profile-avatar flex items-center justify-center text-2xl sm:text-3xl font-bold tracking-wide">
              {initials}
            </div>
            {isActive && <span aria-hidden className="absolute bottom-1 right-1 h-4 w-4 rounded-full bg-success ring-2 ring-card" />}
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            <h2 className="text-lg sm:text-xl font-bold leading-snug break-words">{displayName}</h2>
            <div>
              <span className="inline-flex items-center rounded-full px-3 py-0.5 text-xs sm:text-sm font-semibold cleaning-profile-role-pill">
                {profile.roleLabel}
              </span>
            </div>
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground min-w-0">
              <MapPin className="h-4 w-4 shrink-0" />
              <span className="truncate">{storeName}</span>
            </p>
            {isActive && (
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 text-xs font-semibold cleaning-profile-active-pill">
                  <span className="h-2 w-2 rounded-full bg-success" />
                  Aktif
                </span>
              </div>
            )}
          </div>
        </section>

        <section aria-label="Statistik Pembersihan" className="mt-6">
          <h2 className="text-lg sm:text-xl font-bold mb-3">Statistik Pembersihan</h2>
          <div className="grid grid-cols-2 gap-3">
            {statCards.map(({ key, label, value, points, cardClass, iconClass, Icon }) => (
              <article key={key} className={`rounded-2xl p-3.5 sm:p-4 flex items-start gap-2.5 sm:gap-3 ${cardClass}`}>
                <div className={`h-9 w-9 sm:h-10 sm:w-10 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${iconClass}`}>
                  <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs sm:text-sm font-medium leading-tight">{label}</p>
                  <p className="text-2xl sm:text-3xl font-bold leading-tight mt-1 tabular-nums">{isPending ? '—' : formatCleaningCount(value)}</p>
                  <p className="text-[11px] sm:text-xs text-foreground/75 mt-1">Kamar dibersihkan</p>
                  <p className="text-xs font-semibold mt-1 tabular-nums">{isPending ? '—' : `${formatCleaningPoints(points)} Poin`}</p>
                </div>
              </article>
            ))}
          </div>

          <div className="mt-3 rounded-2xl px-4 py-3.5 cleaning-profile-banner flex items-center gap-3">
            <div className="h-9 w-9 rounded-full cleaning-profile-banner-icon flex items-center justify-center shrink-0">
              <Star className="h-4 w-4" />
            </div>
            <p className="text-xs sm:text-sm font-medium leading-snug">
              Terus semangat menjaga kualitas kebersihan, {firstName}! 💪
            </p>
          </div>
        </section>

        <section aria-label="Riwayat Pembersihan" className="mt-6">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-base sm:text-xl font-bold leading-tight">Riwayat Pembersihan</h2>
            <Select value={range} onValueChange={value => setRange(value as CleaningHistoryRange)}>
              <SelectTrigger aria-label="Filter periode riwayat pembersihan" className="w-auto shrink-0 h-9 px-3 rounded-full bg-card border-border/80 text-xs sm:text-sm font-medium gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RANGE_OPTIONS.map(option => (
                  <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {isPending && <p className="text-center py-10 text-sm text-muted-foreground">Memuat riwayat pembersihan...</p>}
          {isError && (
            <div className="py-8 text-center space-y-3 bg-card rounded-2xl border border-border/60 p-5">
              <p className="text-sm">Riwayat pembersihan belum dapat dimuat.</p>
              <Button variant="outline" size="sm" onClick={() => void refetch()}>Coba lagi</Button>
            </div>
          )}
          {!isPending && !isError && shown.length === 0 && (
            <div className="py-10 text-center text-sm text-muted-foreground bg-card rounded-2xl border border-border/60 px-4">
              Belum ada riwayat pembersihan pada periode ini.
            </div>
          )}
          {!isPending && !isError && shown.length > 0 && (
            <div className="space-y-2.5">
              {shown.map(item => {
                const itemPoints = Number(item.cleaning_points ?? 0);
                const itemCriteria = item.cleaning_criteria ?? [];
                return (
                <article key={item.id} className="bg-card border border-border/60 rounded-2xl p-3.5 shadow-sm space-y-2.5">
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-3">
                  <div className="h-11 w-11 rounded-xl cleaning-profile-role-pill flex items-center justify-center shrink-0">
                    <Bed className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold leading-tight">{formatCleaningDate(item.date)}</p>
                    <p className="text-xs text-muted-foreground truncate mt-0.5">{formatRoomLabel(item.room_name)}</p>
                  </div>
                  <div className="w-full sm:w-auto flex items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 sm:border-l border-border/60 sm:pl-3">
                    <div className="flex items-center gap-4">
                      <div>
                        <div className="flex items-center gap-1 text-xs sm:text-sm font-medium tabular-nums">
                          <Clock className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                          <span>{formatCleaningTime(item.cleaning_started_at)}</span>
                        </div>
                        <p className="text-[11px] text-muted-foreground pl-4">Mulai</p>
                      </div>
                      <div>
                        <div className="flex items-center gap-1 text-xs sm:text-sm font-medium tabular-nums">
                          <Clock className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                          <span>{formatCleaningTime(item.updated_at)}</span>
                        </div>
                        <p className="text-[11px] text-muted-foreground pl-4">Selesai</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {itemPoints > 0 && (
                        <span className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold cleaning-profile-role-pill tabular-nums">
                          +{formatCleaningPoints(itemPoints)} Poin
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold cleaning-profile-active-pill">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Selesai
                      </span>
                    </div>
                  </div>
                  </div>
                  {itemCriteria.length > 0 && (
                    <p className="text-xs text-muted-foreground pt-2 border-t border-border/60 break-words">
                      Kriteria: {itemCriteria.map(c => `${c.name} (${formatCleaningPoints(c.points)})`).join(' · ')}
                    </p>
                  )}
                </article>
                );
              })}
              {filtered.length > shown.length && (
                <div className="pt-2 text-center">
                  <Button variant="outline" size="sm" onClick={() => setVisibleCount(count => count + PAGE_SIZE)}>
                    Tampilkan lebih banyak ({formatCleaningCount(filtered.length - shown.length)} lainnya)
                  </Button>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}