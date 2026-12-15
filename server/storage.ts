import crypto from 'crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedClient: SupabaseClient | null = null;
let bucketEnsured = false;

function getStorageConfig() {
  const url = process.env.SUPABASE_URL?.trim() || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  const bucket = process.env.SUPABASE_STORAGE_BUCKET?.trim() || 'nepefy-uploads';
  return { url, serviceKey, bucket };
}

function getSupabaseAdminClient(): SupabaseClient | null {
  const { url, serviceKey } = getStorageConfig();
  if (!url || !serviceKey) return null;
  if (!cachedClient) {
    cachedClient = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return cachedClient;
}

export function isSupabaseStorageConfigured(): boolean {
  const { url, serviceKey } = getStorageConfig();
  return Boolean(url && serviceKey);
}

async function ensureBucketExists(client: SupabaseClient, bucket: string): Promise<void> {
  if (bucketEnsured) return;
  try {
    const { data: buckets } = await client.storage.listBuckets();
    const existing = buckets?.find((b: { name: string }) => b.name === bucket);
    if (!existing) {
      await client.storage.createBucket(bucket, {
        public: false,
        fileSizeLimit: 10 * 1024 * 1024,
        allowedMimeTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
      });
    } else if ((existing as { public?: boolean }).public) {
      // KYC documents, deposit proofs and chat receipts must never be world
      // readable: flip an already-public bucket to private.
      await client.storage.updateBucket(bucket, { public: false });
    }
    bucketEnsured = true;
  } catch {
    // Non-fatal if bucket already exists or restricted by policy
  }
}

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

/**
 * Uploads a base64 data URL image to the private Supabase Storage bucket and
 * returns its stable object URL. The bucket is private, so API responses rewrite
 * that URL to a short-lived signed URL (see signStoredAssetsDeep).
 * Gracefully returns the input string unchanged if it is already an HTTP(S) URL or if
 * Supabase Storage credentials are not configured.
 */
export async function uploadImageAsset(
  dataOrUrl: string,
  folder: 'kyc' | 'deposits' | 'p2p' | 'support' | 'avatars',
  ownerId: string
): Promise<string> {
  const trimmed = String(dataOrUrl || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;

  const client = getSupabaseAdminClient();
  if (!client) return trimmed;

  const match = trimmed.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,(.+)$/is);
  if (!match) return trimmed;

  const mime = match[1].toLowerCase();
  const base64Payload = match[2];
  const ext = MIME_TO_EXT[mime];
  if (!ext) return trimmed;
  const buffer = Buffer.from(base64Payload, 'base64');
  if (!buffer.length) return trimmed;

  const { bucket } = getStorageConfig();
  await ensureBucketExists(client, bucket);

  const safeOwner = ownerId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'user';
  const objectPath = `${folder}/${safeOwner}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;

  const { error } = await client.storage.from(bucket).upload(objectPath, buffer, {
    contentType: mime,
    upsert: false,
  });

  if (error) {
    console.warn('[storage] Supabase upload fallback to inline payload:', error.message);
    return trimmed;
  }

  const { data } = client.storage.from(bucket).getPublicUrl(objectPath);
  return data?.publicUrl || trimmed;
}

// Signed URLs for private-bucket objects. Long enough that a browsing session
// keeps working, short enough that a leaked link expires on its own.
const SIGNED_URL_TTL_SECONDS = 24 * 60 * 60;
const signedUrlCache = new Map<string, { url: string; expiresAt: number }>();

const PUBLIC_OBJECT_MARKER = '/storage/v1/object/public/';

function extractStorageObjectRef(value: string): { bucket: string; objectPath: string } | null {
  const { url } = getStorageConfig();
  if (!url) return null;
  const markerIndex = value.indexOf(PUBLIC_OBJECT_MARKER);
  if (markerIndex === -1) return null;
  try {
    if (new URL(value).hostname.toLowerCase() !== new URL(url).hostname.toLowerCase()) return null;
  } catch {
    return null;
  }
  const rest = value.slice(markerIndex + PUBLIC_OBJECT_MARKER.length).split('?')[0];
  const slash = rest.indexOf('/');
  if (slash === -1) return null;
  const bucket = decodeURIComponent(rest.slice(0, slash));
  const objectPath = decodeURIComponent(rest.slice(slash + 1));
  if (!bucket || !objectPath) return null;
  return { bucket, objectPath };
}

async function signStoredAsset(value: string): Promise<string> {
  const ref = extractStorageObjectRef(value);
  if (!ref) return value;
  const key = `${ref.bucket}/${ref.objectPath}`;
  const cached = signedUrlCache.get(key);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.url;
  const client = getSupabaseAdminClient();
  if (!client) return value;
  const { data, error } = await client.storage
    .from(ref.bucket)
    .createSignedUrl(ref.objectPath, SIGNED_URL_TTL_SECONDS);
  if (error || !data?.signedUrl) return value;
  if (signedUrlCache.size > 5000) signedUrlCache.clear();
  signedUrlCache.set(key, {
    url: data.signedUrl,
    expiresAt: Date.now() + SIGNED_URL_TTL_SECONDS * 1000,
  });
  return data.signedUrl;
}

/**
 * Walks an API response payload and replaces every stored bucket object URL
 * with a short-lived signed URL. Non-plain objects (Date, Buffer, ...) are left
 * untouched so JSON serialization behaves exactly as before.
 */
export async function signStoredAssetsDeep<T>(payload: T): Promise<T> {
  if (!isSupabaseStorageConfigured()) return payload;
  const pending = new Map<string, Promise<string>>();
  const walked = new WeakMap<object, Promise<unknown>>();
  const walk = async (value: unknown): Promise<unknown> => {
    if (typeof value === 'string') {
      if (!value.includes(PUBLIC_OBJECT_MARKER)) return value;
      if (!pending.has(value)) pending.set(value, signStoredAsset(value));
      return pending.get(value)!;
    }
    if (Array.isArray(value)) {
      if (walked.has(value)) return walked.get(value)!;
      const result = Promise.all(value.map(walk));
      walked.set(value, result);
      return result;
    }
    if (value && typeof value === 'object') {
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) return value;
      if (walked.has(value)) return walked.get(value)!;
      const result = (async () => {
        const entries = await Promise.all(
          Object.entries(value as Record<string, unknown>).map(
            async ([key, val]) => [key, await walk(val)] as const
          )
        );
        return Object.fromEntries(entries);
      })();
      walked.set(value, result);
      return result;
    }
    return value;
  };
  return (await walk(payload)) as T;
}

/** Creates the bucket as private (or flips an existing public one to private). */
export async function ensureStorageBucketPrivate(): Promise<void> {
  const client = getSupabaseAdminClient();
  if (!client) return;
  const { bucket } = getStorageConfig();
  await ensureBucketExists(client, bucket);
}
