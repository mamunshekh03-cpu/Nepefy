import { useEffect, useState } from 'react';

export interface ApkReleaseMeta {
  versionName?: string;
  versionCode?: number;
  sizeBytes?: number;
  sha256?: string;
  builtAt?: string;
}

const versionParts = (value?: string): number[] =>
  String(value || '')
    .trim()
    .split('.')
    .map((part) => Number.parseInt(part.replace(/[^0-9]/g, ''), 10) || 0);

/** Returns > 0 when a is newer than b, < 0 when older, 0 when equal. */
export function compareApkVersions(a?: string, b?: string): number {
  const left = versionParts(a);
  const right = versionParts(b);
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    const diff = (left[i] || 0) - (right[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Advertise the APK that is actually deployed in public/downloads even when
 * the admin-editable android_apk_version setting lags behind.
 */
export function resolveApkVersion(
  configured?: string,
  release?: ApkReleaseMeta | null
): string {
  const current = String(configured || '').trim();
  const shipped = String(release?.versionName || '').trim();
  if (!shipped) return current;
  if (!current) return shipped;
  return compareApkVersions(shipped, current) > 0 ? shipped : current;
}

/** Reads the metadata written next to the APK by android-apk/build-apk.ps1. */
export function useApkRelease(): ApkReleaseMeta | null {
  const [release, setRelease] = useState<ApkReleaseMeta | null>(null);
  useEffect(() => {
    let active = true;
    fetch('/downloads/nepefy-apk.json', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data && typeof data === 'object') setRelease(data as ApkReleaseMeta);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  return release;
}
