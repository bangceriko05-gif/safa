import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Award, Search, Trash2, UserRound, Users } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { useStore } from '@/contexts/StoreContext';
import Housekeeping from '@/pages/Housekeeping';
import CleaningPointSettings from '@/components/CleaningPointSettings';
import { userProfileRoleLabel, type ViewedUserProfile } from '@/utils/userProfileAccess';
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import AnkaLoadingIcon from '@/components/AnkaLoadingIcon';
import { toast } from 'sonner';
import { functionErrorMessage } from '@/utils/userFacingError';
import { canDeleteUserFromOutlet, canPermanentlyDeleteUser, type UserDeletionPolicyInput, type UserDeletionScope } from '../../supabase/functions/_shared/userDeletionPolicy';

type ProfileRow = ViewedUserProfile & { roles: string[]; storeIds: string[] };

export default function UserProfiles() {
  const { currentStore } = useStore();
  const [activeTab, setActiveTab] = useState<'users' | 'points'>('users');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<ViewedUserProfile | null>(null);
  const [deleting, setDeleting] = useState<ProfileRow | null>(null);
  const [deletionScope, setDeletionScope] = useState<UserDeletionScope | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const queryClient = useQueryClient();
  const { data: identity } = useQuery({
    queryKey: ['profile-deletion-identity', currentStore?.id],
    queryFn: async () => {
      const session = await supabase.auth.getUser();
      if (session.error || !session.data.user) return null;
      const id = session.data.user.id;
      const [roles, superAdmin, stores] = await Promise.all([
        supabase.from('user_roles').select('role').eq('user_id', id),
        supabase.rpc('is_super_admin', { _user_id: id }),
        supabase.from('user_store_access').select('store_id').eq('user_id', id),
      ]);
      if (roles.error || superAdmin.error || stores.error) return null;
      return {
        id,
        roles: (roles.data ?? []).map(row => row.role),
        storeIds: (stores.data ?? []).map(row => row.store_id),
        isSuperAdmin: superAdmin.data === true,
      };
    },
  });

  const policyInput = (row: ProfileRow): UserDeletionPolicyInput | null => identity ? ({
    actorId: identity.id,
    targetId: row.id,
    actorRoles: identity.roles,
    targetRoles: row.roles,
    isSuperAdmin: identity.isSuperAdmin,
    targetIsSuperAdmin: row.roles.includes('super_admin'),
    actorStoreIds: identity.storeIds,
    targetStoreIds: row.storeIds,
  }) : null;

  const deleteUser = async () => {
    if (!deleting || !currentStore || isDeleting || confirmation !== deleting.email) return;
    const scope: UserDeletionScope | null = deleting.storeIds.length > 1 ? deletionScope : 'all';
    if (!scope) return;
    setIsDeleting(true);
    try {
      const { data: result, error } = await supabase.functions.invoke('manage-users', {
        body: {
          action: 'delete',
          userId: deleting.id,
          storeId: scope === 'outlet' ? currentStore.id : undefined,
          scope,
        },
      });
      if (error || result?.error || result?.success !== true) {
        throw new Error(await functionErrorMessage(error, result, 'Pengguna belum berhasil dihapus. Silakan coba lagi.'));
      }
      const outletName = currentStore.name;
      setDeleting(null);
      setDeletionScope(null);
      setConfirmation('');
      toast.success(scope === 'outlet'
        ? `Akses ${outletName} berhasil dihapus. Akun dan akses outlet lain tetap aktif.`
        : 'Akun dan profil pengguna berhasil dihapus permanen.');
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ['outlet-user-profiles'] }),
        queryClient.invalidateQueries({ queryKey: ['cleaning-profile-history'] }),
      ]);
    } catch (error) {
      toast.error(await functionErrorMessage(error, undefined, 'Pengguna belum berhasil dihapus. Silakan coba lagi.'));
    } finally {
      setIsDeleting(false);
    }
  };

  const { data, isPending, isError, refetch } = useQuery<ProfileRow[]>({
    queryKey: ['outlet-user-profiles', currentStore?.id],
    enabled: Boolean(currentStore),
    queryFn: async () => {
      if (!currentStore) return [];
      const result = await supabase.rpc('get_outlet_user_profiles', { p_store_id: currentStore.id });
      if (result.error) throw result.error;
      const profiles = (result.data ?? []).map(row => ({
        id: row.id,
        name: row.name,
        email: row.email,
        roles: row.role_labels,
        roleLabel: userProfileRoleLabel(row.role_labels),
      }));
      if (!profiles.length) return [];
      const access = await supabase.from('user_store_access')
        .select('user_id, store_id')
        .in('user_id', profiles.map(row => row.id));
      if (access.error) throw access.error;
      return profiles.map(row => ({
        ...row,
        storeIds: (access.data ?? []).filter(accessRow => accessRow.user_id === row.id).map(accessRow => accessRow.store_id),
      }));
    },
  });

  if (selected) return <Housekeeping viewedProfile={selected} onBack={() => setSelected(null)} />;
  const visible = (data ?? []).filter(row => `${row.name} ${row.email} ${row.roleLabel}`.toLowerCase().includes(search.toLowerCase()));
  const deletingPolicy = deleting ? policyInput(deleting) : null;
  const canDeleteAll = deletingPolicy ? canPermanentlyDeleteUser(deletingPolicy) : false;
  const canDeleteCurrent = deletingPolicy && currentStore
    ? canDeleteUserFromOutlet({ ...deletingPolicy, storeId: currentStore.id })
    : false;
  const hasMultipleOutlets = (deleting?.storeIds.length ?? 0) > 1;

  return <section className="space-y-5">
    <h2 className="text-2xl font-bold">Profil Pengguna</h2>
    <Tabs value={activeTab} onValueChange={value => setActiveTab(value as 'users' | 'points')} className="space-y-5">
      <TabsList className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex">
        <TabsTrigger value="users" className="gap-2"><Users className="h-4 w-4" />Daftar Pengguna</TabsTrigger>
        <TabsTrigger value="points" className="gap-2"><Award className="h-4 w-4" />Pengaturan Point</TabsTrigger>
      </TabsList>
      <TabsContent value="users" className="space-y-5 mt-0">
        <div className="relative max-w-lg"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input className="pl-9" aria-label="Cari profil pengguna" placeholder="Cari nama, email, atau role" value={search} onChange={event => setSearch(event.target.value)} /></div>
        {isPending && <p className="text-muted-foreground">Memuat profil pengguna...</p>}
        {isError && <div className="space-y-3"><p>Profil pengguna belum dapat dimuat. Periksa koneksi dan akses outlet Anda.</p><Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button></div>}
        {!isPending && !isError && !visible.length && <p className="text-muted-foreground">{search ? 'Profil pengguna tidak ditemukan.' : 'Belum ada pengguna pada outlet ini.'}</p>}
        <div className="divide-y divide-border">{visible.map(row => {
          const policy = policyInput(row);
          const canDelete = policy && (canPermanentlyDeleteUser(policy) || (currentStore && canDeleteUserFromOutlet({ ...policy, storeId: currentStore.id })));
          return <article key={row.id} className="flex items-center gap-3 py-4">
            <UserRound className="h-6 w-6 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1"><div className="flex flex-wrap gap-x-3 gap-y-1 items-center"><h3 className="min-w-0 max-w-full font-semibold break-all">{row.name || row.email}</h3><span className="text-xs font-medium text-primary">Role: {row.roleLabel}</span></div><p className="text-sm text-muted-foreground break-all">{row.email}</p></div>
            <Button variant="outline" size="icon" className="h-11 w-11 shrink-0" aria-label={`Lihat profil ${row.name || row.email}`} title="Lihat profil" onClick={() => setSelected(row)}><ArrowRight className="h-4 w-4" /></Button>
            {canDelete && <Button variant="outline" size="icon" className="h-11 w-11 shrink-0 text-destructive" aria-label={`Hapus pengguna ${row.name || row.email}`} title="Hapus pengguna" onClick={() => { setDeleting(row); setDeletionScope(row.storeIds.length > 1 ? null : 'all'); setConfirmation(''); }}><Trash2 className="h-4 w-4" /></Button>}
          </article>;
        })}</div>
      </TabsContent>
      <TabsContent value="points" className="mt-0">
        <CleaningPointSettings />
      </TabsContent>
    </Tabs>
    <AlertDialog open={Boolean(deleting)} onOpenChange={open => { if (!open && !isDeleting) { setDeleting(null); setDeletionScope(null); setConfirmation(''); } }}>
      <AlertDialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>{hasMultipleOutlets ? 'Pilih cakupan penghapusan' : 'Hapus pengguna permanen?'}</AlertDialogTitle>
          <AlertDialogDescription className="break-words">
            {hasMultipleOutlets
              ? `${deleting?.name || deleting?.email} memiliki akses ke ${deleting?.storeIds.length} outlet. Pilih cakupan sebelum melanjutkan.`
              : `Akun login, profil, dan akses outlet milik ${deleting?.name || deleting?.email} akan dihapus permanen. Riwayat transaksi outlet tetap tersimpan.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {hasMultipleOutlets && <RadioGroup value={deletionScope ?? ''} onValueChange={value => setDeletionScope(value as UserDeletionScope)} className="gap-3">
          <Label className="flex items-start gap-3 rounded-md border p-3 font-normal">
            <RadioGroupItem value="outlet" id="profile-delete-outlet" disabled={isDeleting || !canDeleteCurrent} className="mt-1" />
            <span><span className="font-medium">Hanya outlet {currentStore?.name}</span><span className="mt-1 block text-sm text-muted-foreground">Akun tetap aktif dan akses outlet lain tidak berubah.</span></span>
          </Label>
          <Label className="flex items-start gap-3 rounded-md border p-3 font-normal">
            <RadioGroupItem value="all" id="profile-delete-all" disabled={isDeleting || !canDeleteAll} className="mt-1" />
            <span><span className="font-medium">Hapus untuk semua outlet</span><span className="mt-1 block text-sm text-muted-foreground">Akun login dan profil dihapus permanen; riwayat transaksi tetap tersimpan.</span></span>
          </Label>
        </RadioGroup>}
        <div className="space-y-2"><label htmlFor="confirm-user-email" className="text-sm break-all">Ketik email {deleting?.email} untuk konfirmasi</label><Input id="confirm-user-email" autoComplete="off" value={confirmation} onChange={event => setConfirmation(event.target.value)} disabled={isDeleting} /></div>
        <AlertDialogFooter>
          <Button variant="outline" disabled={isDeleting} onClick={() => { setDeleting(null); setDeletionScope(null); setConfirmation(''); }}>Batal</Button>
          <Button variant="destructive" disabled={isDeleting || !deleting || confirmation !== deleting.email || (hasMultipleOutlets && !deletionScope)} onClick={() => void deleteUser()}>{isDeleting && <AnkaLoadingIcon className="mr-2 h-4 w-8" />}{deletionScope === 'outlet' ? 'Hapus Akses Outlet' : 'Hapus Permanen'}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>;
}
