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
  window.location.reload();
  return true;
}
