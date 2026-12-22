import './prelude.ts';

import { httpServerHandler } from 'cloudflare:node';
import { DurableObject } from 'cloudflare:workers';
import { runWithWorkerDb } from '../server/db.ts';
import { verifyToken } from '../server/auth.ts';
import { getMarketSnapshot, refreshLiveQuotes } from '../server/marketEngine.ts';
import { createNepefyServer } from '../server.ts';
import { BUILD_VERSION } from './build-version.ts';

(globalThis as any).__NEPEFY_BUILD_VERSION__ = BUILD_VERSION;

export interface Env {
  ASSETS: Fetcher;
  REALTIME_HUB: DurableObjectNamespace<RealtimeHub>;
  HYPERDRIVE?: Hyperdrive;
  DATABASE_URL?: string;
  JWT_SECRET?: string;
  NODE_ENV?: string;
  APP_URL?: string;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_STORAGE_BUCKET?: string;
  RESEND_API_KEY?: string;
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  EMAIL_FROM?: string;
  ALLOW_OTP_PREVIEW?: string;
  ANDROID_APK_URL?: string;
  ANDROID_APK_VERSION?: string;
  INITIAL_ADMIN_EMAIL?: string;
  INITIAL_ADMIN_PASSWORD?: string;
}

const ENV_KEYS: (keyof Env)[] = [
  'DATABASE_URL',
  'JWT_SECRET',
  'NODE_ENV',
  'APP_URL',
  'SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_STORAGE_BUCKET',
  'RESEND_API_KEY',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASS',
  'EMAIL_FROM',
  'ALLOW_OTP_PREVIEW',
  'ANDROID_APK_URL',
  'ANDROID_APK_VERSION',
  'INITIAL_ADMIN_EMAIL',
  'INITIAL_ADMIN_PASSWORD',
];

function syncEnvToProcess(env: Env): void {
  const procEnv = (process as any).env || {};
  (process as any).env = procEnv;
  if (!procEnv.NODE_ENV) procEnv.NODE_ENV = 'production';
  if (!procEnv.APP_BUILD_VERSION) procEnv.APP_BUILD_VERSION = BUILD_VERSION;
  for (const key of ENV_KEYS) {
    const val = env[key];
    if (typeof val === 'string' && val.length > 0) {
      procEnv[key] = val;
    }
  }
}

function getDbConnectionString(env: Env): string {
  // DATABASE_URL direct connection (Hyperdrive bypassed — was timing out).
  return env.DATABASE_URL || (process as any).env?.DATABASE_URL || '';
}

// ---------------------------------------------------------------------------
// Durable Object: Real-Time WebSocket Hub (Hibernation API, Free-plan ready)
// ---------------------------------------------------------------------------

interface SocketAttachment {
  userId?: string;
  role?: string;
}

export class RealtimeHub extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    syncEnvToProcess(this.env);
    const url = new URL(request.url);

    // Internal push from Worker API routes / Cron
    if (url.pathname === '/internal/push' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as {
        target?: 'user' | 'admins' | 'all';
        userId?: string;
        payload?: unknown;
        raw?: string;
      };
      const raw = body.raw ?? JSON.stringify(body.payload ?? {});
      const sockets = this.ctx.getWebSockets();

      for (const ws of sockets) {
        const meta = (ws.deserializeAttachment() as SocketAttachment | null) || {};
        if (body.target === 'all') {
          try { ws.send(raw); } catch { /* ignore closed */ }
        } else if (body.target === 'admins' && meta.role === 'ADMIN') {
          try { ws.send(raw); } catch { /* ignore closed */ }
        } else if (body.target === 'user' && body.userId && meta.userId === body.userId) {
          try { ws.send(raw); } catch { /* ignore closed */ }
        }
      }
      return new Response(JSON.stringify({ ok: true }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // WebSocket upgrade (/ws?token=...)
    const upgrade = request.headers.get('Upgrade');
    if (upgrade?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    let attachment: SocketAttachment = {};
    const token = url.searchParams.get('token');
    if (token) {
      try {
        const decoded = verifyToken(token);
        attachment = { userId: decoded.userId, role: decoded.role };
      } catch {
        // Unauthenticated socket still receives public market updates
      }
    }

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(attachment);

    // Send the initial market snapshot right after the socket opens so the
    // client marks the live feed as connected instead of waiting for the next
    // cron broadcast.
    const dbUrl = getDbConnectionString(this.env);
    if (dbUrl) {
      this.ctx.waitUntil(
        (async () => {
          try {
            const pairs = await runWithWorkerDb(dbUrl, async () => {
              await refreshLiveQuotes();
              return getMarketSnapshot();
            });
            server.send(JSON.stringify({ type: 'MARKET_SNAPSHOT', pairs, timestamp: Date.now() }));
          } catch {
            // Snapshot is best-effort; the client also polls REST as a fallback.
          }
        })()
      );
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    syncEnvToProcess(this.env);
    try {
      const text = typeof message === 'string' ? message : new TextDecoder().decode(message);
      const msg = JSON.parse(text);
      if (msg?.type === 'AUTH' && typeof msg.token === 'string') {
        const decoded = verifyToken(msg.token);
        ws.serializeAttachment({ userId: decoded.userId, role: decoded.role } satisfies SocketAttachment);
      } else if (msg?.type === 'PING') {
        ws.send(JSON.stringify({ type: 'PONG', timestamp: Date.now() }));
      }
    } catch {
      // Ignore malformed client frames
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code, reason);
    } catch {
      // Ignore already-closed sockets
    }
  }

  async webSocketError(): Promise<void> {
    // Nothing to clean up; Hibernation runtime reclaims closed sockets.
  }
}

// ---------------------------------------------------------------------------
// Lazy Express bootstrap wrapped with cloudflare:node httpServerHandler
// ---------------------------------------------------------------------------

const EXPRESS_PORT = 8080;

let workerBootPromise: Promise<{
  handler: ExportedHandlerFetchHandler<Env>;
  jobs: {
    syncStakingDailyProfits: () => Promise<any>;
    processOverdueJackpotDraws: () => Promise<any>;
    expireStaleP2POrders: () => Promise<any>;
    processOpenLimitOrders: () => Promise<any>;
    checkPriceAlerts: () => Promise<any>;
    runWorkerMarketTick: () => Promise<any>;
  };
}> | null = null;

function dispatchHubPush(
  env: Env,
  ctx: ExecutionContext | undefined,
  body: { target: 'user' | 'admins' | 'all'; userId?: string; payload?: unknown; raw?: string }
): void {
  try {
    const id = env.REALTIME_HUB.idFromName('global');
    const stub = env.REALTIME_HUB.get(id);
    const p = stub.fetch('https://realtime.internal/internal/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => {});
    if (ctx) ctx.waitUntil(p);
  } catch {
    // Non-fatal real-time fanout error
  }
}

let activeEnvRef: Env | null = null;
let activeCtxRef: ExecutionContext | null = null;

async function ensureBooted() {
  if (!workerBootPromise) {
    workerBootPromise = (async () => {
      const serverObj = await createNepefyServer({
        serverless: true,
        pushToUser: (userId, payload) => {
          if (activeEnvRef) {
            dispatchHubPush(activeEnvRef, activeCtxRef || undefined, { target: 'user', userId, payload });
          }
        },
        pushToAdmins: (payload) => {
          if (activeEnvRef) {
            dispatchHubPush(activeEnvRef, activeCtxRef || undefined, { target: 'admins', payload });
          }
        },
        broadcastRaw: (raw) => {
          if (activeEnvRef) {
            dispatchHubPush(activeEnvRef, activeCtxRef || undefined, { target: 'all', raw });
          }
        },
      });
      if (!serverObj) {
        throw new Error('Failed to initialize Nepefy Express server in Worker mode');
      }
      serverObj.app.listen(EXPRESS_PORT);
      const nodeHandler = httpServerHandler({ port: EXPRESS_PORT });
      return {
        handler: nodeHandler.fetch.bind(nodeHandler) as ExportedHandlerFetchHandler<Env>,
        jobs: serverObj.jobs,
      };
    })();
  }
  return workerBootPromise;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    syncEnvToProcess(env);
    activeEnvRef = env;
    activeCtxRef = ctx;

    const url = new URL(request.url);

    // 1. WebSocket traffic -> Durable Object RealtimeHub
    if (url.pathname === '/ws') {
      const id = env.REALTIME_HUB.idFromName('global');
      const stub = env.REALTIME_HUB.get(id);
      return stub.fetch(request);
    }

    // 2. API traffic -> Express via cloudflare:node httpServerHandler + scoped pg.Client
    if (url.pathname.startsWith('/api/')) {
      const dbUrl = getDbConnectionString(env);
      if (!dbUrl) {
        return new Response(
          JSON.stringify({ error: 'Database binding (HYPERDRIVE or DATABASE_URL) is not configured.' }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const booted = await ensureBooted();
      return runWithWorkerDb(dbUrl, async () => {
        return booted.handler(request, env, ctx);
      });
    }

    // 3. Hashed assets must 404 when missing instead of falling back to
    // index.html (a stale client asking for a removed JS chunk would otherwise
    // receive HTML and fail with a dynamic-import error).
    if (url.pathname.startsWith('/assets/')) {
      const assetRes = await env.ASSETS.fetch(request);
      const contentType = assetRes.headers.get('content-type') || '';
      if (assetRes.ok && contentType.includes('text/html')) {
        return new Response('Asset not found', {
          status: 404,
          headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      }
      return assetRes;
    }

    // 4. Everything else -> Workers Static Assets (dist/ + SPA fallback)
    return env.ASSETS.fetch(request);
  },

  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    syncEnvToProcess(env);
    activeEnvRef = env;
    activeCtxRef = ctx;

    const dbUrl = getDbConnectionString(env);
    if (!dbUrl) return;

    const booted = await ensureBooted();
    ctx.waitUntil(
      runWithWorkerDb(dbUrl, async () => {
        await Promise.allSettled([
          booted.jobs.runWorkerMarketTick(),
          booted.jobs.processOpenLimitOrders(),
          booted.jobs.expireStaleP2POrders(),
          booted.jobs.processOverdueJackpotDraws(),
          booted.jobs.syncStakingDailyProfits(),
          booted.jobs.checkPriceAlerts(),
        ]);
      })
    );
  },
} satisfies ExportedHandler<Env>;
