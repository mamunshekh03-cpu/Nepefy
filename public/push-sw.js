/*
 * Nepefy Web Push handler.
 *
 * This file is loaded into the generated Workbox service worker via
 * `importScripts` (see vite.config.ts). It lets the app show an OS-level
 * notification on the device screen even while the app/tab is closed, and
 * routes the user into the right place when the notification is tapped.
 */
self.addEventListener('activate', (event) => {
  // Drop the legacy chunk cache that could have stored HTML fallback responses
  // as JavaScript during a deploy race.
  event.waitUntil(
    caches
      .delete('app-chunks')
      .catch(() => undefined)
  );
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (err) {
    payload = { body: event.data ? event.data.text() : '' };
  }

  const title = (payload && payload.title) || 'Nepefy Exchange';
  const linkTab = (payload && payload.linkTab) || '';
  const isP2P =
    String(linkTab).startsWith('p2p:') || String(title).toLowerCase().indexOf('p2p') !== -1;
  const isNewP2POrder = String(title).indexOf('New P2P Escrow Order') !== -1;
  const options = {
    body: (payload && payload.body) || '',
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: payload && payload.notificationId ? 'nepefy-' + payload.notificationId : 'nepefy',
    renotify: true,
    silent: false,
    data: {
      linkTab: linkTab || null,
      notificationId: (payload && payload.notificationId) || null,
      url: '/',
    },
  };

  event.waitUntil(
    (async () => {
      // While the app is open on screen it shows the in-app popup and plays the
      // alert itself - an OS notification here would ring a second time.
      const clientsList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const appVisible = clientsList.some(
        (client) => client.focused && client.visibilityState === 'visible'
      );
      if (appVisible) return;
      await self.registration.showNotification(title, options);
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const linkTab = data.linkTab || null;
  const target = data.url || '/';

  event.waitUntil(
    (async () => {
      const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of allClients) {
        if (linkTab) {
          try {
            client.postMessage({ type: 'NEPEFY_PUSH_CLICK', linkTab: linkTab });
          } catch (err) {
            /* ignore postMessage failures */
          }
        }
        if ('focus' in client) {
          return client.focus();
        }
      }
      const opened = await self.clients.openWindow(target);
      if (opened && linkTab) {
        try {
          opened.postMessage({ type: 'NEPEFY_PUSH_CLICK', linkTab: linkTab });
        } catch (err) {
          /* ignore postMessage failures */
        }
      }
      return opened;
    })()
  );
});
