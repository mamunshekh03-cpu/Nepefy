import type { UserNotification } from '../types';
import { apiFetch } from './api';

export type BrowserNotificationPermission = NotificationPermission | 'unsupported';

export function getBrowserNotificationPermission(): BrowserNotificationPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export function isBrowserNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

/**
 * Ask for system-notification permission. Browsers only show the prompt from a
 * user gesture, so call this from a tap/click handler (or the first-gesture
 * listener in App) rather than on page load.
 */
export async function requestBrowserNotificationPermission(): Promise<BrowserNotificationPermission> {
  if (!isBrowserNotificationSupported()) return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

/**
 * Show an OS-level notification (heads-up on mobile / tray entry on desktop).
 * Posting through the service worker plays the device's default notification
 * sound (the notification is not silent). Resolves true when posted.
 */
export async function showBrowserNotification(notification: UserNotification): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  const title = notification.title?.trim() || 'Nepefy Exchange';
  // Inside the Android APK shell, delegate directly to the native notification
  // bridge so heads-up alerts + sound fire at the exact same instant as desktop.
  try {
    const bridge = (window as unknown as {
      NepefyAndroid?: {
        showNotification?: (id: string, title: string, message: string, linkTab: string) => void;
      };
    }).NepefyAndroid;
    if (bridge?.showNotification) {
      bridge.showNotification(
        notification.id || String(Date.now()),
        title,
        notification.message || '',
        notification.link_tab || ''
      );
      return true;
    }
  } catch {
    // Fall through to browser Notification API.
  }

  if (!isBrowserNotificationSupported()) return false;
  if (Notification.permission !== 'granted') return false;

  const options: NotificationOptions = {
    body: notification.message,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: `nepefy-${notification.id}`,
    silent: false,
    data: {
      notificationId: notification.id,
      linkTab: notification.link_tab || null,
      url: window.location.href,
    },
  };

  try {
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.ready;
      await registration.showNotification(title, options);
      return true;
    }
  } catch {
    // Fall through to the page Notification constructor.
  }

  try {
    new Notification(title, options);
    return true;
  } catch {
    // Some mobile browsers only allow notifications from a service worker.
    return false;
  }
}

/**
 * Surface an incoming notification outside the app shell so the device plays
 * its default notification sound. By default this runs even in the foreground
 * (pass `force: false` to only notify while hidden). Resolves true when a
 * system notification was posted — callers should only play the bundled
 * fallback tone when this resolves false (permission missing/blocked).
 */
export async function notifyIncomingNotification(
  notification: UserNotification,
  options?: { force?: boolean }
): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const force = options?.force !== false;
  if (!force && document.visibilityState !== 'hidden') return false;
  const hasNativeBridge =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { NepefyAndroid?: { showNotification?: unknown } }).NepefyAndroid
        ?.showNotification
    );
  if (!hasNativeBridge && !isBrowserNotificationSupported()) return false;
  return showBrowserNotification(notification);
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

/**
 * Register this device for server-sent Web Push. This is what makes a P2P
 * buy/sell request surface on the phone's screen while the app is closed:
 * the server pushes to the stored subscription and the service worker shows
 * the notification. Safe to call repeatedly and when unsupported (returns
 * false instead of throwing).
 */
export async function ensureWebPushSubscription(): Promise<boolean> {
  try {
    if (!isWebPushSupported()) return false;
    if (Notification.permission !== 'granted') return false;
    if (typeof navigator.onLine === 'boolean' && !navigator.onLine) return false;

    // Avoid awaiting `serviceWorker.ready`, which never resolves when no service
    // worker is registered (e.g. dev with the PWA disabled).
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) return false;

    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      const keyRes = await apiFetch<{ publicKey?: string; enabled?: boolean }>('/api/push/public-key');
      if (!keyRes?.publicKey || keyRes.enabled === false) return false;
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyRes.publicKey),
      });
    }

    const json = subscription.toJSON();
    const endpoint = json.endpoint || '';
    const p256dh = json.keys?.p256dh || '';
    const auth = json.keys?.auth || '';
    if (!endpoint || !p256dh || !auth) return false;

    await apiFetch('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({ endpoint, keys: { p256dh, auth } }),
    });
    return true;
  } catch {
    return false;
  }
}
