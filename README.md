# ⚡ ElectroHub
**Portfolio:** [gautamo1.github.io](https://gautamo1.github.io) — case studies, architecture diagrams and verification notes.

A modern electronics **discovery & comparison** website — browse smartphones, laptops, gaming
consoles, tablets, audio gear and more; filter, search and compare up to four devices side by side.

**Stack:** React 18 · React Router 7 · Vite 8 · Tailwind CSS 3 · Express 4 · PostgreSQL · Node.js ≥ 22.12

![ElectroHub home page](docs/screenshots/home.png)
![ElectroHub device listing](docs/screenshots/devices.png)

<sub>Screenshots captured locally from the production build served by Express, using the seeded demo database.</sub>

## Features

- 🔎 **Autocomplete search** across names, brands, categories, descriptions and chipsets
- 🗂 **11 categories** with live counts and price ranges (34 seeded demo devices)
- 🎛 **Filters** (category / brand / price) + sorting — all synced to the URL
- ⚖️ **Compare up to 4 devices** (persisted in `localStorage`), best price/rating highlighted
- 📄 Rich device pages: specs table, pros/cons, related devices
- 🌗 Dark / light mode · responsive · ARIA labels, keyboard navigation and reduced-motion support
- ✉️ Contact form persisted to PostgreSQL with server-side validation

## Project structure

```
├── client/                  React + Vite + Tailwind frontend
│   ├── public/theme-init.js Pre-paint theme bootstrap (external, CSP-safe)
│   └── src/
│       ├── components/      Navbar, DeviceCard, SearchBar, CompareTable, …
│       ├── context/         Theme, Toast, Compare providers
│       ├── layouts/         MainLayout
│       ├── pages/           Home, Devices, DeviceDetails, Compare, Categories, About, Contact, 404
│       └── services/api.js  REST API client (relative /api paths)
├── server/                  Express REST API
│   ├── config/db.js         pg pool (TLS verification for remote hosts)
│   ├── config/security.js   trust-proxy / CORS allowlist / CSP / TLS helpers
│   ├── db/                  schema.sql · seed-data.js · init.js (idempotent)
│   ├── models/ controllers/ routes/ middleware/
│   ├── test/                node:test unit + PostgreSQL API integration tests
│   └── server.js            Serves /api + the built client (single service)
├── docs/screenshots/        Verified UI screenshots
├── .github/workflows/ci.yml Backend tests (Postgres service) + frontend build/audit
└── render.yaml              Render Blueprint (web service + free Postgres)
```

## API

| Method | Endpoint | Description |
|---|---|---|
| GET  | `/api/health` | `{ "status": "ok" }` when API + DB are healthy (503 otherwise) |
| GET  | `/api/devices` | List — `q, category, brand, minPrice, maxPrice, sort, page, limit` |
| GET  | `/api/devices/:id` | Device + specifications + related |
| GET  | `/api/devices/brands` | Brand facet list |
| GET  | `/api/devices/category/:category` | By category slug (e.g. `gaming-consoles`) |
| GET  | `/api/categories` | Category aggregates |
| GET  | `/api/search?q=` | Lightweight search / autocomplete |
| POST | `/api/contact` | Store a message (validated, JSON body ≤ 100 kB) |

Sorts: `newest` (default), `price_asc`, `price_desc`, `rating`. Pagination: `page` (default 1),
`limit` (default 9, capped at 48). Unknown `/api/*` routes return JSON `404`.

## Security model

- **Trusted proxy:** `TRUST_PROXY` is **unset (no proxy trusted) by default**. Set a hop count
  (e.g. `1` on Render) or a comma-separated list of proxy IPs/subnets. Blanket `true` is rejected,
  so clients cannot spoof `X-Forwarded-For`.
- **CORS allowlist:** `CORS_ORIGINS` is a comma-separated list of exact origins. When unset,
  production allows same-origin only (no CORS headers) and development allows the local Vite
  origins (`http://localhost:5173`, `http://127.0.0.1:5173`). `*` is rejected.
- **Helmet with Content-Security-Policy enabled:** `default-src 'self'`, `script-src 'self'`
  (no inline scripts), `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`,
  `form-action 'self'`, `connect-src 'self'`; `style-src` additionally allows inline style
  attributes used by React artwork. The theme bootstrap is an external same-origin file
  (`/theme-init.js`). `upgrade-insecure-requests` is enabled only in production.
- **Database TLS:** loopback hosts connect without TLS; remote hosts use TLS with certificate
  verification ON (`rejectUnauthorized: true`). Supply a private CA via `DATABASE_SSL_CA`
  (PEM text or path) or `DATABASE_SSL_CA_FILE`. The previous `rejectUnauthorized: false` has been
  removed.
- **Input handling:** all SQL uses parameterized queries; contact payloads are type-, length- and
  format-checked server-side; JSON bodies are limited to 100 kB; sort fields map through an
  allowlist; pagination is clamped.
- **Secrets:** `.env` is gitignored; `.env.example` documents variables without credentials.

### Known limitations

- `/api/contact` is unauthenticated and has **no rate limiting or CAPTCHA** — add a gateway/edge
  rate limit before promoting the demo widely.
- The API is read-only public data plus the contact form; there are no user accounts or admin
  endpoints.
- A custom frontend running on another origin must be added to `CORS_ORIGINS` explicitly.
- `npm audit` is clean at the time of remediation; re-run it in CI (a scheduled audit is advised).

## Local development

Requirements: **Node ≥ 22.12** (Vite 8), PostgreSQL ≥ 13 running locally.

```bash
# 1. Install everything (root postinstall installs server/ and client/)
npm install

# 2. Configure the environment
cp .env.example .env       # then set DATABASE_URL to your local credentials
# e.g. postgresql://postgres@localhost:5432/electrohub
# (create the DB once: createdb electrohub, or CREATE DATABASE electrohub;)

# 3. Create schema + seed data (also runs automatically on server boot)
npm run db:init

# 4. Run API (:5000) and Vite dev server (:5173, /api proxied) together
npm run dev
```

## Production build

```bash
npm run build              # builds client/dist (Vite 8)
npm start                  # Express serves API + client/dist on one port
```

If `client/dist` is missing, Express still starts and serves the API plus a JSON index at `/`.

## Testing

The backend tests use Node's built-in test runner (no extra dependencies) and a **real
PostgreSQL database**. Set `TEST_DATABASE_URL` to a disposable database - the suite creates the
schema/seeds via `initDatabase()` and cleans up the contact rows it inserts. As a safeguard,
the API integration suite refuses to run unless the database name includes a test marker
such as `_test` (for example `electrohub_test`).

```bash
# Unit tests only (no database required): 12 tests
npm run test:unit

# Full suite: 12 unit + 17 API integration = 29 tests
TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:5432/electrohub_test npm test
# PowerShell: $env:TEST_DATABASE_URL="postgresql://..."; npm test
```

Verified in the remediation environment (Node 24, PostgreSQL 18, disposable DB):

| Check | Result |
|---|---|
| `npm run test:unit --prefix server` | 12 passed, 0 failed |
| `npm test --prefix server` (with `TEST_DATABASE_URL`) | 29 passed, 0 failed |
| `npm run build --prefix client` | passed (Vite 8.4.5) |
| `npm audit --prefix server` | 0 vulnerabilities |
| `npm audit --prefix client` (incl. build tooling) | 0 vulnerabilities |
| Headless Chrome smoke test of `/` and `/devices` | SPA rendered (search bar, categories, device cards / 18 device links); no CSP violations in console |

The API tests cover health, security headers/CSP, CORS allowlist + preflight, pagination/filter/
sort/search/category logic, contact validation/normalization/persistence, oversized bodies,
JSON 404s, and SPA serving with a strict CSP (when `client/dist` exists). Integration tests that
need Postgres fail fast with a clear message when `TEST_DATABASE_URL` is unset. There are still
**no automated frontend unit tests** — the frontend is covered by the production build, audit
and a manual headless-Chrome smoke check.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `5000` | HTTP port |
| `NODE_ENV` | `development` | `production` enables `upgrade-insecure-requests` CSP and hides 5xx error details |
| `DATABASE_URL` | local `electrohub` URL | PostgreSQL connection string |
| `SKIP_DB_INIT` | unset | `true` skips schema/seed on boot |
| `TRUST_PROXY` | unset (false) | Hop count (`1`) or proxy IP/CIDR list; `true` rejected |
| `CORS_ORIGINS` | dev: localhost:5173; prod: none | Comma-separated exact allowed origins |
| `DATABASE_SSL_CA` / `DATABASE_SSL_CA_FILE` | unset | Custom CA cert (PEM text/path) for remote DB TLS |
| `PG_POOL_MAX` | `10` | pg pool size |

## Deploy to Render (single web service)

The included **Blueprint** creates one web service + a free PostgreSQL database.

1. Push this repo to GitHub.
2. On Render: **New → Blueprint**, pick the repo.
3. Deploy. `DATABASE_URL` is injected automatically from the Blueprint database.
4. Verify `https://<your-app>.onrender.com/api/health` → `{"status":"ok"}`.

`render.yaml` pins `NODE_VERSION=22.12.0` (required by Vite 8) and sets `TRUST_PROXY=1` (one
Render proxy). Manual setup: build command
`npm install --omit=dev --prefix server && npm ci --prefix client && npm run build --prefix client`,
start command `npm start --prefix server`, health check `/api/health`, `NODE_ENV=production`.
Remote DB connections verify TLS certificates; if your provider uses a private CA, provide it via
`DATABASE_SSL_CA`/`DATABASE_SSL_CA_FILE`. See [DEPLOYMENT.md](DEPLOYMENT.md) for operational notes
(including the Render-specific TLS/connection-string caveats). The live Render deployment was
**not** re-verified during remediation.

## Disclaimer

Portfolio demo. Product names belong to their respective owners; prices, ratings and some
specifications are **fictional demo values**. Device visuals are pure CSS — no product
photography is bundled.
