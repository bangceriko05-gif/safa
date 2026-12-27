import AnkaLoadingIcon from "@/components/AnkaLoadingIcon";
import { useRoomStatusRealtime } from '@/hooks/useRoomStatusRealtime';
import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Bell, Brush, Check, ChevronRight, Clock, LogOut, RefreshCw, Search, Sparkles, Undo2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useStore } from '@/contexts/StoreContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Progress } from '@/components/ui/progress';
import { Checkbox } from '@/components/ui/checkbox';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { housekeepingRooms, jakartaDate, canConfirmCleaning, canRejectCleaning, cleaningTabStage, initialCleaningCriteria, type CleaningStage, type HousekeepingStatus } from '@/utils/housekeeping';
import { logActivity } from '@/utils/activityLogger';
import { toast } from 'sonner';
import { type ViewedUserProfile } from '@/utils/userProfileAccess';
import CleaningProfileView from '@/components/CleaningProfileView';
import { isReadyApprover } from '@/utils/roomReadyApproval';
import CleaningCriteriaDetails from '@/components/CleaningCriteriaDetails';
import { profileInitials } from '@/utils/cleaningProfile';
import { cleaningTakeovers, cleaningVisibleStages, remainingCleaningCriteria, roomCleaningWork, parseCleaningWork } from '@/utils/cleaningWork';
import { cleaningCriterionCleaner, formatCleaningPoints, sumCleaningPoints, type CleaningPointCriterion, parseCleaningCriteriaSnapshot } from '@/utils/cleaningPoints';
import HousekeepingNotificationSettings from '@/components/HousekeepingNotificationSettings';
import { useHousekeepingSoundPreferences } from '@/hooks/useHousekeepingSoundPreferences';
import { playHousekeepingSound } from '@/lib/housekeepingSoundPlayer';
import { disablePush } from '@/lib/pushNotifications';
import { AnkaCareCard } from '@/components/AnkaCareCard';
import { DEFAULT_HOUSEKEEPING_SOUND_PREFERENCES, housekeepingSoundForChange, isHousekeepingSoundEnabled } from '@/utils/housekeepingNotifications';

const timeLabel = (value: string) => new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(value));

export default function Housekeeping({ viewedProfile, onBack }: { viewedProfile?: ViewedUserProfile; onBack?: () => void } = {}) {
  const navigate = useNavigate();
  const { currentStore, userStores, setCurrentStore, isLoading, isStoreInactive } = useStore();
  const queryClient = useQueryClient();
  const [userId, setUserId] = useState<string | null>(null);
  const [authLoaded, setAuthLoaded] = useState(false);
  const [profile, setProfile] = useState({ name: '', email: '' });
  const [roleLabel, setRoleLabel] = useState('');
  const [reviewer, setReviewer] = useState(false);
  const [readyReviewer, setReadyReviewer] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [stage, setStage] = useState<CleaningStage>('dirty');
  const [search, setSearch] = useState('');
  const [today, setToday] = useState(jakartaDate());
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; name: string; approve?: boolean; reject?: boolean; readOnly?: boolean } | null>(null);
  const [selectedCriteriaIds, setSelectedCriteriaIds] = useState<string[]>([]);
  const [takeoverWarning, setTakeoverWarning] = useState(false);
  const [showProfile, setShowProfile] = useState(Boolean(viewedProfile));
  const [notificationOpen, setNotificationOpen] = useState(false);
  const key = ['housekeeping', currentStore?.id, userId, today];
  const { data: soundPreferences = DEFAULT_HOUSEKEEPING_SOUND_PREFERENCES } = useHousekeepingSoundPreferences(userId);
  const soundPreferencesRef = useRef(soundPreferences);
  const reviewerRef = useRef(reviewer);
  const todayRef = useRef(today);
  const tasksRef = useRef<HousekeepingStatus[]>([]);
  const notificationKeysRef = useRef(new Set<string>());
  const autoplayWarningRef = useRef(false);
  soundPreferencesRef.current = soundPreferences;
  reviewerRef.current = reviewer;
  todayRef.current = today;

  useEffect(() => {
    setShowProfile(Boolean(viewedProfile));
  }, [viewedProfile?.id]);

  useEffect(() => {
    let active = true;
    let revision = 0;
    const validateUser = async () => {
      const request = ++revision;
      const { data, error } = await supabase.auth.getUser();
      if (!active || request !== revision) return;
      setUserId(error ? null : data.user?.id ?? null);
      setAuthLoaded(true);
      const user = error ? null : data.user;
      setProfile({ name: '', email: user?.email ?? '' });
      setRoleLabel('');
      setReviewer(false); setReadyReviewer(false);
      if (user) {
        const [accountResult, rolesResult, superAdminResult] = await Promise.all([
          supabase.from('profiles').select('name,email').eq('id', user.id).maybeSingle(),
          supabase.from('user_roles').select('role').eq('user_id', user.id),
          supabase.rpc('is_super_admin', { _user_id: user.id }),
        ]);
        if (active && request === revision) {
          const account = accountResult.data;
          setReadyReviewer(isReadyApprover(rolesResult.error ? [] : (rolesResult.data ?? []).map(row => row.role), superAdminResult.data === true));
          setReviewer(canConfirmCleaning(rolesResult.error ? [] : (rolesResult.data ?? []).map(row => row.role), superAdminResult.data === true));
          setProfile({ name: account?.name ?? '', email: account?.email || user.email || '' });
          const labels: Record<string, string> = { admin: 'Admin', leader: 'Leader', owner: 'Owner', akuntan: 'Akuntan', user: 'User', cashier: 'Kasir', kasir: 'Kasir', staff: 'Staff', super_admin: 'Super Admin' };
          setRoleLabel(superAdminResult.data === true ? 'Super Admin' : rolesResult.error ? 'Belum dapat dimuat' : [...new Set((rolesResult.data ?? []).map(row => labels[row.role] ?? row.role))].join(', ') || 'Belum ditetapkan');
        }
      }
    };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        revision++;
        setUserId(null);
        setProfile({ name: '', email: '' });
        setRoleLabel('');
      setReviewer(false); setReadyReviewer(false);
        setAuthLoaded(true);
      } else {
        setTimeout(() => { if (active) void validateUser(); }, 0);
      }
    });
    void validateUser();
    const timer = setInterval(() => setToday(jakartaDate()), 60_000);
    return () => { active = false; subscription.unsubscribe(); clearInterval(timer); };
  }, []);

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: key,
    enabled: Boolean(userId && currentStore && !isStoreInactive),
    queryFn: async () => {
      if (!currentStore) throw new Error('Outlet unavailable');
      const { data: rooms, error } = await supabase.from('rooms').select('id,name,room_categories(name)').eq('store_id', currentStore.id).order('name');
      if (error) throw error;
      const statuses: HousekeepingStatus[] = [];
      if (rooms?.length) {
        for (let offset = 0; ; offset += 1000) {
          const result = await supabase.from('room_daily_status').select('*').in('room_id', rooms.map(room => room.id)).or(`date.eq.${today},and(cleaning_ready_requested.eq.true,status.eq.Kotor,cleaning_confirmed_at.is.null)`).order('date', { ascending: false }).order('id').range(offset, offset + 999);
          if (result.error) throw result.error;
          statuses.push(...(result.data ?? []));
          if ((result.data?.length ?? 0) < 1000) break;
        }
      }
      const tasks = housekeepingRooms(statuses, today);
      const ids = [...new Set(tasks.flatMap(task => [task.cleaning_started_by, task.cleaning_submitted_by, task.cleaning_confirmed_by, task.updated_by]).filter((id): id is string => Boolean(id)))];
      const profiles = ids.length ? await supabase.from('profiles').select('id,name').in('id', ids) : { data: [] };
      return { rooms: rooms ?? [], tasks, names: new Map((profiles.data ?? []).map(profile => [profile.id, profile.name])) };
    },
  });

  const { data: criteria = [] } = useQuery({
    queryKey: ['cleaning-point-criteria', currentStore?.id],
    enabled: Boolean(userId && currentStore && !isStoreInactive),
    queryFn: async (): Promise<CleaningPointCriterion[]> => {
      if (!currentStore?.id) return [];
      const { data: rows, error } = await supabase
        .from('cleaning_point_criteria')
        .select('id,store_id,name,points,sort_order')
        .eq('store_id', currentStore.id)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true });
      if (error) throw error;
      return (rows ?? []).map(row => ({
        id: row.id,
        store_id: row.store_id,
        name: row.name,
        points: Number(row.points),
        sort_order: row.sort_order,
      }));
    },
  });

  tasksRef.current = data?.tasks ?? [];
  const handleStatusSound = ({ next }: { next: HousekeepingStatus }) => {
    if (viewedProfile) return;
    const kind = housekeepingSoundForChange(tasksRef.current, next, todayRef.current, reviewerRef.current);
    if (!kind || !isHousekeepingSoundEnabled(soundPreferencesRef.current, kind)) return;
    const notificationKey = `${next.id}:${next.updated_at}:${kind}`;
    if (notificationKeysRef.current.has(notificationKey)) return;
    notificationKeysRef.current.add(notificationKey);
    if (notificationKeysRef.current.size > 100) notificationKeysRef.current.delete(notificationKeysRef.current.values().next().value ?? '');
    void playHousekeepingSound(kind, soundPreferencesRef.current).catch(error => {
      console.error('Housekeeping notification sound failed', error);
      if (!autoplayWarningRef.current) {
        autoplayWarningRef.current = true;
        toast.error('Browser menahan suara otomatis. Buka pengaturan notifikasi lalu klik Coba Suara untuk mengaktifkannya.');
      }
    });
  };

  useRoomStatusRealtime(
    userId && !isStoreInactive ? currentStore?.id : undefined,
    data?.rooms.map(room => room.id) ?? [],
    () => queryClient.invalidateQueries({ queryKey: key }),
    handleStatusSound,
  );

  useEffect(() => {
    if (!currentStore || !userId || isStoreInactive) return;
    let timer: ReturnType<typeof setTimeout>;
    const refreshRooms = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { void queryClient.invalidateQueries({ queryKey: ['housekeeping', currentStore.id, userId] }); }, 400);
    };
    const channel = supabase.channel(`housekeeping-rooms-${currentStore.id}-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'rooms', filter: `store_id=eq.${currentStore.id}` }, refreshRooms)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rooms', filter: `store_id=eq.${currentStore.id}` }, refreshRooms).subscribe();
    return () => { clearTimeout(timer); void supabase.removeChannel(channel); };
  }, [currentStore?.id, userId, isStoreInactive, queryClient]);

  const logout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await disablePush().catch(() => undefined);
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      queryClient.clear();
      setUserId(null);
      setProfile({ name: '', email: '' });
      setRoleLabel('');
      setReviewer(false); setReadyReviewer(false);
      navigate('/auth?next=%2Fprofil', { replace: true });
      toast.success('Berhasil logout');
    } catch (error) {
      console.error('Housekeeping logout failed', error);
      toast.error('Belum berhasil logout. Periksa koneksi internet dan coba lagi.');
    } finally {
      setLoggingOut(false);
    }
  };

  const action = async (id: string, name: string, command: 'start' | 'complete' | 'approve' | 'reject') => {
    if (viewedProfile || !userId || !currentStore || busy) return;
    setBusy(id);
    try {
      let awardedPoints = 0;
      const task = data?.tasks.find(item => item.id === id);
      const perCriterion = command !== 'start';
      if (command === 'start') {
        const { error } = await supabase.rpc('housekeeping_action', { p_status_id: id, p_action: 'start' });
        if (error) throw error;
      } else if (task) {
        const ids = command === 'approve' ? roomCleaningWork(task).filter(item => item.state === 'pending').map(item => item.id) : selectedCriteriaIds;
        const { data: earned, error } = command === 'complete' ? await supabase.rpc('submit_cleaning_criteria', {
          p_status_id: id, p_criteria_ids: selectedCriteriaIds,
          p_expected_updated_at: task.updated_at, p_confirm_replacement: takeoverWarning,
        }) : await supabase.rpc('cleaning_criteria_action', {
          p_status_id: id, p_action: command,
          p_criteria_ids: ids, p_expected_updated_at: task.updated_at,
        });
        if (error) throw error;
        awardedPoints = Number(earned ?? 0);
      } else throw new Error('Cleaning task unavailable');
      await queryClient.cancelQueries({ queryKey: key });
      const result = await refetch();
      if (result.error) throw result.error;
      const saved = result.data?.tasks.find(task => task.id === id);
      const expectedStage: CleaningStage = command === 'start' || command === 'reject' ? 'process' : command === 'complete' ? 'confirmation' : 'done';
      if (command === 'start' && saved?.stage !== expectedStage) throw new Error('Status changed');
      void queryClient.invalidateQueries({ queryKey: ['cleaning-profile-history', currentStore.id] });
      const pointsSuffix = command === 'approve' && awardedPoints > 0 ? ` (+${formatCleaningPoints(awardedPoints)} poin)` : '';
      void logActivity({ actionType: 'updated', entityType: 'Room', entityId: saved?.room_id ?? data?.tasks.find(task => task.id === id)?.room_id, storeId: currentStore.id, description: `${command === 'reject' ? 'Memeriksa Belum Bersih dan mengembalikan proses pembersihan' : command === 'start' ? 'Mulai membersihkan' : command === 'complete' ? 'Mengajukan konfirmasi pembersihan' : 'Mengonfirmasi pembersihan'} kamar ${name}${pointsSuffix}` });
      setStage(perCriterion && command === 'approve' && saved?.status === 'Kotor' ? 'dirty' : command === 'start' || command === 'reject' ? cleaningTabStage('process', reviewer) : command === 'complete' ? cleaningTabStage('confirmation', reviewer) : 'done');
      toast.success(command === 'reject' ? `Kamar ${name} belum bersih dan kembali ke proses pembersihan` : command === 'start' ? `Pembersihan kamar ${name} dimulai` : command === 'complete' ? `Kamar ${name} menunggu konfirmasi` : `Kriteria pembersihan kamar ${name} dikonfirmasi${pointsSuffix}`);
      window.dispatchEvent(new CustomEvent('booking-changed'));
    } catch (error) {
      console.error('Housekeeping action failed', error);
      toast.error('Status kamar belum berhasil diperbarui. Muat ulang daftar dan coba kembali.');
      void refetch();
    } finally { setBusy(null); setConfirm(null); setTakeoverWarning(false); }
  };

  const openCompleteConfirm = (id: string, name: string) => {
    setSelectedCriteriaIds(initialCleaningCriteria());
    setConfirm({ id, name });
  };

  const toggleCriterion = (criterionId: string) => {
    setSelectedCriteriaIds(prev => prev.includes(criterionId) ? prev.filter(id => id !== criterionId) : [...prev, criterionId]);
  };

  const tasks = (data?.tasks ?? []).filter(task => !viewedProfile || cleaningVisibleStages(task, criteria, reviewer).includes('dirty') || roomCleaningWork(task).some(item => item.cleaner_id === viewedProfile.id) || task.cleaning_started_by === viewedProfile.id);
  const counts = { dirty: 0, process: 0, confirmation: 0, done: 0 };
  for (const task of tasks) for (const tab of cleaningVisibleStages(task, criteria, reviewer)) counts[tab]++;
  const total = tasks.length;
  const tabs: { value: CleaningStage; label: string }[] = [
    { value: 'dirty', label: 'Perlu Dibersihkan' },
    reviewer ? { value: 'confirmation', label: 'Konfirmasi' } : { value: 'process', label: 'Proses' },
    { value: 'done', label: 'Selesai' },
  ];
  const visible = tasks.filter(task => cleaningVisibleStages(task, criteria, reviewer).includes(stage)).filter(task => {
    const room = data?.rooms.find(room => room.id === task.room_id);
    return `${room?.name} ${room?.room_categories?.name ?? ''}`.toLowerCase().includes(search.toLowerCase());
  });
  const pendingTask = data?.tasks.find(task => task.id === confirm?.id);
  const takeovers = pendingTask && userId ? cleaningTakeovers(pendingTask, selectedCriteriaIds, userId) : [];
  const pendingCriteria = pendingTask ? roomCleaningWork(pendingTask).filter(item => confirm?.readOnly || item.state === 'pending') : [];
  const reworkCriteria = parseCleaningCriteriaSnapshot(pendingTask?.cleaning_rework_criteria);
  const workCriteria = confirm?.reject ? pendingCriteria : pendingTask ? remainingCleaningCriteria(pendingTask, criteria, userId || undefined) : [];
  const selectedPoints = sumCleaningPoints(workCriteria.filter(item => selectedCriteriaIds.includes(item.id)));
  const pendingCleaner = cleaningCriterionCleaner(true, data?.names.get(pendingTask?.cleaning_submitted_by || pendingTask?.cleaning_started_by || ''));

  const displayedProfile = viewedProfile ?? profile;
  const displayedRole = viewedProfile?.roleLabel ?? roleLabel;
  const displayedInitials = profileInitials(displayedProfile.name, displayedProfile.email);
  const targetUserId = viewedProfile?.id ?? userId;
  const accountDetails = <section aria-label="Profil pengguna" className="flex items-center gap-3 border-b border-border pb-4 mb-5 w-full">
    <button
      type="button"
      onClick={() => setShowProfile(true)}
      aria-label={viewedProfile ? `Lihat statistik dan riwayat ${displayedProfile.name || displayedProfile.email}` : 'Buka Profil Saya'}
      className="flex items-center gap-3 min-w-0 flex-1 text-left rounded-xl p-2 -m-2 hover:bg-card/80 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="h-10 w-10 rounded-full cleaning-profile-avatar flex items-center justify-center text-sm font-bold shrink-0">{displayedInitials}</span>
      <div className="min-w-0 flex-1">
        <p className="text-xs text-muted-foreground">{viewedProfile ? 'Profil Pengguna' : 'Profil Saya'}</p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="font-semibold break-words">{displayedProfile.name || displayedProfile.email || 'Pengguna'}</p>
          <p className="text-xs font-medium text-primary">Role: {displayedRole || 'Memuat...'}</p>
        </div>
        {displayedProfile.name && displayedProfile.email && <p className="text-xs text-muted-foreground break-all">{displayedProfile.email}</p>}
      </div>
      <ChevronRight className="h-5 w-5 text-muted-foreground shrink-0" />
    </button>
    {!viewedProfile && <Button variant="outline" className="shrink-0 h-11" onClick={() => void logout()} disabled={loggingOut}>
      {loggingOut ? <AnkaLoadingIcon className="h-4 w-4 mr-2" /> : <LogOut className="h-4 w-4 mr-2" />}Logout
    </Button>}
  </section>;

  if (!authLoaded) return <div className="min-h-screen flex items-center justify-center bg-background"><AnkaLoadingIcon className="h-7 w-7 text-primary" aria-label="Memuat" /></div>;
  if (!userId) return <Navigate to="/auth?next=%2Fprofil" replace />;
  if (isLoading) return <div className="min-h-screen flex items-center justify-center bg-background"><AnkaLoadingIcon className="h-7 w-7 text-primary" aria-label="Memuat" /></div>;
  if (isStoreInactive || !currentStore) return <main className="min-h-screen bg-background p-6 flex flex-col items-center justify-center gap-4"><div className="w-full max-w-4xl">{accountDetails}</div><h1 className="text-2xl font-bold">Housekeeping</h1><p>{isStoreInactive ? 'Outlet belum aktif.' : 'Belum ada outlet yang dapat diakses.'}</p><Button onClick={() => navigate('/select-store?next=%2Fprofil')}>Pilih Outlet</Button></main>;

  const notificationSettings = !viewedProfile ? <HousekeepingNotificationSettings userId={userId} open={notificationOpen} onOpenChange={setNotificationOpen} /> : null;

  if (showProfile && targetUserId) {
    return (
      <>
      <CleaningProfileView
        userId={targetUserId}
        profile={{ name: displayedProfile.name, email: displayedProfile.email, roleLabel: displayedRole || 'Belum ditetapkan' }}
        storeId={currentStore.id}
        storeName={currentStore.name}
        isActive={!isStoreInactive}
        title={viewedProfile ? 'Profil Pengguna' : 'Profil Saya'}
        embedded={Boolean(viewedProfile)}
        onBack={() => {
          if (viewedProfile && onBack) onBack();
          else setShowProfile(false);
        }}
        headerAction={viewedProfile ? <Button variant="outline" size="sm" onClick={() => setShowProfile(false)}>Tugas Hari Ini</Button> : <Button variant="outline" size="sm" onClick={() => setNotificationOpen(true)}><Bell className="h-4 w-4 mr-2" />Notifikasi</Button>}
      />
      {notificationSettings}
      </>
    );
  }

  return <main className={`${viewedProfile ? '' : 'min-h-screen'} bg-muted/40 text-foreground pb-6`}>
    <div className="mx-auto max-w-4xl px-4 sm:px-6">
      <header className="flex items-center justify-between gap-3 py-6">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0"><Button variant="ghost" size="icon" aria-label={viewedProfile ? 'Kembali ke profil pengguna' : 'Kembali ke dashboard'} onClick={() => viewedProfile ? setShowProfile(true) : onBack ? onBack() : navigate('/dashboard')}><ArrowLeft className="h-6 w-6" /></Button><h1 className="text-2xl sm:text-3xl font-bold">Housekeeping</h1></div>
        <Button variant="ghost" size="icon" aria-label={viewedProfile ? 'Lihat kamar perlu dibersihkan' : 'Pengaturan notifikasi housekeeping'} onClick={() => { if (viewedProfile) { setStage('dirty'); setSearch(''); } else setNotificationOpen(true); }} className="relative shrink-0"><Bell className="h-6 w-6" />{counts.dirty > 0 && <span className="absolute right-2 top-1 h-2.5 w-2.5 rounded-full bg-destructive" />}</Button>
      </header>
      {accountDetails}
      {!viewedProfile && <div className="mb-5"><AnkaCareCard /></div>}
      <div className="flex items-center gap-3 mb-5"><Select disabled={Boolean(viewedProfile)} value={currentStore.id} onValueChange={id => { const store = userStores.find(store => store.id === id); if (store) { setCurrentStore(store); setSearch(''); } }}><SelectTrigger className="bg-card min-w-0 flex-1" aria-label="Outlet"><SelectValue /></SelectTrigger><SelectContent>{userStores.map(store => <SelectItem key={store.id} value={store.id}>{store.name}</SelectItem>)}</SelectContent></Select><Button variant="outline" size="icon" aria-label="Muat ulang daftar kamar" onClick={() => void refetch()}><RefreshCw className="h-4 w-4" /></Button></div>
      <section className="flex items-center gap-3 sm:gap-5 bg-destructive text-destructive-foreground rounded-lg px-4 py-5 sm:p-6">
        <Brush className="h-10 w-10 sm:h-12 sm:w-12 shrink-0" /><div className="min-w-0 flex-1"><h2 className="text-lg sm:text-2xl font-bold leading-snug">Kamar Perlu Dibersihkan</h2><p className="text-sm mt-1">{counts.process} kamar sedang dibersihkan</p></div><span className="shrink-0 rounded-lg bg-card text-destructive px-3 py-3 font-bold text-sm sm:text-lg">{counts.dirty} Kamar</span>
      </section>
      <nav aria-label="Status pembersihan" className="grid grid-cols-3 gap-2 mt-6 mb-5">{tabs.map(tab => <Button key={tab.value} data-navigation aria-pressed={stage === tab.value} variant="secondary" className="h-auto min-h-12 whitespace-normal text-xs sm:text-sm px-2" onClick={() => setStage(tab.value)}>{tab.label} ({counts[tab.value]})</Button>)}</nav>
      <div className="relative mb-4"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input className="pl-9 bg-card" placeholder="Cari kamar atau kategori" value={search} onChange={event => setSearch(event.target.value)} aria-label="Cari kamar" /></div>
      <section aria-label="Daftar kamar" className="space-y-3">
        {isPending && <p className="text-center py-12 text-muted-foreground">Memuat kamar...</p>}
        {isError && <div className="py-10 text-center space-y-3"><p>Daftar kamar belum bisa dimuat.</p><Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button></div>}
        {!isPending && !isError && !visible.length && <div className="py-12 text-center text-muted-foreground"><Sparkles className="h-10 w-10 mx-auto mb-3 text-success" /><p>{search ? 'Kamar tidak ditemukan.' : stage === 'dirty' ? 'Tidak ada kamar yang perlu dibersihkan.' : stage === 'process' ? 'Belum ada pembersihan yang sedang berjalan.' : stage === 'confirmation' ? 'Belum ada pembersihan menunggu konfirmasi.' : 'Belum ada kamar selesai dibersihkan hari ini.'}</p></div>}
        {visible.map(task => {
          const room = data?.rooms.find(room => room.id === task.room_id);
          const person = data?.names.get(task.stage === 'done' ? task.updated_by ?? '' : task.cleaning_started_by ?? '');
          const isRemaining = stage === 'dirty';
          const cardStage = isRemaining ? 'dirty' : task.stage;
          const canAct = !viewedProfile && (isRemaining ? remainingCleaningCriteria(task, criteria, userId || undefined).length > 0 : task.stage === 'confirmation' && (task.cleaning_ready_requested ? readyReviewer : reviewer) || task.stage === 'process' && task.cleaning_started_by === userId && !task.cleaning_submitted_at);
          return <article key={task.id} className="bg-card border border-border rounded-lg p-4 sm:p-5 flex flex-wrap sm:flex-nowrap items-center gap-4 shadow-sm">
            <div className={`self-stretch w-1.5 shrink-0 rounded-full ${task.stage === 'done' ? 'bg-success' : task.stage !== 'dirty' ? 'bg-occupancy-low' : 'bg-destructive'}`} />
            <div className="min-w-0 flex-1 basis-[calc(100%-2rem)] sm:basis-0">
              <p className="text-sm text-muted-foreground font-semibold break-words">{room?.room_categories?.name || 'Kamar'}</p>
              <h3 className="text-2xl sm:text-3xl font-bold break-words mt-1">{room?.name}</h3>
              <div className="text-xs sm:text-sm mt-2 flex items-start gap-1.5 text-muted-foreground"><Clock className="h-4 w-4 shrink-0 mt-0.5" /><span>{task.stage === 'done' ? 'Dikonfirmasi' : task.stage === 'confirmation' ? 'Diajukan' : task.stage === 'process' ? 'Mulai' : 'Ditandai kotor'} {timeLabel(task.stage === 'confirmation' ? task.cleaning_submitted_at ?? task.updated_at : task.stage === 'process' ? task.cleaning_started_at ?? task.updated_at : task.updated_at)} WIB</span></div>
              {!isRemaining && person && <p className="text-xs text-muted-foreground mt-1 break-words">Petugas: {person}</p>}
              {task.cleaning_ready_requested && <p className="text-xs text-primary mt-1">Set Ready · {task.date} · {task.stage === 'done' ? 'Disetujui' : 'Proses'}</p>}
              {task.cleaning_rejected_at && <p className="text-xs text-destructive mt-1 break-words">Diperiksa oleh: {task.cleaning_rejected_name || 'Penanggung jawab'} · Belum Bersih · {timeLabel(task.cleaning_rejected_at)} WIB</p>}
              {!isRemaining && parseCleaningCriteriaSnapshot(task.cleaning_rework_criteria).map(item => <p key={`rework-${item.id}`} className="text-xs text-destructive mt-1 break-words">Perlu dibersihkan ulang: {item.name}</p>)}
              {task.cleaning_confirmed_by && <p className="text-xs text-muted-foreground mt-1 break-words">Dikonfirmasi oleh: {data?.names.get(task.cleaning_confirmed_by) || 'Penanggung jawab'}</p>}
              {isRemaining && remainingCleaningCriteria(task, criteria).map(item => <p key={item.id} className="text-sm mt-2 font-medium">{item.name}</p>)}
              {!isRemaining && roomCleaningWork(task).filter(item => stage === 'done' || item.state === 'pending').map(item => {
                const cleaner = item.cleaner_name || data?.names.get(item.cleaner_id) || data?.names.get(task.cleaning_submitted_by || task.cleaning_started_by || '');
                const inspector = item.reviewer_name || data?.names.get(item.reviewer_id || '') || task.cleaning_confirmed_name || data?.names.get(task.cleaning_confirmed_by || '') || 'Penanggung jawab';
                return <div key={item.id} className="text-xs mt-2"><p className="font-medium break-words">{item.name}</p>{item.state === 'confirmed' ? <p className="flex items-start gap-1.5 text-muted-foreground"><Check aria-label="Sudah bersih" className="h-4 w-4 shrink-0 text-success" /><span className="break-words">Diperiksa oleh: {inspector}</span></p> : <p className="text-muted-foreground break-words">Dibersihkan oleh: {cleaner || 'Petugas'}</p>}<p className="text-primary break-words">Point {cleaner || 'petugas'}: {formatCleaningPoints(item.points)}</p></div>;
              })}
              {!isRemaining && task.stage === 'confirmation' && !reviewer && <p className="text-sm text-primary font-medium mt-2">Menunggu konfirmasi</p>}
              {!isRemaining && task.stage === 'process' && task.cleaning_started_by !== userId && <p className="text-sm text-muted-foreground mt-2">Sedang dibersihkan</p>}
            </div>
            <div className="flex flex-wrap gap-2 max-w-full shrink-0 w-full sm:w-auto pl-5 sm:pl-0">
            {!canAct && task.stage !== 'dirty' && <Button variant="outline" className="h-11" onClick={() => setConfirm({ id: task.id, name: room?.name ?? '', readOnly: true })}>Rincian Pembersihan</Button>}
            {!isRemaining && canRejectCleaning(task, today, reviewer, readyReviewer, Boolean(viewedProfile)) && <Button variant="outline" disabled={Boolean(busy)} className="h-11 text-destructive" onClick={() => { setSelectedCriteriaIds([]); setConfirm({ id: task.id, name: room?.name ?? '', reject: true }); }}><Undo2 className="h-4 w-4 mr-2" />Belum Bersih</Button>}
            {task.stage === 'done' ? <span className="inline-flex items-center gap-2 text-success font-semibold"><Check className="h-5 w-5" />Bersih</span> : canAct && <Button disabled={Boolean(busy)} variant={cardStage === 'dirty' ? 'destructive' : 'default'} className="h-11 max-w-full shrink-0" onClick={() => isRemaining ? openCompleteConfirm(task.id, room?.name ?? '') : task.stage === 'confirmation' ? setConfirm({ id: task.id, name: room?.name ?? '', approve: true }) : openCompleteConfirm(task.id, room?.name ?? '')}>
              {busy === task.id ? <AnkaLoadingIcon className="h-4 w-4 mr-2" /> : <Brush className="h-4 w-4 mr-2" />}{isRemaining ? 'Bersihkan Kriteria' : task.stage === 'confirmation' ? 'Konfirmasi' : 'Selesai Bersihkan'}
            </Button>}
            </div>
          </article>;
        })}
      </section>
      <footer className="border-t border-border mt-7 pt-5 flex gap-3 items-center"><Sparkles className="h-8 w-8 text-success shrink-0" /><div className="flex-1 min-w-0"><div className="flex justify-between gap-3 text-sm font-bold mb-3"><span>Progress Hari Ini</span><span className="shrink-0">{counts.done} / {total} Kamar</span></div><Progress value={total ? counts.done / total * 100 : 0} aria-label="Progress pembersihan" className="h-2.5 [&>div]:bg-success" /><p className="text-xs text-muted-foreground mt-2">Selesai dibersihkan · {new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date())}</p></div></footer>
    </div>
    {notificationSettings}
    <AlertDialog open={Boolean(confirm)} onOpenChange={open => { if (!open && !busy) { setConfirm(null); setTakeoverWarning(false); } }}>
      <AlertDialogContent className="max-h-[90dvh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle>{takeoverWarning ? 'Konfirmasi petugas · Kamar' : confirm?.readOnly ? 'Rincian Pembersihan · Kamar' : confirm?.reject ? 'Belum Bersih · Kamar' : confirm?.approve ? 'Konfirmasi pembersihan' : 'Kamar'} {confirm?.name}{takeoverWarning || confirm?.approve || confirm?.reject || confirm?.readOnly ? '' : ' sudah bersih?'}</AlertDialogTitle>
          <AlertDialogDescription>
            {takeoverWarning ? 'Apakah Anda yang membersihkan ruangan ini? Bukannya petugas sebelumnya? Pilih Ya hanya jika Anda benar-benar membersihkan kriteria berikut.' : confirm?.readOnly ? 'Rincian kriteria dan petugas pembersihan kamar.' : confirm?.reject ? 'Pilih kriteria yang masih kotor. Hanya bagian yang dipilih perlu dibersihkan ulang oleh petugas.' : confirm?.approve ? 'Kriteria yang diajukan akan disetujui dan poin diberikan kepada petugas masing-masing. Kamar Ready setelah seluruh kriteria disetujui.' : 'Pembersihan akan diajukan kepada Leader, Admin atau Akuntan. Kamar tetap Kotor sampai dikonfirmasi.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {takeoverWarning && <section role="alert" className="space-y-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
          {takeovers.map(item => <p key={item.id} className="text-sm break-words"><strong>{item.name}</strong>: Bukannya {item.cleaner_name || data?.names.get(item.cleaner_id) || 'petugas sebelumnya'} yang membersihkan? Petugas pengganti: <strong>{profile.name || profile.email}</strong>.</p>)}
          <p className="text-sm">Ya: pengajuan dicatat atas nama Anda. Riwayat petugas sebelumnya tetap tersimpan dan poin baru diberikan setelah diperiksa.</p>
        </section>}
        {(confirm?.approve || confirm?.readOnly || (!confirm?.reject && reworkCriteria.length > 0)) && pendingCriteria.length > 0 && <section className="space-y-2"><h3 className="text-sm font-semibold">Kriteria Sudah Dibersihkan</h3><CleaningCriteriaDetails items={pendingCriteria} cleaner={pendingCleaner} /><p className="font-semibold text-sm">Total: {formatCleaningPoints(sumCleaningPoints(pendingCriteria))} poin</p></section>}
        {confirm?.readOnly && reworkCriteria.length > 0 && <section className="space-y-2"><h3 className="text-sm font-semibold">Perlu Dibersihkan Ulang</h3>{reworkCriteria.map(item => <p key={item.id} className="text-sm text-destructive break-words">{item.name}</p>)}</section>}
        {!takeoverWarning && !confirm?.approve && !confirm?.readOnly && workCriteria.length > 0 && (
          <div className="space-y-3 py-1">
            <p className="text-sm font-semibold">{confirm?.reject ? 'Kriteria yang Masih Kotor' : reworkCriteria.length ? 'Kriteria Dibersihkan Ulang' : 'Kriteria Pembersihan'}</p>
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {workCriteria.map(item => {
                const checked = selectedCriteriaIds.includes(item.id);
                return (
                  <label key={item.id} className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 cursor-pointer">
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Checkbox checked={checked} onCheckedChange={() => toggleCriterion(item.id)} disabled={Boolean(busy)} />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium break-words">{item.name}</span>
                        {!confirm?.reject && cleaningCriterionCleaner(checked, profile.name) && <span className="block text-xs text-muted-foreground break-words mt-0.5">Dicentang oleh: {cleaningCriterionCleaner(checked, profile.name)}</span>}
                      </span>
                    </span>
                    <span className="text-xs font-semibold text-primary shrink-0 tabular-nums">+{formatCleaningPoints(item.points)} poin</span>
                  </label>
                );
              })}
            </div>
            {!confirm?.reject && <div className="flex items-center justify-between rounded-lg bg-muted/60 px-3 py-2 text-sm font-semibold">
              <span>Total Point Didapat</span>
              <span className="text-primary tabular-nums">{formatCleaningPoints(selectedPoints)} Poin</span>
            </div>}
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={Boolean(busy)}>{takeoverWarning ? 'Tidak' : confirm?.readOnly ? 'Tutup' : 'Batal'}</AlertDialogCancel>
          {!confirm?.readOnly && <AlertDialogAction disabled={Boolean(busy) || (confirm?.reject ? !selectedCriteriaIds.length : !confirm?.approve && !selectedCriteriaIds.length)} onClick={event => { event.preventDefault(); if (!confirm) return; if (!confirm.reject && !confirm.approve && takeovers.length && !takeoverWarning) { setTakeoverWarning(true); return; } void action(confirm.id, confirm.name, confirm.reject ? 'reject' : confirm.approve ? 'approve' : 'complete'); }}>
            {takeoverWarning ? 'Ya' : confirm?.reject ? 'Kembalikan ke Proses' : confirm?.approve ? 'Ya, Konfirmasi' : 'Ya, Selesai'}
          </AlertDialogAction>}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </main>;
}