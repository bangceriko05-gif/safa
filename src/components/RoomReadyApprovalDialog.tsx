import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/PasswordInput';
import AnkaLoadingIcon from '@/components/AnkaLoadingIcon';
import { functionErrorMessage } from '@/utils/userFacingError';
import { changedCleanerAssignments, validateRoomReadyAssignments, validateRoomReadyConfirmation } from '@/utils/roomReadyApproval';
import CleaningCriteriaDetails from '@/components/CleaningCriteriaDetails';
import { formatCleaningPoints, sumCleaningPoints } from '@/utils/cleaningPoints';
import { toast } from 'sonner';

type Person = { id: string; name: string | null };
type Criterion = { id: string; name: string; points: number; cleaner_id?: string | undefined; cleaner_name?: string | undefined };
function PetugasTextInput({ people, value, name, disabled, onSelect }: { people: Person[]; value: string; name: string; disabled: boolean; onSelect: (id: string) => void }) {
  const [text, setText] = useState(value);
  const [open, setOpen] = useState(false);
  useEffect(() => { setText(value); }, [value]);
  const matches = people.filter(person => person.name?.toLocaleLowerCase('id').includes(text.trim().toLocaleLowerCase('id')));
  const select = (person: Person) => { setText(person.name || 'Pengguna'); setOpen(false); onSelect(person.id); };
  return <div className="relative w-full sm:w-52 shrink-0">
    <Input type="text" aria-label={`Ganti petugas ${name}`} autoComplete="off" placeholder="Cari nama petugas" value={text} disabled={disabled} onFocus={() => setOpen(true)} onChange={event => { setText(event.target.value); setOpen(true); }} onBlur={() => { setOpen(false); setText(value); }} onKeyDown={event => { if (event.key === 'Escape') { setOpen(false); setText(value); } if (event.key === 'Enter' && open) { event.preventDefault(); const person = matches.find(person => person.name?.toLocaleLowerCase('id') === text.trim().toLocaleLowerCase('id')); if (person) select(person); } }} />
    {open && <div className="absolute top-full left-0 right-0 z-50 mt-1 max-h-48 overflow-y-auto rounded-md border border-border bg-popover text-popover-foreground shadow-md" role="listbox" aria-label={`Saran petugas ${name}`}>
      {matches.map(person => <button key={person.id} type="button" role="option" aria-selected={person.name === value} className="block w-full text-left px-3 py-2 text-sm hover:bg-accent focus:bg-accent" onMouseDown={event => event.preventDefault()} onClick={() => select(person)}>{person.name || 'Pengguna'}</button>)}
      {!matches.length && <p className="px-3 py-2 text-sm text-muted-foreground">Pengguna tidak ditemukan.</p>}
    </div>}
  </div>;
}
export default function RoomReadyApprovalDialog({ room, date, onClose, onSaved }: { room: { roomId: string; roomName: string } | null; date: string; onClose: () => void; onSaved: () => void }) {
  const [people, setPeople] = useState<Person[]>([]);
  const [criteria, setCriteria] = useState<Criterion[]>([]);
  const [cleanerId, setCleanerId] = useState('');
  const [criterionCleaners, setCriterionCleaners] = useState<Record<string, string>>({});
  const [criteriaIds, setCriteriaIds] = useState<string[]>([]);
  const [reviewerEmail, setReviewerEmail] = useState('');
  const [password, setPassword] = useState('');
  const [canApprove, setCanApprove] = useState(false);
  const [pending, setPending] = useState(false);
  const [expectedUpdatedAt, setExpectedUpdatedAt] = useState('');
  const [revision, setRevision] = useState(0);
  const [remaining, setRemaining] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setCanApprove(false); setPending(false); setExpectedUpdatedAt(''); setRemaining([]); setCleanerId(''); setCriterionCleaners({}); setCriteriaIds([]); setPassword(''); setReviewerEmail(''); setPeople([]); setCriteria([]); setError('');
    if (!room) return;
    setLoading(true);
    void (async () => {
      try {
        const { data, error: failure } = await supabase.functions.invoke('approve-room-ready', { body: { action: 'options', roomId: room.roomId, date } });
        if (!active) return;
        if (failure || data?.error) { setError(await functionErrorMessage(failure, data, 'Pilihan petugas belum bisa dimuat. Tutup dan coba kembali.')); return; }
        setPeople(data.people); setCriteria(data.criteria); setReviewerEmail(data.reviewerEmail); setCanApprove(data.canApprove === true);
        if (data.pending) {
          setExpectedUpdatedAt(data.pending.updated_at); setPending(true); setCleanerId(data.pending.cleaning_submitted_by); setRemaining(data.pending.remaining ?? []);
          setCriteria(data.pending.cleaning_criteria); setCriterionCleaners(Object.fromEntries(data.pending.cleaning_criteria.map((item: Criterion) => [item.id, item.cleaner_id || data.pending.cleaning_submitted_by || '']))); setCriteriaIds(data.pending.cleaning_criteria.map((item: Criterion) => item.id));
        }
      } catch { if (active) setError('Pilihan petugas belum bisa dimuat. Periksa koneksi dan coba kembali.'); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [room?.roomId, date, revision]);
  const submit = async (action: 'submit' | 'approve') => {
    if (!room || saving) return;
    const parsed = pending ? validateRoomReadyConfirmation({ reviewerEmail, password }, canApprove) : validateRoomReadyAssignments({ assignments: criteriaIds.map(criterionId => ({ criterionId, cleanerId: criterionCleaners[criterionId] || '' })), reviewerEmail, password }, action, canApprove);
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? 'Lengkapi pilihan pembersihan.'); return; }
    setSaving(true); setError('');
    try {
      const { data, error: failure } = await supabase.functions.invoke('approve-room-ready', { body: { action: pending ? 'confirm' : action, roomId: room.roomId, date, ...parsed.data, ...(pending ? { assignments: criteria.map(item => ({ criterionId: item.id, cleanerId: criterionCleaners[item.id] || item.cleaner_id || cleanerId })), expectedUpdatedAt } : {}) } });
      if (failure || !data?.success) { setError(await functionErrorMessage(failure, data, 'Persetujuan belum berhasil. Periksa data dan coba kembali.')); return; }
      toast.success(action === 'submit' ? `Kamar ${room.roomName} dalam Proses · menunggu konfirmasi pemeriksa` : data.saved?.status === 'Kotor' ? `Kriteria kamar ${room.roomName} disetujui · masih ada kriteria yang perlu dibersihkan` : `Kamar ${room.roomName} sudah Ready · ${formatCleaningPoints(Number(data.points ?? 0))} poin untuk petugas`);
      setPassword(''); onSaved(); onClose(); window.dispatchEvent(new CustomEvent('booking-changed'));
    } catch { setError('Persetujuan belum berhasil. Periksa koneksi dan coba kembali.'); }
    finally { setPassword(''); setSaving(false); }
  };
  const reviewCriterion = async (action: 'reject' | 'reassign', criterionId: string, nextCleanerId?: string) => {
    if (!room || saving) return;
    const parsed = validateRoomReadyConfirmation({ reviewerEmail, password }, canApprove);
    if (!parsed.success) { setError(parsed.error.issues[0]?.message || 'Isi login pemeriksa.'); return; }
    setSaving(true); setError('');
    try {
      const { data, error: failure } = await supabase.functions.invoke('approve-room-ready', { body: { action, roomId: room.roomId, date, criterionId, expectedUpdatedAt, ...(action === 'reassign' ? { cleanerId: nextCleanerId } : {}), ...parsed.data } });
      if (failure || !data?.success) { setError(await functionErrorMessage(failure, data, 'Perubahan belum berhasil. Tutup dan coba kembali.')); return; }
      toast.success(action === 'reject' ? 'Kriteria kembali ke Perlu Dibersihkan · status kalender Koreksi' : 'Petugas pembersihan berhasil diganti');
      onSaved(); window.dispatchEvent(new CustomEvent('booking-changed'));
      if (action === 'reject') onClose(); else setRevision(value => value + 1);
    } catch { setError('Perubahan belum tersimpan. Periksa koneksi dan coba kembali.'); }
    finally { setPassword(''); setSaving(false); }
  };
  return <Dialog open={Boolean(room)} onOpenChange={open => { if (!open && !saving) onClose(); }}><DialogContent className="max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle>{pending ? 'Konfirmasi pembersihan' : 'Set Ready'} · Kamar {room?.roomName}</DialogTitle><DialogDescription>{pending ? 'Kamar sudah dibersihkan dan menunggu konfirmasi Admin, Leader, atau Super Admin.' : 'Persetujuan Admin, Leader, atau Super Admin'}</DialogDescription></DialogHeader>
    {loading ? <div className="flex justify-center py-8"><AnkaLoadingIcon /></div> : <form className="space-y-4" onSubmit={event => { event.preventDefault(); void submit('approve'); }}>
      {pending ? <section className="space-y-2"><h3 className="text-sm font-semibold">Kriteria Sudah Dibersihkan</h3><CleaningCriteriaDetails items={criteria.map(item => ({ ...item, cleaner_name: item.cleaner_name || people.find(person => person.id === (item.cleaner_id || cleanerId))?.name || undefined }))} cleaner={people.find(person => person.id === cleanerId)?.name ?? null} renderPetugas={id => <PetugasTextInput people={people} value={people.find(person => person.id === (criterionCleaners[id] || criteria.find(item => item.id === id)?.cleaner_id || cleanerId))?.name || criteria.find(item => item.id === id)?.cleaner_name || ''} name={criteria.find(item => item.id === id)?.name || ''} disabled={saving} onSelect={value => setCriterionCleaners(previous => ({ ...previous, [id]: value }))} />} renderActions={id => <div className="flex justify-end items-center gap-2 mt-3">
        <Button type="button" variant="destructive" disabled={saving} aria-label={`Belum Bersih ${criteria.find(item => item.id === id)?.name}`} onClick={() => void reviewCriterion('reject', id)}>Belum Bersih</Button>
      </div>} />{remaining.length > 0 && <p className="text-sm text-destructive break-words">Belum dibersihkan: {remaining.join(', ')}. Kamar tetap Kotor sampai semua kriteria dikonfirmasi.</p>}</section> : <fieldset className="space-y-2" disabled={saving}><legend className="text-sm font-medium mb-2">Kriteria pembersihan</legend><div className="max-h-72 overflow-y-auto space-y-2">{criteria.map(item => <div key={item.id} className="border border-border rounded-md p-3 space-y-2"><div className="flex items-center gap-3"><Checkbox checked={criteriaIds.includes(item.id)} onCheckedChange={checked => setCriteriaIds(previous => checked === true ? [...new Set([...previous, item.id])] : previous.filter(id => id !== item.id))} aria-label={item.name} disabled={saving} /><span className="flex-1 min-w-0 text-sm break-words">{item.name}</span><span className="text-sm text-primary shrink-0">{formatCleaningPoints(item.points)} poin</span></div><Select value={criterionCleaners[item.id] || ''} onValueChange={value => setCriterionCleaners(previous => ({ ...previous, [item.id]: value }))} disabled={saving}><SelectTrigger className="w-full" aria-label={`Petugas ${item.name}`}><SelectValue placeholder="Pilih petugas kriteria ini" /></SelectTrigger><SelectContent>{people.map(person => <SelectItem key={person.id} value={person.id}>{person.name || 'Pengguna'}</SelectItem>)}</SelectContent></Select></div>)}</div>{!criteria.length && <p className="text-sm text-muted-foreground">Belum ada kriteria pembersihan pada outlet ini.</p>}</fieldset>}
      <p className="text-sm text-muted-foreground">Tanggal pembersihan: {date.split('-').reverse().join('/')}</p>
      {pending && changedCleanerAssignments(criteria, criterionCleaners, cleanerId).length > 0 && <div role="alert" className="rounded-md border border-primary bg-primary/10 p-3 text-sm space-y-2"><p className="font-semibold">Peringatan pergantian petugas</p>{changedCleanerAssignments(criteria, criterionCleaners, cleanerId).map(item => <p key={item.id}>{item.name}: sebelumnya diajukan oleh <strong>{item.cleaner_name || people.find(person => person.id === (item.cleaner_id || cleanerId))?.name || 'Petugas'}</strong>, diganti menjadi <strong>{people.find(person => person.id === criterionCleaners[item.id])?.name || 'Petugas'}</strong>.</p>)}<p>Poin kriteria akan diberikan kepada petugas pengganti setelah disetujui. Riwayat pengaju sebelumnya tetap tersimpan.</p></div>}
      <p className="text-sm font-semibold">Total poin: {formatCleaningPoints(sumCleaningPoints(criteria.filter(item => criteriaIds.includes(item.id))))} poin</p>
      {!canApprove && <><div className="space-y-2"><label htmlFor="ready-reviewer" className="text-sm font-medium">Email pemeriksa</label><Input id="ready-reviewer" type="email" autoComplete="off" value={reviewerEmail} onChange={event => setReviewerEmail(event.target.value)} disabled={saving} maxLength={255} /></div>
      <div className="space-y-2"><label htmlFor="ready-password" className="text-sm font-medium">Password login pemeriksa</label><PasswordInput id="ready-password" autoComplete="off" value={password} onChange={event => setPassword(event.target.value)} disabled={saving} maxLength={1024} /></div></>}
      {pending && !canApprove && <p className="text-sm text-muted-foreground">Masukkan email dan password login Admin, Leader, atau Super Admin untuk mengonfirmasi.</p>}
      {error && <p role="alert" className="text-sm text-destructive break-words">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="outline" disabled={saving} onClick={onClose}>Batal</Button>{!pending && <Button type="button" variant="secondary" disabled={saving || !people.length || !criteria.length} onClick={() => void submit('submit')}>Kirim Konfirmasi</Button>}<Button type="submit" disabled={saving || !criteria.length || (!pending && !people.length)}>{saving && <AnkaLoadingIcon className="h-4 w-4 mr-2" />}{<>Setujui &amp; Ready</>}</Button></div>
    </form>}
  </DialogContent></Dialog>;
}
