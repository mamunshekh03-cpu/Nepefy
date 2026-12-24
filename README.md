# Nepefy Exchange

Full-stack USDT exchange platform: real-time spot trading, dual-wallet staking, P2P escrow, presale ticket lots, quarterly jackpot draws, KYC, support desk, and an administrative treasury ledger.

- **Frontend:** React 19 + TypeScript + Vite 8 + Tailwind CSS, installable PWA
- **Backend:** Cloudflare Workers (Express-compatible fetch handler + Durable Object WebSocket hub)
- **Database:** PostgreSQL (Supabase) in production, SQLite only for local development
- **Market data:** live 24h tickers + klines + order books with Bybit/OKX/Coinbase failover

There is no seeded demo data. Accounts, balances, trades, tickets, and lottery draws are produced only by real user activity.

---

## Requirements

| Item | Notes |
| --- | --- |
| Node.js | 20 or newer (22 LTS recommended) |
| PostgreSQL | Production requires a reachable PostgreSQL instance (Supabase pooler works) |
| Email provider | Resend API key **or** Gmail/SMTP credentials — required for signup and password reset |
| Object storage | Optional Supabase Storage bucket for KYC docs, deposit proofs, P2P receipts, avatars |

---

## Local development

```bash
npm install
cp .env.example .env      # fill in DATABASE_URL, JWT_SECRET, SMTP/RESEND
npm run dev               # http://localhost:3000
```

Local development tips:

- Leaving `DATABASE_URL` empty uses `data/nepefy.db` (SQLite). The dev server starts on port **3000** regardless of `PORT`.
- When no email provider is configured, signup/password-reset responses include `verificationCodePreview` so you can complete the flow locally.
- If the Binance stream is unreachable, prices in **development** drift with a small random walk so the UI stays animated.

Useful commands:

```bash
npm run lint        # TypeScript type-check (tsc --noEmit)
npm test            # unit tests (financial, investment and P2P bonus math)
```

---

## Production deployment (Cloudflare Workers)

Production runs on Cloudflare Workers at **https://nepefy.mamunshekh03.workers.dev**.

- **Automatic deploy:** pushing to `main` triggers `.github/workflows/deploy-cloudflare.yml`, which runs type-check + tests, builds the client and Worker, and runs `wrangler deploy`.
- **Manual deploy:** `npm run deploy:cf` (requires `wrangler login` or `CLOUDFLARE_API_TOKEN` with Workers Scripts edit permission).
- **Required GitHub secret:** `CLOUDFLARE_API_TOKEN` (the account ID is set in the workflow).

Worker bindings live in `wrangler.jsonc`: static assets (`dist/` → `ASSETS`), `HYPERDRIVE` (PostgreSQL pooler), the `REALTIME_HUB` Durable Object for `/ws`, and the `* * * * *` cron trigger that refreshes market data.

### 1. Environment (Worker secrets)

Production boots are **fail-closed**. Configure secrets with `npx wrangler secret put <NAME>`:

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes | PostgreSQL connection string (Supabase pooler) |
| `JWT_SECRET` | yes | ≥ 32 random characters. Generate: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `RESEND_API_KEY` | one of | Resend API delivery (needs a verified sender domain) |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` | one of | SMTP delivery (Gmail: 16-char App Password, port 465 or 587) |
| `EMAIL_FROM` | no | Sender header, defaults to `Nepefy <no-reply@nepefy.app>` |
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_STORAGE_BUCKET` | optional | Uploads; without it images are stored inline as data URLs |
| `APP_URL` | yes | Public Worker URL |
| `NODE_ENV` | yes | `production` |

Never commit `.env`. Local development can keep using `.env`; production values are stored as encrypted Worker secrets.

### 2. Build and check

```bash
npm ci
npx tsc --noEmit
npm test
npm run build          # dist/ (client) + dist-worker/index.js (Worker bundle)
```

`npm run build` runs `build:client` (Vite) and `build:worker` (esbuild + build-version fingerprint written to `worker/build-version.ts`).

### 3. Health check

`GET /api/health` returns `{ status: "ok", database, marketsCount, wsClients, uptime }`.

Static assets are served from `public/_headers` rules: hashed `/assets/*` are immutable, while `/`, `index.html`, `sw.js`, and the manifest are `no-cache`. Security headers (HSTS, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, COOP) are applied to static responses.

WebSocket clients connect to `wss://<worker-host>/ws`; the Durable Object sends an initial `MARKET_SNAPSHOT` on connect.

---

## Market data behavior

- Prices are pulled from Binance (24h snapshot on boot, live `miniTicker` stream afterwards, klines on demand).
- Admin-directed price targets are applied by the market engine.
- The random-walk drift used for offline demos is gated behind `NODE_ENV !== 'production'`: **in production prices freeze when the upstream feed is unavailable** rather than inventing movement.
- The trading terminal, market board, and homepage ticker render only real feed data; when the feed is not yet connected they show a “connecting” state instead of placeholder prices.

---

## Project layout

```
server.ts              Express app, REST API, WebSocket gateway, market loops
server/db.ts           Async SQLite/PostgreSQL adapter, schema + migrations, bootstrap
server/marketEngine.ts Binance sync, price history, order book, trade ticks
server/auth.ts         JWT sessions, requireAuth / requireAdmin
server/email.ts        Resend / SMTP OTP delivery
server/storage.ts      Supabase Storage uploads
server/totp.ts         RFC 6238 TOTP for 2FA
server/financialMath.ts Pure financial calculations (+ unit tests)
src/                   React application
worker/                Cloudflare Worker entry, Durable Object hub, build version
scripts/build-worker.mjs Worker bundle + build-version generator
.github/workflows/     GitHub Actions auto-deploy to Cloudflare Workers
```

## Operational notes

- `GET /api/health` is safe for load balancer probes; a `503` means the database is unreachable.
- Ledger writes (`wallets_ledger`) are append-only and tied to balance mutations inside transactions — never edit balances directly in the database.
- Graceful shutdown closes the DB pool on `SIGTERM`/`SIGINT`.
- Maintenance mode and fee/settings values are managed from the Admin console and persisted in `platform_settings`.