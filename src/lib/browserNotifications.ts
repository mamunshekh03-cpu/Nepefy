import type { UserNotification } from '../types';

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
  if (typeof window === 'undefined' || !isBrowserNotificationSupported()) return false;
  if (Notification.permission !== 'granted') return false;

  const title = notification.title?.trim() || 'Nepefy';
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
  return showBrowserNotification(notification);
}
