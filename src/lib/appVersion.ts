/**
 * App shell version helpers.
 *
 * The installed Android app exposes NepefyAndroid.getAppVersion() via the JS
 * bridge and also appends "NepefyAndroid/<version>" to the WebView user agent.
 * The browser/PWA builds have no installable version, so callers show "Web".
 */

interface AndroidBridge {
  getAppVersion?: () => string;
  getAppVersionCode?: () => number;
  checkForUpdate?: () => void;
}

function getBridge(): AndroidBridge | null {
  try {
    if (typeof window === 'undefined') return null;
    return (window as unknown as { NepefyAndroid?: AndroidBridge }).NepefyAndroid || null;
  } catch {
    return null;
  }
}

export function isInstalledAndroidApp(): boolean {
  if (getBridge()) return true;
  return typeof navigator !== 'undefined' && /NepefyAndroid/i.test(navigator.userAgent || '');
}

/** Installed Android APK version (e.g. "2.9.3"), or null outside the app shell. */
export function getInstalledAppVersion(): string | null {
  const bridge = getBridge();
  try {
    const fromBridge = bridge?.getAppVersion?.();
    if (typeof fromBridge === 'string' && fromBridge.trim()) return fromBridge.trim();
  } catch {
    /* fall through to user agent */
  }
  if (typeof navigator !== 'undefined') {
    const match = (navigator.userAgent || '').match(/NepefyAndroid\/([0-9A-Za-z._-]+)/i);
    if (match?.[1]) return match[1];
  }
  return null;
}

/** Human-readable label for where the app is running. */
export function getAppVersionLabel(): string {
  const installed = getInstalledAppVersion();
  if (installed) return `v${installed}`;
  return 'Web';
}

/** Semantic-ish version comparison: returns >0 when a is newer than b. */
export function compareAppVersions(a: string, b: string): number {
  const pa = String(a || '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Ask the Android shell to run its native update check (shows the Update
 * dialog when the server advertises a newer APK). Returns false on the web.
 */
export function triggerNativeUpdateCheck(): boolean {
  const bridge = getBridge();
  if (bridge && typeof bridge.checkForUpdate === 'function') {
    try {
      bridge.checkForUpdate();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

/** True when the server advertises a newer APK than the installed one. */
export function hasNewerAppVersion(installed: string | null, latest: string | null | undefined): boolean {
  if (!installed || !latest) return false;
  return compareAppVersions(latest, installed) > 0;
}
