import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Award, Search, Trash2, UserRound, Users } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useStore } from '@/contexts/StoreContext';
import Housekeeping from '@/pages/Housekeeping';
import CleaningPointSettings from '@/components/CleaningPointSettings';
import { userProfileRoleLabel, type ViewedUserProfile } from '@/utils/userProfileAccess';
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import AnkaLoadingIcon from '@/components/AnkaLoadingIcon';
import { toast } from 'sonner';
import { functionErrorMessage } from '@/utils/userFacingError';
import { canPermanentlyDeleteUser } from '../../supabase/functions/_shared/userDeletionPolicy';

export default function UserProfiles() {
  const { currentStore } = useStore();
  const [activeTab, setActiveTab] = useState<'users' | 'points'>('users');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<ViewedUserProfile | null>(null);
  const [deleting, setDeleting] = useState<ViewedUserProfile | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const queryClient = useQueryClient();
  const { data: identity } = useQuery({
    queryKey: ['profile-deletion-identity', currentStore?.id],
    queryFn: async () => {
      const session = await supabase.auth.getUser();
      if (session.error || !session.data.user) return null;
      const id = session.data.user.id;
      const [roles, superAdmin] = await Promise.all([
        supabase.from('user_roles').select('role').eq('user_id', id),
        supabase.rpc('is_super_admin', { _user_id: id }),
      ]);
      if (roles.error || superAdmin.error) return null;
      return { id, roles: (roles.data ?? []).map(row => row.role), isSuperAdmin: superAdmin.data === true };
    },
  });
  const deleteUser = async () => {
    if (!deleting || isDeleting || confirmation !== deleting.email) return;
    setIsDeleting(true);
    try {
      const { data: result, error } = await supabase.functions.invoke('manage-users', {
        body: { action: 'delete', userId: deleting.id, storeId: currentStore?.id },
      });
      if (error || result?.error || result?.success !== true) {
        throw new Error(await functionErrorMessage(error, result, 'Pengguna belum berhasil dihapus. Silakan coba lagi.'));
      }
      setDeleting(null);
      setConfirmation('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['outlet-user-profiles'] }),
        queryClient.invalidateQueries({ queryKey: ['cleaning-profile-history'] }),
      ]);
      toast.success('Akun dan profil pengguna berhasil dihapus permanen.');
    } catch (error) {
      toast.error(await functionErrorMessage(error, undefined, 'Pengguna belum berhasil dihapus. Silakan coba lagi.'));
    } finally { setIsDeleting(false); }
  };
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['outlet-user-profiles', currentStore?.id],
    enabled: Boolean(currentStore),
    queryFn: async () => {
      if (!currentStore) return [];
      const result = await supabase.rpc('get_outlet_user_profiles', { p_store_id: currentStore.id });
      if (result.error) throw result.error;
      return (result.data ?? []).map(row => ({ id: row.id, name: row.name, email: row.email, roles: row.role_labels, roleLabel: userProfileRoleLabel(row.role_labels) }));
    },
  });
  if (selected) return <Housekeeping viewedProfile={selected} onBack={() => setSelected(null)} />;
  const visible = (data ?? []).filter(row => `${row.name} ${row.email} ${row.roleLabel}`.toLowerCase().includes(search.toLowerCase()));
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
        <div className="divide-y divide-border">{visible.map(row => <article key={row.id} className="flex items-center gap-3 py-4">
          <UserRound className="h-6 w-6 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1"><div className="flex flex-wrap gap-x-3 gap-y-1 items-center"><h3 className="min-w-0 max-w-full font-semibold break-all">{row.name || row.email}</h3><span className="text-xs font-medium text-primary">Role: {row.roleLabel}</span></div><p className="text-sm text-muted-foreground break-all">{row.email}</p></div>
          <Button variant="outline" size="icon" className="h-11 w-11 shrink-0" aria-label={`Lihat profil ${row.name || row.email}`} title="Lihat profil" onClick={() => setSelected(row)}><ArrowRight className="h-4 w-4" /></Button>
          {identity && currentStore && canPermanentlyDeleteUser({ actorId: identity.id, targetId: row.id, actorRoles: identity.roles, targetRoles: row.roles, isSuperAdmin: identity.isSuperAdmin, targetIsSuperAdmin: row.roles.includes('super_admin'), actorStoreIds: [currentStore.id], targetStoreIds: [currentStore.id] }) && <Button variant="outline" size="icon" className="h-11 w-11 shrink-0 text-destructive" aria-label={`Hapus pengguna ${row.name || row.email}`} title="Hapus pengguna permanen" onClick={() => { setDeleting(row); setConfirmation(''); }}><Trash2 className="h-4 w-4" /></Button>}
        </article>)}</div>
      </TabsContent>
      <TabsContent value="points" className="mt-0">
        <CleaningPointSettings />
      </TabsContent>
    </Tabs>
    <AlertDialog open={Boolean(deleting)} onOpenChange={open => { if (!open && !isDeleting) { setDeleting(null); setConfirmation(''); } }}>
      <AlertDialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>Hapus pengguna permanen?</AlertDialogTitle>
          <AlertDialogDescription className="break-words">Akun login, profil, dan akses semua outlet milik {deleting?.name || deleting?.email} akan dihapus permanen. Pengguna tidak dapat login lagi. Riwayat transaksi outlet tetap tersimpan. Tindakan ini tidak dapat dibatalkan.</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-2"><label htmlFor="confirm-user-email" className="text-sm break-all">Ketik email {deleting?.email} untuk konfirmasi</label><Input id="confirm-user-email" autoComplete="off" value={confirmation} onChange={event => setConfirmation(event.target.value)} disabled={isDeleting} /></div>
        <AlertDialogFooter>
          <Button variant="outline" disabled={isDeleting} onClick={() => { setDeleting(null); setConfirmation(''); }}>Batal</Button>
          <Button variant="destructive" disabled={isDeleting || !deleting || confirmation !== deleting.email} onClick={() => void deleteUser()}>{isDeleting && <AnkaLoadingIcon className="mr-2 h-4 w-8" />}Hapus Permanen</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>;
}