import { useEffect, useState } from 'react';
import { Bell, BellOff, Download, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import AnkaLoadingIcon from '@/components/AnkaLoadingIcon';
import {
  attachAnkaCareManifest, canPromptInstall, disablePush, enablePush, getPushState, isInstalledApp, isIosDevice,
  onInstallAvailabilityChange, promptInstall, sendTestPush, type PushState,
} from '@/lib/pushNotifications';

const STATE_TEXT: Record<PushState, string> = {
  on: 'Notifikasi aktif di perangkat ini. Kamar kotor dan permintaan konfirmasi akan muncul walau aplikasi ditutup.',
  off: 'Aktifkan notifikasi agar kamar kotor langsung muncul walau aplikasi ditutup.',
  blocked: 'Notifikasi diblokir di perangkat ini. Izinkan notifikasi untuk situs ini di pengaturan browser, lalu coba lagi.',
  'needs-install': 'Di iPhone, pasang Anka Care ke Layar Utama dulu, lalu buka dari ikonnya untuk mengaktifkan notifikasi.',
  unsupported: 'Browser ini belum mendukung notifikasi. Gunakan Chrome di Android atau Safari di iPhone (iOS 16.4 ke atas).',
};

export function AnkaCareCard() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [installable, setInstallable] = useState(canPromptInstall());
  const [showGuide, setShowGuide] = useState(false);
  const installed = isInstalledApp();

  useEffect(() => {
    const detach = attachAnkaCareManifest();
    const stop = onInstallAvailabilityChange(() => setInstallable(canPromptInstall()));
    void getPushState().then(setState).catch(() => setState('unsupported'));
    return () => { detach(); stop(); };
  }, []);

  const run = async (work: () => Promise<void>, failure: string) => {
    if (busy) return;
    setBusy(true);
    try { await work(); } catch (error) { console.error('Anka Care action failed', error); toast.error(failure); } finally { setBusy(false); }
  };
  const install = () => run(async () => {
    const outcome = await promptInstall();
    if (outcome === 'unavailable') setShowGuide(true);
    if (outcome === 'accepted') toast.success('Anka Care sedang dipasang');
  }, 'Belum berhasil memasang aplikasi. Coba lagi.');
  const activate = () => run(async () => {
    const next = await enablePush();
    setState(next);
    if (next === 'on') { toast.success('Notifikasi Anka Care aktif'); await sendTestPush().catch(() => undefined); }
    else if (next === 'blocked') toast.error('Notifikasi diblokir. Izinkan di pengaturan browser.');
  }, 'Notifikasi belum berhasil diaktifkan. Periksa koneksi internet dan coba lagi.');
  const deactivate = () => run(async () => { await disablePush(); setState(await getPushState()); toast.success('Notifikasi dimatikan di perangkat ini'); }, 'Notifikasi belum berhasil dimatikan. Coba lagi.');
  const test = () => run(async () => { await sendTestPush(); toast.success('Notifikasi percobaan dikirim'); }, 'Notifikasi percobaan belum terkirim. Coba lagi.');

  return <section aria-label="Anka Care" className="rounded-xl border bg-card p-4 space-y-3">
    <div className="flex items-start gap-3">
      <img src="/anka-care-192.png" alt="" className="h-11 w-11 rounded-xl border shrink-0" />
      <div className="min-w-0">
        <p className="font-semibold">Anka Care</p>
        <p className="text-sm text-muted-foreground" role="status">{state ? STATE_TEXT[state] : 'Memeriksa notifikasi...'}</p>
      </div>
    </div>
    <div className="flex flex-wrap gap-2">
      {!installed && <Button variant="outline" className="h-11" onClick={() => void install()} disabled={busy}>
        <Download className="h-4 w-4 mr-2" />Pasang Anka Care
      </Button>}
      {(state === 'off' || state === 'blocked') && <Button className="h-11" onClick={() => void activate()} disabled={busy}>
        {busy ? <AnkaLoadingIcon className="h-4 w-4 mr-2" /> : <Bell className="h-4 w-4 mr-2" />}Aktifkan Notifikasi
      </Button>}
      {state === 'on' && <>
        <Button variant="outline" className="h-11" onClick={() => void test()} disabled={busy}><Bell className="h-4 w-4 mr-2" />Coba Notifikasi</Button>
        <Button variant="ghost" className="h-11" onClick={() => void deactivate()} disabled={busy}><BellOff className="h-4 w-4 mr-2" />Matikan</Button>
      </>}
    </div>
    {showGuide && !installed && <div className="rounded-lg bg-muted p-3 text-sm space-y-1" role="note">
      <p className="font-medium flex items-center gap-2"><Smartphone className="h-4 w-4" />Cara memasang</p>
      {isIosDevice()
        ? <p>Buka halaman ini di Safari, ketuk tombol Bagikan, lalu pilih "Tambah ke Layar Utama".</p>
        : <p>Buka menu browser (titik tiga di kanan atas), lalu pilih "Instal aplikasi" atau "Tambahkan ke layar utama".</p>}
    </div>}
  </section>;
}
