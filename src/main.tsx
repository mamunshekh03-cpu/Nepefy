import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import {reloadOnceForStaleChunk} from './lib/staleChunk';
import './index.css';

// After a deploy the previous build's hashed chunks are gone. If the running
// page still lazy-loads one (React.lazy route), Vite emits this event — reload
// once onto the new build instead of showing a broken screen.
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', () => {
    reloadOnceForStaleChunk();
  });
}

// Reveal Material Symbols only once the icon font is ready so the raw ligature
// words never flash at text size while a page loads.
function revealIconFont() {
  document.documentElement.classList.add('icon-font-ready');
}
if (typeof document !== 'undefined') {
  const fontSet = document.fonts;
  if (fontSet?.load) {
    let timeoutId: number | undefined;
    const timeout = new Promise<void>((resolve) => {
      timeoutId = window.setTimeout(resolve, 2500);
    });
    Promise.race([
      fontSet.load('24px "Material Symbols Outlined"').then(() => undefined),
      timeout,
    ])
      .then(revealIconFont)
      .catch(revealIconFont)
      .finally(() => {
        if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      });
  } else {
    revealIconFont();
  }
}

const isNativeAndroidShell =
  typeof window !== 'undefined' &&
  (Boolean((window as Window & { NepefyAndroid?: unknown }).NepefyAndroid) ||
    (typeof navigator !== 'undefined' && /NepefyAndroid\//.test(navigator.userAgent || '')));

const clearServiceWorkerAndCaches = () => {
  if (typeof window === 'undefined') return;
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => Promise.all(registrations.map((r) => r.unregister())))
      .catch(() => {});
  }
  if ('caches' in window) {
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
      .catch(() => {});
  }
};

if (import.meta.env.PROD && !isNativeAndroidShell) {
  // Registering the worker immediately made it download the cached shell while
  // the app's own JS/CSS was still in flight, which on mobile data roughly
  // doubled the time to an interactive screen. Wait until the page has loaded
  // and the browser is idle instead.
  const startServiceWorker = () => {
    registerSW({
      immediate: true,
      // Long-lived tabs (trading screens stay open for hours) would otherwise
      // keep the old bundle until the browser happens to re-check the service
      // worker. Poll instead, and re-check whenever the tab becomes visible.
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        const checkForNewBuild = () => {
          registration.update().catch(() => {});
        };
        window.setInterval(checkForNewBuild, 60 * 1000);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') checkForNewBuild();
        });
      },
    });
  };
  const scheduleServiceWorker = () => {
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
      .requestIdleCallback;
    if (typeof idle === 'function') idle(startServiceWorker, { timeout: 4000 });
    else window.setTimeout(startServiceWorker, 2500);
  };
  if (document.readyState === 'complete') scheduleServiceWorker();
  else window.addEventListener('load', scheduleServiceWorker, { once: true });

  // A new service worker claims this page after an update. Reload once so the
  // freshly precached HTML/CSS is used instead of the previous build.
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || refreshing) return;
      refreshing = true;
      window.location.reload();
    });
  }
} else {
  // In development and inside the Android APK WebView shell (which manages its
  // own cache and auto-reloads via /api/public/app-version), never keep a PWA
  // service worker active — stale SW shells cause blank screens after updates.
  clearServiceWorkerAndCaches();
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
