import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import './index.css';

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

if (import.meta.env.PROD) {
  registerSW({immediate: true});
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
} else if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((registrations) => Promise.all(registrations.map((r) => r.unregister())))
    .catch(() => {});
  if ('caches' in window) {
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
      .catch(() => {});
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
