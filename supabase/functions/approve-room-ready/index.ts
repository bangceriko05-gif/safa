import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('options'), roomId: z.string().uuid() }),
  z.object({ action: z.literal('approve'), roomId: z.string().uuid(), cleanerId: z.string().uuid(), criteriaIds: z.array(z.string().uuid()).min(1).max(100), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reviewerEmail: z.string().trim().email().max(255), password: z.string().min(1).max(1024) }),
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
    // This privileged client never signs in; password checks use an isolated client.
    const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: identity, error: identityError } = await admin.auth.getUser(token);
    if (identityError || !identity.user) return reply({ error: 'Sesi Anda sudah berakhir. Silakan masuk kembali.' }, 401);
    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) return reply({ error: 'Data belum lengkap. Pilih petugas, kriteria, dan isi persetujuan.' }, 400);
    const body = parsed.data;
    const { data: room } = await admin.from('rooms').select('store_id').eq('id', body.roomId).maybeSingle();
    if (!room) return reply({ error: 'Data belum lengkap. Kamar tidak ditemukan.' }, 404);
    const [{ data: superActor }, { data: access }] = await Promise.all([
      admin.rpc('is_super_admin', { _user_id: identity.user.id }),
      admin.rpc('has_store_access', { _user_id: identity.user.id, _store_id: room.store_id }),
    ]);
    if (superActor !== true && access !== true) return reply({ error: 'Anda tidak memiliki izin. Pilih outlet yang dapat Anda akses.' }, 403);
    const { data: store } = await admin.from('stores').select('is_active,subscription_end_date').eq('id', room.store_id).single();
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    if (superActor !== true && (!store?.is_active || (store.subscription_end_date && store.subscription_end_date <= today))) return reply({ error: 'Anda tidak memiliki izin. Masa aktif outlet telah berakhir.' }, 403);
    if (body.action === 'options') {
      const { data: accessRows, error: accessError } = await admin.from('user_store_access').select('user_id').eq('store_id', room.store_id);
      if (accessError) throw accessError;
      const ids = [...new Set((accessRows ?? []).map(row => row.user_id))];
      const [people, criteria] = await Promise.all([
        ids.length ? admin.from('profiles').select('id,name').in('id', ids).order('name') : Promise.resolve({ data: [], error: null }),
        admin.from('cleaning_point_criteria').select('id,name,points').eq('store_id', room.store_id).order('sort_order'),
      ]);
      if (people.error || criteria.error) throw new Error('Options unavailable');
      return reply({ people: people.data ?? [], criteria: criteria.data ?? [], reviewerEmail: identity.user.email ?? '' });
    }
    if (body.date !== today) return reply({ error: 'Data belum lengkap. Set Ready hanya untuk tanggal hari ini WIB.' }, 400);
    const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: login, error: loginError } = await auth.auth.signInWithPassword({ email: body.reviewerEmail, password: body.password });
    if (loginError || !login.user) return reply({ error: loginError?.status === 429 ? 'Terlalu banyak percobaan. Tunggu beberapa saat, lalu coba lagi.' : 'Email atau password salah. Periksa kembali keduanya.' }, loginError?.status === 429 ? 429 : 401);
    try {
      const [{ data: superReviewer }, { data: roles }, { data: reviewerAccess }] = await Promise.all([
        admin.rpc('is_super_admin', { _user_id: login.user.id }),
        admin.from('user_roles').select('role').eq('user_id', login.user.id),
        admin.rpc('has_store_access', { _user_id: login.user.id, _store_id: room.store_id }),
      ]);
      if (superReviewer !== true && !(reviewerAccess === true && (roles ?? []).some(row => row.role === 'admin' || row.role === 'leader'))) return reply({ error: 'Anda tidak memiliki izin. Persetujuan hanya untuk Admin, Leader, atau Super Admin outlet ini.' }, 403);
      const { data: points, error } = await admin.rpc('approve_room_ready_password', { p_actor_id: identity.user.id, p_reviewer_id: login.user.id, p_room_id: body.roomId, p_cleaner_id: body.cleanerId, p_criteria_ids: [...new Set(body.criteriaIds)], p_date: body.date });
      if (error) return reply({ error: 'Data belum lengkap. Status kamar mungkin berubah atau masih memiliki pengajuan pembersihan. Periksa Profil dan coba kembali.' }, 409);
      const { data: saved, error: savedError } = await admin.from('room_daily_status').select('status,updated_by,cleaning_confirmed_by,cleaning_points').eq('room_id', body.roomId).eq('date', body.date).single();
      if (savedError || saved?.status !== 'Aktif' || saved.updated_by !== body.cleanerId || saved.cleaning_confirmed_by !== login.user.id) throw new Error('Readback failed');
      return reply({ success: true, points, saved });
    } finally {
      await auth.auth.signOut({ scope: 'local' });
    }
  } catch {
    return reply({ error: 'Proses belum berhasil. Periksa koneksi dan coba lagi.' }, 500);
  }
});
