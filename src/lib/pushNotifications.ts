import { supabase } from '@/integrations/supabase/client';

const WORKER_URL = '/anka-care-sw.js';
const MANIFEST_URL = '/anka-care.webmanifest';

export type PushState = 'unsupported' | 'needs-install' | 'blocked' | 'off' | 'on';
type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

let installPrompt: InstallPromptEvent | null = null;
const installListeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event as InstallPromptEvent;
    installListeners.forEach(listener => listener());
  });
  window.addEventListener('appinstalled', () => { installPrompt = null; installListeners.forEach(listener => listener()); });
}

export const onInstallAvailabilityChange = (listener: () => void) => { installListeners.add(listener); return () => { installListeners.delete(listener); }; };
export const canPromptInstall = () => installPrompt !== null;
export const isInstalledApp = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean | undefined }).standalone === true;
export const isIosDevice = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** Points the browser at the Anka Care app details while the profile page is open. */
export function attachAnkaCareManifest() {
  const added: HTMLElement[] = [];
  const add = (tag: 'link' | 'meta', attrs: Record<string, string>) => {
    const element = document.createElement(tag);
    Object.entries(attrs).forEach(([key, value]) => element.setAttribute(key, value));
    document.head.appendChild(element);
    added.push(element);
  };
  add('link', { rel: 'manifest', href: MANIFEST_URL });
  add('link', { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' });
  add('meta', { name: 'apple-mobile-web-app-title', content: 'Anka Care' });
  add('meta', { name: 'apple-mobile-web-app-capable', content: 'yes' });
  add('meta', { name: 'mobile-web-app-capable', content: 'yes' });
  return () => added.forEach(element => element.remove());
}

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!installPrompt) return 'unavailable';
  const prompt = installPrompt;
  installPrompt = null;
  await prompt.prompt();
  const { outcome } = await prompt.userChoice;
  installListeners.forEach(listener => listener());
  return outcome;
}

const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const registration = () => navigator.serviceWorker.getRegistration(WORKER_URL);

export async function getPushState(): Promise<PushState> {
  if (!pushSupported()) return isIosDevice() && !isInstalledApp() ? 'needs-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const subscription = await (await registration())?.pushManager.getSubscription();
  return subscription && Notification.permission === 'granted' ? 'on' : 'off';
}

function decodeKey(value: string) {
  const padded = (value + '='.repeat((4 - (value.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(padded), char => char.charCodeAt(0));
}

/** Asks permission, registers this device and saves it for the signed-in user. */
export async function enablePush(): Promise<PushState> {
  if (!pushSupported()) return getPushState();
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';
  const { data, error } = await supabase.functions.invoke('push-notify', { method: 'GET' });
  if (error || !data?.publicKey) throw error ?? new Error('Kunci notifikasi tidak tersedia');
  const worker = await navigator.serviceWorker.register(WORKER_URL);
  await navigator.serviceWorker.ready;
  const subscription = await worker.pushManager.getSubscription()
    ?? await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(data.publicKey) });
  const json = subscription.toJSON();
  const { error: saveError } = await supabase.rpc('save_push_subscription', {
    p_endpoint: subscription.endpoint, p_p256dh: json.keys?.["p256dh"] ?? '', p_auth: json.keys?.["auth"] ?? '', p_user_agent: navigator.userAgent,
  });
  if (saveError) { await subscription.unsubscribe().catch(() => undefined); throw saveError; }
  return 'on';
}

/** Stops notifications on this device; call before signing out so the next user does not receive them. */
export async function disablePush(): Promise<void> {
  if (!pushSupported()) return;
  const subscription = await (await registration())?.pushManager.getSubscription();
  if (!subscription) return;
  await supabase.from('push_subscriptions').delete().eq('endpoint', subscription.endpoint);
  await subscription.unsubscribe().catch(() => undefined);
}

export async function sendTestPush(): Promise<void> {
  const { error } = await supabase.functions.invoke('push-notify', { method: 'POST', body: {} });
  if (error) throw error;
}
