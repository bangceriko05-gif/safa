import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';
import webpush from 'npm:web-push@3.6.7';
import { createECDH, createHash } from 'node:crypto';

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
const triggerSchema = z.object({ status_id: z.string().uuid(), kind: z.enum(['dirty', 'confirmation']), actor_id: z.string().uuid().nullable().optional() });
const REVIEWER_ROLES = new Set(['admin', 'leader', 'akuntan', 'owner', 'super_admin']);

function vapidKeys() {
  const seed = Deno.env.get('WEB_PUSH_PRIVATE_SEED');
  if (!seed) throw new Error('WEB_PUSH_PRIVATE_SEED is not set');
  const privateKey = createHash('sha256').update(seed).digest();
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(privateKey);
  return { publicKey: ecdh.getPublicKey().toString('base64url'), privateKey: privateKey.toString('base64url') };
}

type Subscription = { id: string; user_id: string; endpoint: string; p256dh: string; auth_key: string };

async function deliver(admin: ReturnType<typeof createClient>, subscriptions: Subscription[], payload: Record<string, unknown>) {
  const keys = vapidKeys();
  webpush.setVapidDetails('https://www.anka.management', keys.publicKey, keys.privateKey);
  const results = await Promise.allSettled(subscriptions.map(item => webpush.sendNotification(
    { endpoint: item.endpoint, keys: { p256dh: item.p256dh, auth: item.auth_key } },
    JSON.stringify(payload), { TTL: 3600, urgency: 'high' },
  )));
  const expired: string[] = [];
  let sent = 0;
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') { sent += 1; return; }
    const status = (result.reason as { statusCode?: number })?.statusCode;
    if (status === 404 || status === 410) expired.push(subscriptions[index].id);
    else console.error('push delivery failed', status ?? String(result.reason));
  });
  if (expired.length) await admin.from('push_subscriptions').delete().in('id', expired);
  return { sent, removed: expired.length };
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    if (req.method === 'GET') return reply({ publicKey: vapidKeys().publicKey });
    if (req.method !== 'POST') return reply({ error: 'Metode tidak didukung.' }, 405);
    const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false, autoRefreshToken: false } });
    const dispatchToken = req.headers.get('x-push-token');

    // Signed-in user: send a test notification to their own devices.
    if (!dispatchToken) {
      const token = req.headers.get('Authorization')?.replace(/^Bearer /, '');
      if (!token) return reply({ error: 'Sesi Anda sudah berakhir. Silakan masuk kembali.' }, 401);
      const { data: identity, error } = await admin.auth.getUser(token);
      if (error || !identity.user) return reply({ error: 'Sesi Anda sudah berakhir. Silakan masuk kembali.' }, 401);
      const { data: own } = await admin.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth_key').eq('user_id', identity.user.id);
      if (!own?.length) return reply({ error: 'Notifikasi belum aktif di perangkat ini.' }, 400);
      return reply(await deliver(admin, own as Subscription[], { title: 'Anka Care aktif', body: 'Notifikasi kamar kotor akan muncul di sini.', url: '/profil', tag: 'anka-care-test' }));
    }

    // Database trigger: verified by the shared dispatch token.
    const { data: config } = await admin.from('push_dispatch_config').select('token').maybeSingle();
    if (!config?.token || config.token !== dispatchToken) return reply({ error: 'Tidak diizinkan.' }, 401);
    const parsed = triggerSchema.safeParse(await req.json());
    if (!parsed.success) return reply({ error: parsed.error.flatten().fieldErrors }, 400);
    const { status_id, kind, actor_id } = parsed.data;
    const { data: status } = await admin.from('room_daily_status').select('id, room_id, status').eq('id', status_id).maybeSingle();
    if (!status || status.status !== 'Kotor') return reply({ sent: 0 });
    const { data: room } = await admin.from('rooms').select('name, store_id').eq('id', status.room_id).maybeSingle();
    if (!room) return reply({ sent: 0 });
    const [{ data: store }, { data: subscriptions }] = await Promise.all([
      admin.from('stores').select('name').eq('id', room.store_id).maybeSingle(),
      admin.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth_key').limit(1000),
    ]);
    const userIds = [...new Set((subscriptions ?? []).map(item => item.user_id as string))]
      // A dirty room alerts everyone at the outlet, including whoever marked it; a submission never alerts its own sender.
      .filter(id => kind === 'dirty' || id !== actor_id);
    if (!userIds.length) return reply({ sent: 0 });
    const [{ data: roles }, { data: storeRoles }] = await Promise.all([
      admin.from('user_roles').select('user_id, role').in('user_id', userIds),
      admin.from('user_store_access').select('user_id, role').eq('store_id', room.store_id).in('user_id', userIds),
    ]);
    const allowed = new Set<string>();
    await Promise.all(userIds.map(async id => {
      const [{ data: access }, { data: superAdmin }] = await Promise.all([
        admin.rpc('has_store_access', { _user_id: id, _store_id: room.store_id }),
        admin.rpc('is_super_admin', { _user_id: id }),
      ]);
      if (!access && !superAdmin) return;
      if (kind === 'confirmation') {
        const reviewer = superAdmin
          || (roles ?? []).some(item => item.user_id === id && REVIEWER_ROLES.has(String(item.role).toLowerCase()))
          || (storeRoles ?? []).some(item => item.user_id === id && REVIEWER_ROLES.has(String(item.role).toLowerCase()));
        if (!reviewer) return;
      }
      allowed.add(id);
    }));
    const targets = (subscriptions ?? []).filter(item => allowed.has(item.user_id as string)) as Subscription[];
    if (!targets.length) return reply({ sent: 0 });
    const outlet = store?.name ? ` · ${store.name}` : '';
    const payload = kind === 'dirty'
      ? { title: `Kamar ${room.name} perlu dibersihkan`, body: `Kamar kotor${outlet}. Ketuk untuk membuka Anka Care.`, url: '/profil', tag: `dirty-${status.room_id}` }
      : { title: `Kamar ${room.name} menunggu konfirmasi`, body: `Pembersihan sudah diajukan${outlet}. Ketuk untuk memeriksa.`, url: '/profil', tag: `confirm-${status.room_id}` };
    return reply(await deliver(admin, targets, payload));
  } catch (error) {
    console.error('push-notify failed', error);
    return reply({ error: 'Notifikasi belum berhasil dikirim.' }, 500);
  }
});
