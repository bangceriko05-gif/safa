import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Award, Search, UserRound, Users } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useStore } from '@/contexts/StoreContext';
import Housekeeping from '@/pages/Housekeeping';
import CleaningPointSettings from '@/components/CleaningPointSettings';
import { userProfileRoleLabel, type ViewedUserProfile } from '@/utils/userProfileAccess';

export default function UserProfiles() {
  const { currentStore } = useStore();
  const [activeTab, setActiveTab] = useState<'users' | 'points'>('users');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<ViewedUserProfile | null>(null);
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['outlet-user-profiles', currentStore?.id],
    enabled: Boolean(currentStore),
    queryFn: async () => {
      if (!currentStore) return [];
      const result = await supabase.rpc('get_outlet_user_profiles', { p_store_id: currentStore.id });
      if (result.error) throw result.error;
      return (result.data ?? []).map(row => ({ id: row.id, name: row.name, email: row.email, roleLabel: userProfileRoleLabel(row.role_labels) }));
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
          <div className="min-w-0 flex-1"><div className="flex flex-wrap gap-x-3 gap-y-1 items-center"><h3 className="font-semibold break-words">{row.name || row.email}</h3><span className="text-xs font-medium text-primary">Role: {row.roleLabel}</span></div><p className="text-sm text-muted-foreground break-all">{row.email}</p></div>
          <Button variant="outline" size="icon" className="h-11 w-11 shrink-0" aria-label={`Lihat profil ${row.name || row.email}`} title="Lihat profil" onClick={() => setSelected(row)}><ArrowRight className="h-4 w-4" /></Button>
        </article>)}</div>
      </TabsContent>
      <TabsContent value="points" className="mt-0">
        <CleaningPointSettings />
      </TabsContent>
    </Tabs>
  </section>;
}