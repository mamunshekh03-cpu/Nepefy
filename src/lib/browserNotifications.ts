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

/** Show an OS-level notification (heads-up on mobile / tray entry on desktop). */
export async function showBrowserNotification(notification: UserNotification): Promise<void> {
  if (typeof window === 'undefined' || !isBrowserNotificationSupported()) return;
  if (Notification.permission !== 'granted') return;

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
      return;
    }
  } catch {
    // Fall through to the page Notification constructor.
  }

  try {
    new Notification(title, options);
  } catch {
    // Some mobile browsers only allow notifications from a service worker.
  }
}

/**
 * Surface an incoming notification outside the app shell. When the app is in
 * the foreground the in-app banner + default sound already cover it; when the
 * tab/app is hidden the OS notification (with the system default sound) does.
 */
export function notifyIncomingNotification(notification: UserNotification): void {
  if (typeof document === 'undefined') return;
  if (document.visibilityState === 'hidden') {
    void showBrowserNotification(notification);
  }
}
