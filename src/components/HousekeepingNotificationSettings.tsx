import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { BellRing, Play, RotateCcw, Upload, Volume2 } from 'lucide-react';
import { toast } from 'sonner';
import AnkaLoadingIcon from '@/components/AnkaLoadingIcon';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { housekeepingSoundPreferencesKey, useHousekeepingSoundPreferences } from '@/hooks/useHousekeepingSoundPreferences';
import { supabase } from '@/integrations/supabase/client';
import { playHousekeepingSound } from '@/lib/housekeepingSoundPlayer';
import {
  DEFAULT_HOUSEKEEPING_SOUND_NAMES,
  DEFAULT_HOUSEKEEPING_SOUND_PREFERENCES,
  notificationSoundExtension,
  validateNotificationSound,
  type HousekeepingSoundKind,
  type HousekeepingSoundPreferences,
} from '@/utils/housekeepingNotifications';

const kindDetails = {
  dirty: {
    title: 'Kamar Kotor',
    description: 'Berbunyi saat ada kamar yang baru ditandai kotor.',
    enabled: 'dirty_room_sound_enabled',
    path: 'dirty_room_sound_path',
    name: 'dirty_room_sound_name',
  },
  confirmation: {
    title: 'Konfirmasi Kamar Kotor',
    description: 'Berbunyi saat petugas mengajukan pembersihan untuk dikonfirmasi.',
    enabled: 'cleaning_confirmation_sound_enabled',
    path: 'cleaning_confirmation_sound_path',
    name: 'cleaning_confirmation_sound_name',
  },
} as const;

type Props = { userId: string; open: boolean; onOpenChange: (open: boolean) => void };

export default function HousekeepingNotificationSettings({ userId, open, onOpenChange }: Props) {
  const queryClient = useQueryClient();
  const { data: saved = DEFAULT_HOUSEKEEPING_SOUND_PREFERENCES, isPending, isError, refetch } = useHousekeepingSoundPreferences(userId);
  const [draft, setDraft] = useState<HousekeepingSoundPreferences>(saved);
  const [files, setFiles] = useState<Partial<Record<HousekeepingSoundKind, File>>>({});
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState<HousekeepingSoundKind | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft(saved);
    setFiles({});
  }, [open, saved]);

  const updateKind = (kind: HousekeepingSoundKind, values: Partial<HousekeepingSoundPreferences>) => {
    setDraft(previous => ({ ...previous, ...values }));
  };

  const chooseFile = (kind: HousekeepingSoundKind, file: File | undefined) => {
    if (!file) return;
    const validationError = validateNotificationSound(file);
    if (validationError) {
      toast.error(validationError);
      return;
    }
    setFiles(previous => ({ ...previous, [kind]: file }));
  };

  const preview = async (kind: HousekeepingSoundKind) => {
    if (previewing) return;
    setPreviewing(kind);
    try {
      await playHousekeepingSound(kind, draft, files[kind]);
    } catch (error) {
      console.error('Notification sound preview failed', error);
      toast.error('Suara belum dapat diputar. Periksa file audio dan izinkan pemutaran suara di browser.');
    } finally {
      setPreviewing(null);
    }
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    const uploadedPaths: string[] = [];
    try {
      const next = { ...draft };
      for (const kind of ['dirty', 'confirmation'] as const) {
        const file = files[kind];
        if (!file) continue;
        const validationError = validateNotificationSound(file);
        if (validationError) throw new Error(validationError);
        const path = `${userId}/${kind}-${crypto.randomUUID()}.${notificationSoundExtension(file.name)}`;
        const { error } = await supabase.storage.from('notification-sounds').upload(path, file, { contentType: file.type || undefined });
        if (error) throw error;
        uploadedPaths.push(path);
        if (kind === 'dirty') {
          next.dirty_room_sound_path = path;
          next.dirty_room_sound_name = file.name;
        } else {
          next.cleaning_confirmation_sound_path = path;
          next.cleaning_confirmation_sound_name = file.name;
        }
      }

      const { error } = await supabase.from('notification_preferences').upsert({ user_id: userId, ...next }, { onConflict: 'user_id' });
      if (error) throw error;

      const replacedPaths = (['dirty', 'confirmation'] as const).flatMap(kind => {
        const field = kindDetails[kind].path;
        const previousPath = saved[field];
        return previousPath && previousPath !== next[field] ? [previousPath] : [];
      });
      if (replacedPaths.length) {
        const { error } = await supabase.storage.from('notification-sounds').remove(replacedPaths);
        if (error) console.error('Old notification sounds could not be removed', error);
      }

      queryClient.setQueryData(housekeepingSoundPreferencesKey(userId), next);
      setDraft(next);
      setFiles({});
      toast.success('Pengaturan suara notifikasi berhasil disimpan');
      onOpenChange(false);
    } catch (error) {
      console.error('Notification sound preferences could not be saved', error);
      if (uploadedPaths.length) await supabase.storage.from('notification-sounds').remove(uploadedPaths);
      const validationMessage = error instanceof Error && ['Ukuran', 'Format', 'File'].some(prefix => error.message.startsWith(prefix)) ? error.message : null;
      const message = validationMessage ?? 'Pengaturan suara belum berhasil disimpan. Periksa koneksi internet dan coba lagi.';
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={next => { if (!saving) onOpenChange(next); }}>
      <DialogContent className="max-w-xl p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><BellRing className="h-5 w-5 text-primary" />Pengaturan Notifikasi</DialogTitle>
          <DialogDescription>Atur suara kamar kotor dan pengajuan konfirmasi pembersihan.</DialogDescription>
        </DialogHeader>
        {isPending ? (
          <div className="flex min-h-48 items-center justify-center"><AnkaLoadingIcon className="h-7 w-7 text-primary" aria-label="Memuat pengaturan notifikasi" /></div>
        ) : isError ? (
          <div className="py-10 text-center space-y-3"><p className="text-sm">Pengaturan suara belum bisa dimuat.</p><Button variant="outline" onClick={() => void refetch()}>Coba Lagi</Button></div>
        ) : (
          <div className="space-y-4">
            {(['dirty', 'confirmation'] as const).map(kind => {
              const details = kindDetails[kind];
              const enabled = draft[details.enabled];
              const customName = files[kind]?.name ?? draft[details.name];
              const hasCustom = Boolean(files[kind] || draft[details.path]);
              return (
                <section key={kind} className="rounded-lg border border-border bg-card p-4 space-y-4" aria-label={`Notifikasi ${details.title}`}>
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <Label htmlFor={`${kind}-sound-enabled`} className="text-base font-semibold">{details.title}</Label>
                      <p className="text-xs sm:text-sm text-muted-foreground mt-1">{details.description}</p>
                    </div>
                    <Switch id={`${kind}-sound-enabled`} checked={enabled} disabled={saving} onCheckedChange={checked => updateKind(kind, { [details.enabled]: checked })} aria-label={`Aktifkan suara ${details.title}`} />
                  </div>
                  <div className="rounded-md bg-muted/60 px-3 py-2 flex items-center gap-2 min-w-0">
                    <Volume2 className="h-4 w-4 text-muted-foreground shrink-0" />
                    <p className="text-xs sm:text-sm truncate" title={customName ?? DEFAULT_HOUSEKEEPING_SOUND_NAMES[kind]}>{customName ?? DEFAULT_HOUSEKEEPING_SOUND_NAMES[kind]}</p>
                  </div>
                  <input
                    id={`${kind}-sound-file`}
                    className="hidden"
                    type="file"
                    accept=".mp3,.wav,.ogg,.m4a,.aac,audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/aac"
                    disabled={saving}
                    onChange={event => { chooseFile(kind, event.target.files?.[0]); event.target.value = ''; }}
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" asChild disabled={saving}>
                      <label htmlFor={`${kind}-sound-file`} className="cursor-pointer"><Upload className="h-4 w-4 mr-2" />Unggah Audio</label>
                    </Button>
                    <Button type="button" variant="secondary" size="sm" disabled={saving || Boolean(previewing)} onClick={() => void preview(kind)}>
                      {previewing === kind ? <AnkaLoadingIcon className="h-4 w-4 mr-2" /> : <Play className="h-4 w-4 mr-2" />}Coba Suara
                    </Button>
                    {hasCustom && <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => {
                      setFiles(previous => { const next = { ...previous }; delete next[kind]; return next; });
                      updateKind(kind, { [details.path]: null, [details.name]: null });
                    }}><RotateCcw className="h-4 w-4 mr-2" />Gunakan Bawaan</Button>}
                  </div>
                </section>
              );
            })}
            <p className="text-xs text-muted-foreground">MP3, WAV, OGG, M4A, atau AAC · maksimal 5 MB. Audio hanya dapat diakses oleh akun Anda.</p>
          </div>
        )}
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button type="button" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>Batal</Button>
          <Button type="button" disabled={saving || isPending || isError} onClick={() => void save()}>
            {saving && <AnkaLoadingIcon className="h-4 w-4 mr-2" />}Simpan Preferensi
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
