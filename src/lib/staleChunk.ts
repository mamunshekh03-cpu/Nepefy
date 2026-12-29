/**
 * Deploys replace every hashed chunk under /assets. A tab that is still running
 * the previous build then lazy-loads a chunk that no longer exists and dies with
 * "Failed to fetch dynamically imported module".
 *
 * These helpers let the app recover by reloading once onto the new build,
 * while a sessionStorage timestamp prevents a reload loop if the asset is
 * genuinely unavailable.
 */
const RELOAD_GUARD_KEY = 'nepefy:stale-chunk-reload-at';
const RELOAD_GUARD_WINDOW_MS = 20_000;

export function isStaleChunkError(message: string | undefined | null): boolean {
  const text = String(message || '').toLowerCase();
  return (
    text.includes('failed to fetch dynamically imported module') ||
    text.includes('error loading dynamically imported module') ||
    text.includes('importing a module script failed') ||
    text.includes('dynamically imported module')
  );
}

/** Reloads the page once per guard window. Returns false when a reload already happened recently. */
export function reloadOnceForStaleChunk(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const last = Number(window.sessionStorage.getItem(RELOAD_GUARD_KEY) || 0);
    if (Number.isFinite(last) && Date.now() - last < RELOAD_GUARD_WINDOW_MS) {
      return false;
    }
    window.sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
  } catch {
    // sessionStorage blocked (private mode / WebView): reload anyway.
  }

  // A stale service worker may have cached an HTML fallback response for a JS
  // chunk; plain reload would keep hitting it forever. Clear SW + caches first.
  const tasks: Promise<unknown>[] = [];
  try {
    if ('serviceWorker' in navigator) {
      tasks.push(
        navigator.serviceWorker
          .getRegistrations()
          .then((regs) => Promise.all(regs.map((reg) => reg.unregister())))
          .catch(() => undefined)
      );
    }
  } catch {
    /* ignore */
  }
  try {
    if ('caches' in window) {
      tasks.push(
        caches
          .keys()
          .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
          .catch(() => undefined)
      );
    }
  } catch {
    /* ignore */
  }

  const reload = () => window.location.reload();
  window.setTimeout(reload, 1500);
  Promise.allSettled(tasks).then(reload, reload);
  return true;
}
