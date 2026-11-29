# Nepefy Exchange

Full-stack USDT exchange platform: real-time spot trading, dual-wallet staking, P2P escrow, presale ticket lots, quarterly jackpot draws, KYC, support desk, and an administrative treasury ledger.

- **Frontend:** React 19 + TypeScript + Vite 8 + Tailwind CSS, installable PWA
- **Backend:** Express 4 + `ws` (single process, single port)
- **Database:** PostgreSQL (Supabase) in production, SQLite only for local development
- **Market data:** live Binance 24h snapshot + `miniTicker` WebSocket stream + klines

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
npm test            # financial math unit tests
```

---

## Production deployment

### 1. Environment

Production boots are **fail-closed**. The server refuses to start when:

- `JWT_SECRET` is missing or shorter than 32 characters
- `DATABASE_URL` is missing (the SQLite fallback is disabled)
- PostgreSQL is unreachable
- No email provider is configured
- `ALLOW_OTP_PREVIEW=true` (it would leak OTP codes in API responses)

| Variable | Required | Purpose |
| --- | --- | --- |
| `NODE_ENV` | yes | Must be `production` |
| `PORT` | no | Listen port (default `3000`) |
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `JWT_SECRET` | yes | ≥ 32 random characters. Generate: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `RESEND_API_KEY` | one of | Resend API delivery (needs a verified sender domain) |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` | one of | SMTP delivery (Gmail: 16-char App Password, port 465 or 587) |
| `GMAIL_USER` / `GMAIL_APP_PASSWORD` | optional | Shorthand aliases for Gmail SMTP |
| `EMAIL_FROM` | no | Sender header, defaults to `Nepefy <no-reply@nepefy.app>` |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_STORAGE_BUCKET` | optional | Uploads; without it images are stored inline as data URLs |
| `INITIAL_ADMIN_EMAIL` / `INITIAL_ADMIN_PASSWORD` | no | Creates the first admin on an empty database |
| `ANDROID_APK_URL` | no | Remote APK download URL (or drop the file at `public/downloads/nepefy.apk`) |

Never commit `.env`. Use your host's secret manager.

### 2. Build

```bash
npm ci                 # dev dependencies are needed for the build step
npm run build          # dist/ (client) + dist-server/server.js (bundled Express server)
npm start              # boots NODE_ENV=production on $PORT
```

`npm run build` runs `build:client` (Vite) and `build:server` (esbuild bundle, node20 target, node_modules kept external).

### 3. Run

```bash
NODE_ENV=production PORT=3000 node scripts/start-prod.mjs
```

`scripts/start-prod.mjs` sets `NODE_ENV=production`, verifies that `dist/index.html` and `dist-server/server.js` exist, then starts the server. Static assets are served from `dist/` with immutable caching for hashed assets and `no-cache` for `index.html` and the service worker.

Health check: `GET /api/health` returns `{ status: "ok", database, marketsCount, wsClients, uptime }`.

### 4. Docker

```bash
docker build -t nepefy-exchange .
docker run -p 3000:3000 --env-file .env nepefy-exchange
```

The image runs a two-stage build (client + server) and keeps only production dependencies at runtime. `data/` is declared as a volume for the optional local SQLite file.

### 5. Reverse proxy

Terminate TLS in front of the app (Nginx, Caddy, Cloudflare, or your PaaS load balancer). The server already sets `trust proxy`, HSTS, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, and `Cache-Control: no-store` on `/api`.

WebSocket clients connect to `/ws` on the same origin — make sure the proxy forwards `Upgrade`/`Connection` headers.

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
scripts/start-prod.mjs Production entrypoint
```

## Operational notes

- `GET /api/health` is safe for load balancer probes; a `503` means the database is unreachable.
- Ledger writes (`wallets_ledger`) are append-only and tied to balance mutations inside transactions — never edit balances directly in the database.
- Graceful shutdown closes the DB pool on `SIGTERM`/`SIGINT`.
- Maintenance mode and fee/settings values are managed from the Admin console and persisted in `platform_settings`.