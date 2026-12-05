import AnkaLoadingIcon from "@/components/AnkaLoadingIcon";
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useStore } from '@/contexts/StoreContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { toast } from 'sonner';
import { logActivity } from '@/utils/activityLogger';
import { userFacingError } from '@/utils/userFacingError';
import {
  formatCleaningPoints,
  formatPointInputValue,
  sumCleaningPoints,
  validateCleaningCriterionInput,
  type CleaningPointCriterion,
} from '@/utils/cleaningPoints';

export default function CleaningPointSettings() {
  const { currentStore } = useStore();
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<CleaningPointCriterion | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [pointsInput, setPointsInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CleaningPointCriterion | null>(null);
  const [deleting, setDeleting] = useState(false);

  const queryKey = ['cleaning-point-criteria', currentStore?.id];

  const { data: criteria = [], isPending, isError, refetch } = useQuery({
    queryKey,
    enabled: Boolean(currentStore?.id),
    queryFn: async (): Promise<CleaningPointCriterion[]> => {
      if (!currentStore?.id) return [];
      const { data, error } = await supabase
        .from('cleaning_point_criteria')
        .select('id,store_id,name,points,sort_order')
        .eq('store_id', currentStore.id)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true });
      if (error) throw error;
      return (data ?? []).map(row => ({
        id: row.id,
        store_id: row.store_id,
        name: row.name,
        points: Number(row.points),
        sort_order: row.sort_order,
      }));
    },
  });

  const totalPoints = sumCleaningPoints(criteria);

  const openCreate = () => {
    setEditing(null);
    setNameInput('');
    setPointsInput('');
    setFormError(null);
    setDialogOpen(true);
  };

  const openEdit = (criterion: CleaningPointCriterion) => {
    setEditing(criterion);
    setNameInput(criterion.name);
    setPointsInput(formatPointInputValue(criterion.points));
    setFormError(null);
    setDialogOpen(true);
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!currentStore?.id || saving) return;
    const validated = validateCleaningCriterionInput(nameInput, pointsInput);
    if ('error' in validated) {
      setFormError(validated.error);
      return;
    }
    setFormError(null);
    setSaving(true);
    try {
      if (editing) {
        const { error } = await supabase
          .from('cleaning_point_criteria')
          .update({ name: validated.name, points: validated.points })
          .eq('id', editing.id)
          .eq('store_id', currentStore.id);
        if (error) throw error;
        void logActivity({
          actionType: 'updated',
          entityType: 'CleaningPointCriterion',
          entityId: editing.id,
          storeId: currentStore.id,
          description: `Mengubah kriteria point "${validated.name}" menjadi ${formatCleaningPoints(validated.points)} poin`,
        });
        toast.success('Kriteria point berhasil diperbarui');
      } else {
        const { data: userResult } = await supabase.auth.getUser();
        const nextOrder = criteria.length ? Math.max(...criteria.map(item => item.sort_order)) + 1 : 0;
        const { data: inserted, error } = await supabase
          .from('cleaning_point_criteria')
          .insert({
            store_id: currentStore.id,
            name: validated.name,
            points: validated.points,
            sort_order: nextOrder,
            created_by: userResult.user?.id ?? null,
          })
          .select('id')
          .single();
        if (error) throw error;
        void logActivity({
          actionType: 'created',
          entityType: 'CleaningPointCriterion',
          entityId: inserted.id,
          storeId: currentStore.id,
          description: `Menambahkan kriteria point "${validated.name}" (${formatCleaningPoints(validated.points)} poin)`,
        });
        toast.success('Kriteria point berhasil ditambahkan');
      }
      await queryClient.invalidateQueries({ queryKey });
      setDialogOpen(false);
    } catch (error) {
      console.error('Failed to save cleaning point criterion', error);
      toast.error(userFacingError(error, 'Kriteria point belum dapat disimpan. Silakan coba lagi.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!currentStore?.id || !deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const { error } = await supabase
        .from('cleaning_point_criteria')
        .delete()
        .eq('id', deleteTarget.id)
        .eq('store_id', currentStore.id);
      if (error) throw error;
      void logActivity({
        actionType: 'deleted',
        entityType: 'CleaningPointCriterion',
        entityId: deleteTarget.id,
        storeId: currentStore.id,
        description: `Menghapus kriteria point "${deleteTarget.name}" (${formatCleaningPoints(deleteTarget.points)} poin)`,
      });
      await queryClient.invalidateQueries({ queryKey });
      toast.success(`Kriteria "${deleteTarget.name}" berhasil dihapus`);
      setDeleteTarget(null);
    } catch (error) {
      console.error('Failed to delete cleaning point criterion', error);
      toast.error(userFacingError(error, 'Kriteria point belum dapat dihapus. Silakan coba lagi.'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section aria-label="Pengaturan Point" className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">Total nilai point per kamar ({criteria.length} kriteria)</p>
          <p className="text-2xl font-bold tabular-nums">{formatCleaningPoints(totalPoints)} Poin</p>
        </div>
        <Button onClick={openCreate} className="w-full sm:w-auto h-11">
          <Plus className="h-4 w-4 mr-2" />
          Tambah Kriteria
        </Button>
      </div>

      {isPending && <p className="text-muted-foreground">Memuat pengaturan point...</p>}
      {isError && (
        <div className="space-y-3">
          <p>Pengaturan point belum dapat dimuat. Periksa koneksi dan akses outlet Anda.</p>
          <Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>
        </div>
      )}
      {!isPending && !isError && criteria.length === 0 && (
        <div className="rounded-xl border border-dashed border-border bg-card/50 p-8 text-center space-y-2">
          <p className="font-semibold">Belum ada kriteria point pembersihan</p>
          <p className="text-sm text-muted-foreground">
            Tambahkan kriteria seperti Kamar Mandi (0,5), Room Utama (0,5), dan Tempat Tidur (0,5) agar petugas memperoleh nilai saat menyelesaikan kamar.
          </p>
        </div>
      )}
      {!isPending && !isError && criteria.length > 0 && (
        <div className="divide-y divide-border rounded-xl border border-border bg-card">
          {criteria.map(item => (
            <article key={item.id} className="flex items-center justify-between gap-3 p-4">
              <div className="min-w-0 flex-1">
                <h3 className="font-semibold break-words">{item.name}</h3>
                <p className="text-sm text-primary font-medium tabular-nums mt-0.5">
                  {formatCleaningPoints(item.points)} Poin
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button variant="outline" size="icon" className="h-10 w-10" aria-label={`Edit kriteria ${item.name}`} title="Edit kriteria" onClick={() => openEdit(item)}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button variant="outline" size="icon" className="h-10 w-10 text-destructive hover:text-destructive" aria-label={`Hapus kriteria ${item.name}`} title="Hapus kriteria" onClick={() => setDeleteTarget(item)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={open => { if (!saving) setDialogOpen(open); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit Kriteria Point' : 'Tambah Kriteria Point'}</DialogTitle>
            <DialogDescription>
              Masukkan nama kriteria pembersihan kamar dan nilai point yang diperoleh petugas.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="criterion-name">Nama Kriteria</Label>
              <Input
                id="criterion-name"
                placeholder="Contoh: Kamar Mandi"
                value={nameInput}
                maxLength={100}
                onChange={event => { setNameInput(event.target.value); setFormError(null); }}
                disabled={saving}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="criterion-points">Nilai Point</Label>
              <Input
                id="criterion-points"
                type="text"
                inputMode="decimal"
                placeholder="Contoh: 0,5"
                value={pointsInput}
                onChange={event => { setPointsInput(event.target.value); setFormError(null); }}
                disabled={saving}
              />
              <p className="text-xs text-muted-foreground">Gunakan angka bulat atau desimal (contoh: 0,5 atau 1).</p>
            </div>
            {formError && <p role="alert" className="text-sm text-destructive font-medium">{formError}</p>}
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>Batal</Button>
              <Button type="submit" disabled={saving}>
                {saving && <AnkaLoadingIcon className="h-4 w-4 mr-2" />}
                Simpan
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={open => { if (!open && !deleting) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus kriteria "{deleteTarget?.name}"?</AlertDialogTitle>
            <AlertDialogDescription>
              Kriteria ini tidak akan muncul pada pembersihan kamar berikutnya. Point dari riwayat pembersihan sebelumnya tetap tersimpan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Batal</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={event => { event.preventDefault(); void handleDelete(); }}
            >
              {deleting && <AnkaLoadingIcon className="h-4 w-4 mr-2" />}
              Hapus
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}