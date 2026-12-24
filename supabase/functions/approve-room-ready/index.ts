import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value);
const selection = { roomId: z.string().uuid(), cleanerId: z.string().uuid().optional(), criteriaIds: z.array(z.string().uuid()).min(1).max(100).optional(), assignments: z.array(z.object({ criterionId: z.string().uuid(), cleanerId: z.string().uuid() })).min(1).max(100).optional(), date: dateSchema };
const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('options'), roomId: z.string().uuid(), date: dateSchema.optional() }),
  z.object({ action: z.literal('submit'), ...selection }),
  z.object({ action: z.literal('approve'), ...selection, reviewerEmail: z.string().trim().email().max(255).optional(), password: z.string().min(1).max(1024).optional() }),
  z.object({ action: z.literal('reject'), roomId: z.string().uuid(), date: dateSchema, criterionId: z.string().uuid(), expectedUpdatedAt: z.string().datetime({ offset: true }), reviewerEmail: z.string().trim().email().max(255).optional(), password: z.string().min(1).max(1024).optional() }),
  z.object({ action: z.literal('reassign'), roomId: z.string().uuid(), date: dateSchema, criterionId: z.string().uuid(), cleanerId: z.string().uuid(), expectedUpdatedAt: z.string().datetime({ offset: true }), reviewerEmail: z.string().trim().email().max(255).optional(), password: z.string().min(1).max(1024).optional() }),
  z.object({ action: z.literal('confirm'), roomId: z.string().uuid(), date: dateSchema, assignments: selection.assignments, expectedUpdatedAt: z.string().datetime({ offset: true }).optional(), reviewerEmail: z.string().trim().email().max(255).optional(), password: z.string().min(1).max(1024).optional() }),
]);
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return reply({ error: 'Proses belum berhasil. Silakan coba lagi.' }, 405);
  try {
    const token = req.headers.get('Authorization')?.replace(/^Bearer /, '');
    if (!token) return reply({ error: 'Sesi Anda sudah berakhir. Silakan masuk kembali.' }, 401);
    const url = Deno.env.get('SUPABASE_URL') ?? '';
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const anon = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: identity, error: identityError } = await admin.auth.getUser(token);
    if (identityError || !identity.user) return reply({ error: 'Sesi Anda sudah berakhir. Silakan masuk kembali.' }, 401);
    const actor = identity.user;
    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) return reply({ error: 'Data belum lengkap. Periksa tanggal, petugas, dan kriteria.' }, 400);
    const body = parsed.data;
    const assignments = body.action === 'submit' || body.action === 'approve'
      ? body.assignments ?? (body.cleanerId && body.criteriaIds ? body.criteriaIds.map(criterionId => ({ criterionId, cleanerId: body.cleanerId! })) : []) : [];
    if ((body.action === 'submit' || body.action === 'approve') && (!assignments.length || new Set(assignments.map(item => item.criterionId)).size !== assignments.length)) return reply({ error: 'Pilih kriteria dan petugas masing-masing, tanpa kriteria berulang.' }, 400);
    const { data: room } = await admin.from('rooms').select('store_id').eq('id', body.roomId).maybeSingle();
    if (!room) return reply({ error: 'Kamar tidak ditemukan. Muat ulang daftar.' }, 404);
    const [{ data: superActor }, { data: access }, { data: actorRoles }] = await Promise.all([
      admin.rpc('is_super_admin', { _user_id: actor.id }),
      admin.rpc('has_store_access', { _user_id: actor.id, _store_id: room.store_id }),
      admin.from('user_roles').select('role').eq('user_id', actor.id),
    ]);
    if (superActor !== true && access !== true) return reply({ error: 'Anda tidak memiliki izin. Pilih outlet yang dapat Anda akses.' }, 403);
    const actorCanApprove = superActor === true || (access === true && (actorRoles ?? []).some(row => row.role === 'admin' || row.role === 'leader'));
    const { data: store } = await admin.from('stores').select('is_active,subscription_end_date').eq('id', room.store_id).single();
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    if (superActor !== true && (!store?.is_active || (store.subscription_end_date && store.subscription_end_date <= today))) return reply({ error: 'Anda tidak memiliki izin. Masa aktif outlet telah berakhir.' }, 403);
    if (body.action === 'options') {
      const { data: accessRows, error: accessError } = await admin.from('user_store_access').select('user_id').eq('store_id', room.store_id);
      if (accessError) throw accessError;
      const ids = [...new Set((accessRows ?? []).map(row => row.user_id))];
      const [people, criteria, pending] = await Promise.all([
        ids.length ? admin.from('profiles').select('id,name').in('id', ids).order('name') : Promise.resolve({ data: [], error: null }),
        admin.from('cleaning_point_criteria').select('id,name,points').eq('store_id', room.store_id).order('sort_order'),
        admin.from('room_daily_status').select('updated_at,status,cleaning_ready_requested,cleaning_submitted_at,cleaning_confirmed_at,cleaning_submitted_by,cleaning_criteria,cleaning_work_items,cleaning_required_criteria').eq('room_id', body.roomId).eq('date', body.date ?? today).maybeSingle(),
      ]);
      if (people.error || criteria.error || pending.error) throw new Error('Options unavailable');
      // Work awaiting review, whether sent from the dashboard or by the cleaner in Housekeeping.
      const request = pending.data?.status === 'Kotor' && (pending.data.cleaning_submitted_at || (Array.isArray(pending.data.cleaning_work_items) && pending.data.cleaning_work_items.some((item: { state: string }) => item.state === 'pending'))) ? pending.data : null;
      type Work = { id: string; name: string; points: number; state: string; cleaner_id: string; cleaner_name: string };
      const work = Array.isArray(pending.data?.cleaning_work_items) ? pending.data.cleaning_work_items as Work[] : [];
      const required = Array.isArray(pending.data?.cleaning_required_criteria) && pending.data.cleaning_required_criteria.length ? pending.data.cleaning_required_criteria as Work[] : criteria.data ?? [];
      const pendingWork = work.filter(item => item.state === 'pending');
      const available = required.filter(item => !work.some(w => w.id === item.id && w.state !== 'rejected'));
      return reply({ people: people.data ?? [], criteria: available, reviewerEmail: actor.email ?? '', canApprove: actorCanApprove,
        pending: request ? { ...request, cleaning_criteria: pendingWork.length ? pendingWork : request.cleaning_criteria, cleaning_submitted_by: pendingWork[0]?.cleaner_id || request.cleaning_submitted_by, remaining: work.length ? available.map(item => item.name) : [] } : null });
    }
    if (body.action === 'reassign' && !actorCanApprove) return reply({ error: 'Hanya akun pemeriksa berwenang dapat mengganti petugas.' }, 403);
    if (body.date > today) return reply({ error: 'Pilih tanggal hari ini atau tanggal lampau.' }, 400);
    let reviewerId: string | null = body.action === 'submit' ? null : actor.id;
    let passwordClient: ReturnType<typeof createClient> | null = null;
    try {
      if (body.action !== 'submit' && !actorCanApprove) {
        if (!body.reviewerEmail || !body.password) return reply({ error: body.action === 'confirm' ? 'Isi email dan password login pemeriksa.' : 'Isi email dan password login pemeriksa, atau pilih Kirim Konfirmasi.' }, 400);
        passwordClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
        const { data: login, error: loginError } = await passwordClient.auth.signInWithPassword({ email: body.reviewerEmail, password: body.password });
        if (loginError || !login.user) return reply({ error: loginError?.status === 429 ? 'Terlalu banyak percobaan. Tunggu beberapa saat, lalu coba lagi.' : 'Email atau password salah. Periksa kembali keduanya.' }, loginError?.status === 429 ? 429 : 401);
        reviewerId = login.user.id;
      }
      if (body.action === 'reject' || body.action === 'reassign') {
        const { error } = await admin.rpc('dashboard_cleaning_review', { p_actor_id: actor.id, p_reviewer_id: reviewerId, p_room_id: body.roomId, p_date: body.date, p_action: body.action, p_criterion_id: body.criterionId, p_cleaner_id: body.action === 'reassign' ? body.cleanerId : null, p_expected_updated_at: body.expectedUpdatedAt });
        if (error) return reply({ error: 'Perubahan belum tersimpan. Data mungkin sudah berubah; tutup dan buka kembali, lalu periksa akses pemeriksa.' }, 409);
        const { data: saved, error: readError } = await admin.from('room_daily_status').select('status,cleaning_work_items').eq('room_id', body.roomId).eq('date', body.date).single();
        const item = (Array.isArray(saved?.cleaning_work_items) ? saved.cleaning_work_items : []).find((item: { id: string }) => item.id === body.criterionId);
        if (readError || !item || (body.action === 'reject' ? item.state !== 'rejected' : item.cleaner_id !== body.cleanerId)) throw new Error('Review readback failed');
        return reply({ success: true, saved });
      }
      const { data: points, error } = body.action === 'confirm'
        ? body.assignments ? await admin.rpc('dashboard_confirm_assignments', { p_actor_id: actor.id, p_reviewer_id: reviewerId, p_room_id: body.roomId, p_date: body.date, p_assignments: body.assignments, p_expected_updated_at: body.expectedUpdatedAt }) : await admin.rpc('dashboard_room_ready', { p_actor_id: actor.id, p_reviewer_id: reviewerId, p_room_id: body.roomId, p_cleaner_id: null, p_criteria_ids: [], p_date: body.date, p_action: 'confirm' })
        : await admin.rpc('dashboard_room_ready_assignments', { p_actor_id: actor.id, p_reviewer_id: reviewerId, p_room_id: body.roomId, p_assignments: assignments, p_date: body.date, p_action: body.action });
      if (error) { console.error('Room ready approval failed', { code: error.code, message: error.message, action: body.action, date: body.date }); return reply({ error: 'Persetujuan atau pengajuan belum berhasil. Periksa akses pemeriksa dan status kamar, lalu coba kembali.' }, 409); }
      const { data: saved, error: savedError } = await admin.from('room_daily_status').select('id,status,updated_by,cleaning_confirmed_by,cleaning_points,cleaning_submitted_at,cleaning_submitted_by,cleaning_ready_requested,cleaning_work_items').eq('room_id', body.roomId).eq('date', body.date).single();
      const submitted = body.action === 'submit';
      const items = Array.isArray(saved?.cleaning_work_items) ? saved.cleaning_work_items as { id: string; state: string; cleaner_id: string; reviewer_id?: string }[] : [];
      if (savedError || !saved || !['Kotor', 'Aktif'].includes(saved.status) || (submitted && !saved.cleaning_submitted_at)
        || (body.action !== 'confirm' && assignments.some(assignment => !items.some(item => item.id === assignment.criterionId && item.cleaner_id === assignment.cleanerId && item.state === (submitted ? 'pending' : 'confirmed') && (submitted || item.reviewer_id === reviewerId))))
        || (body.action === 'confirm' && items.some(item => item.state === 'pending'))) throw new Error('Readback failed');
      return reply({ success: true, points, saved });
    } finally { if (passwordClient) await passwordClient.auth.signOut({ scope: 'local' }); }
  } catch { return reply({ error: 'Proses belum berhasil. Periksa koneksi dan coba lagi.' }, 500); }
});
