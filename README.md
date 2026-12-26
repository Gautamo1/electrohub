# ElectroHub

**Portfolio:** [gautamo1.github.io](https://gautamo1.github.io) · **Screenshots:** [`docs/screenshots/`](docs/screenshots/) · **Deployment notes:** [`DEPLOYMENT.md`](DEPLOYMENT.md)

An electronics discovery and comparison site. Browse smartphones, laptops, gaming consoles, tablets and audio gear; filter and search; open device pages with specifications, pros and cons; and compare up to four devices side by side. The application is a React single-page client backed by an Express REST API over PostgreSQL, deployable as one service.

**The problem it addresses.** Choosing between dozens of similar devices means juggling spec sheets and prices. ElectroHub puts search, category browsing, filters and a comparison table in one place. From an engineering standpoint, it is a complete React + Express + PostgreSQL product used to practise the security and operations checklist a deployed API needs: exact-origin CORS, explicit proxy trust, a strict Content-Security-Policy, verified TLS to a remote database, parameterised SQL, and tests against a real PostgreSQL instance.

**What makes it technically interesting**

- One Express service serves the JSON API and the built SPA; the client uses relative `/api` paths so same-origin deployment needs no CORS configuration.
- Security configuration lives in testable helpers (`server/config/security.js`): CORS allowlist parsing, proxy trust, CSP and database TLS resolution.
- The Vite dev server and production build, database bootstrapping and seed data are scripted; `npm run db:init` is idempotent and also runs on server boot.
- Backend tests use Node's built-in test runner with a real PostgreSQL database for API integration tests, including a test-database guard.

## Features

- **Autocomplete search** across names, brands, categories, descriptions and chipsets.
- **11 categories** with live counts and price ranges, backed by 34 seeded demo devices.
- **Filters** (category, brand, price) and sorting, synced to the URL so views are shareable and back/forward works.
- **Compare up to 4 devices**, persisted in `localStorage`, with best price and rating highlighted.
- **Device pages** with a specifications table, pros and cons, and related devices.
- **Dark / light mode**, responsive layout, ARIA labels, keyboard navigation and reduced-motion support.
- **Contact form** persisted to PostgreSQL with server-side validation.

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser — React 18 SPA"]
    Pages["Pages: Home, Devices, DeviceDetails,<br/>Compare, Categories, About, Contact"]
    Ctx["Contexts: Theme, Compare, Toast"]
    APIClient["services/api.js<br/>relative /api paths"]
    Pages --> Ctx
    Pages --> APIClient
  end

  subgraph Server["Express 4 service"]
    MW["Helmet + CSP · CORS allowlist<br/>trust-proxy · JSON limit 100 kB"]
    Routes["routes → controllers → models"]
    Sec["config/security.js<br/>config/db.js TLS"]
    MW --> Routes --> Sec
  end

  DB[("PostgreSQL")]
  Static["client/dist<br/>built SPA"]
  APIClient -->|"REST /api/*"| MW
  Sec -->|"pg pool"| DB
  Server --> Static
```

### Request flow

1. The React client calls relative `/api/*` endpoints. In development Vite proxies `/api` to the Express server on port 5000; in production Express serves the built client from `client/dist`.
2. Express applies Helmet (including the Content-Security-Policy), CORS rules, JSON body parsing capped at 100 kB and the routes.
3. Controllers validate and normalise input; models use parameterised `pg` queries. Sort fields map through an allowlist, pagination is clamped, and `/api/contact` payloads are type-, length- and format-checked.
4. `GET /api/health` checks database connectivity and returns `{ "status": "ok" }` or `503`.
5. In production the same Express process serves `client/dist`; the theme bootstrap is an external same-origin file (`/theme-init.js`) so the CSP can forbid inline scripts.

### Security model

- **Trusted proxy:** `TRUST_PROXY` is unset (no proxy trusted) by default. Set a hop count (e.g. `1` on Render) or a comma-separated list of proxy IPs/subnets. Blanket `true` is rejected, so clients cannot spoof `X-Forwarded-For`.
- **CORS allowlist:** `CORS_ORIGINS` is a comma-separated list of exact origins. When unset, production allows same-origin only (no CORS headers) and development allows the local Vite origins (`http://localhost:5173`, `http://127.0.0.1:5173`). `*` is rejected.
- **Helmet with Content-Security-Policy:** `default-src 'self'`, `script-src 'self'` (no inline scripts), `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`, `connect-src 'self'`; `style-src` also allows inline style attributes used by React artwork. `upgrade-insecure-requests` is enabled only in production.
- **Database TLS:** loopback hosts connect without TLS; remote hosts use TLS with certificate verification on (`rejectUnauthorized: true`). A private CA can be supplied via `DATABASE_SSL_CA` (PEM text) or `DATABASE_SSL_CA_FILE` (path).
- **Input handling:** parameterised SQL, server-side validation for contact messages, 100 kB JSON cap, sort allowlist and clamped pagination.
- **Secrets:** `.env` is gitignored; `.env.example` documents variables without credentials. `render.yaml` does not embed secrets.

## Stack

| Layer | Technology |
| --- | --- |
| Client | React 18, React Router 7, Vite 8, Tailwind CSS 3 |
| Server | Node.js 22.12+, Express 4, Helmet, `pg` |
| Database | PostgreSQL 13+ (CI uses a PostgreSQL service container) |
| Tests | Node built-in test runner (`node --test`): unit tests plus PostgreSQL API integration tests |
| Deploy | Single Render web service + PostgreSQL (Render Blueprint in `render.yaml`) |

## Project structure

```text
electrohub/
├── client/                       # React + Vite + Tailwind frontend
│   ├── public/theme-init.js      # Pre-paint theme bootstrap (external, CSP-safe)
│   ├── scripts/vite-build.mjs
│   └── src/
│       ├── components/           # Navbar, DeviceCard, SearchBar, CompareTable, ...
│       ├── context/              # Theme, Toast, Compare providers
│       ├── layouts/              # MainLayout
│       ├── pages/                # Home, Devices, DeviceDetails, Compare, Categories, About, Contact, 404
│       ├── hooks/                # useDebounce
│       └── services/api.js       # REST API client (relative /api paths)
├── server/                       # Express REST API
│   ├── config/db.js              # pg pool + TLS resolution
│   ├── config/security.js        # trust-proxy, CORS allowlist, CSP, TLS helpers
│   ├── db/                       # schema.sql, seed-data.js, init.js (idempotent)
│   ├── models/ controllers/ routes/ middleware/
│   ├── test/                     # node:test unit + PostgreSQL API integration tests
│   └── server.js                 # Serves /api and the built client
├── docs/screenshots/
├── DEPLOYMENT.md                 # Render deployment notes
├── render.yaml                   # Render Blueprint (web service + free Postgres)
├── .env.example
└── .github/workflows/ci.yml      # Backend tests (Postgres service) + client build/audit
```

## Local development

Requirements: **Node ≥ 22.12** (Vite 8) and PostgreSQL ≥ 13 running locally.

```bash
# 1. Install everything (root postinstall installs server/ and client/)
npm install

# 2. Configure the environment
cp .env.example .env       # set DATABASE_URL to your local credentials
# e.g. postgresql://postgres@localhost:5432/electrohub
# create the database once: createdb electrohub, or CREATE DATABASE electrohub;

# 3. Create the schema and seed data (also runs automatically on server boot)
npm run db:init

# 4. Run API (:5000) and Vite dev server (:5173, /api proxied) together
npm run dev
```

### Production build

```bash
npm run build              # builds client/dist (Vite 8)
npm start                  # Express serves API + client/dist on one port
```

If `client/dist` is missing, Express still starts and serves the API plus a JSON index at `/`.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `5000` | HTTP port |
| `NODE_ENV` | `development` | `production` enables `upgrade-insecure-requests` CSP and hides 5xx error details |
| `DATABASE_URL` | local `electrohub` URL | PostgreSQL connection string |
| `SKIP_DB_INIT` | unset | `true` skips schema/seed on boot |
| `TRUST_PROXY` | unset (false) | Hop count (`1`) or proxy IP/CIDR list; `true` is rejected |
| `CORS_ORIGINS` | dev: localhost Vite origins; prod: none | Comma-separated exact allowed origins |
| `DATABASE_SSL_CA` / `DATABASE_SSL_CA_FILE` | unset | Custom CA certificate (PEM text or path) for remote database TLS |
| `PG_POOL_MAX` | `10` | `pg` pool size |
| `TEST_DATABASE_URL` | unset | Disposable database for integration tests |

## API

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | `{ "status": "ok" }` when API + database are healthy (`503` otherwise) |
| `GET` | `/api/devices` | List with `q`, `category`, `brand`, `minPrice`, `maxPrice`, `sort`, `page`, `limit` |
| `GET` | `/api/devices/:id` | Device with specifications and related devices |
| `GET` | `/api/devices/brands` | Brand facet list |
| `GET` | `/api/devices/category/:category` | Devices in a category slug (e.g. `gaming-consoles`) |
| `GET` | `/api/categories` | Category aggregates (counts, price ranges) |
| `GET` | `/api/search?q=` | Lightweight search / autocomplete |
| `POST` | `/api/contact` | Store a validated contact message (JSON body ≤ 100 kB) |

Sorts: `newest` (default), `price_asc`, `price_desc`, `rating`. Pagination: `page` (default 1), `limit` (default 9, capped at 48). Unknown `/api/*` routes return a JSON `404`.

## Testing

Backend tests use Node's built-in test runner and, for the API suite, a **real PostgreSQL database**. Set `TEST_DATABASE_URL` to a disposable database; the suite creates the schema and seeds via `initDatabase()` and cleans up the contact rows it inserts. The API integration suite refuses to run unless the database name contains a test marker such as `_test` (for example `electrohub_test`).

```bash
# Unit tests only (no database required): 12 tests
npm run test:unit

# Full suite: 12 unit + 17 API integration = 29 tests
TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:5432/electrohub_test npm test
# PowerShell: $env:TEST_DATABASE_URL="postgresql://..."; npm test
```

Recorded local run (Node 24, PostgreSQL 18, disposable `_test` database):

| Check | Result |
| --- | --- |
| `npm run test:unit --prefix server` | 12 passed, 0 failed |
| `npm test --prefix server` with `TEST_DATABASE_URL` | 29 passed, 0 failed |
| `npm run build --prefix client` | Passed (Vite 8) |
| `npm audit --prefix server` | 0 vulnerabilities |
| `npm audit --prefix client` | 0 vulnerabilities |

The API tests cover health, security headers and CSP, CORS allowlist and preflight, pagination/filter/sort/search/category logic, contact validation/normalisation/persistence, oversized bodies, JSON 404s, and SPA serving with a strict CSP when `client/dist` exists. There are **no automated frontend unit tests**; the client is covered by the production build, dependency audit and manual browser checks.

CI (`.github/workflows/ci.yml`) runs the server unit and PostgreSQL integration tests, the client build and dependency audits.

## Deployment

The included Render Blueprint creates one web service plus a free PostgreSQL database. On Render: create a new Blueprint from the repository and deploy; `DATABASE_URL` is injected from the Blueprint database. Verify `https://<your-app>.onrender.com/api/health` returns `{"status":"ok"}`.

`render.yaml` pins `NODE_VERSION=22.12.0` (required by Vite 8), uses `npm run build:render` as the build command, `npm start` as the start command, `/api/health` as the health check, `NODE_ENV=production`, and `TRUST_PROXY=1` (one Render proxy). See [`DEPLOYMENT.md`](DEPLOYMENT.md) for TLS, CA and platform-specific notes. The live Render deployment was not re-verified during this documentation pass.

## Known limitations

- `/api/contact` is unauthenticated and has **no rate limiting or CAPTCHA**; add a gateway or edge rate limit before promoting the demo widely.
- The API serves read-only public data plus the contact form; there are no user accounts, admin endpoints or inventory write APIs.
- A custom frontend on another origin must be added to `CORS_ORIGINS` explicitly.
- Demo data and device artwork are synthetic: prices, ratings and some specifications are fictional demo values, and device visuals are pure CSS with no product photography.
- No automated frontend tests.
- `npm audit` currently reports 0 vulnerabilities; re-run it in CI (a scheduled audit is advisable).

## Future improvements

- Rate limiting/CAPTCHA for the contact endpoint and basic spam filtering.
- Frontend component tests and an end-to-end smoke test in CI.
- More devices and categories in the seed set, plus pagination/infinite scroll for larger catalogues.
- Admin or import tooling for managing device data without editing seed files.
- A scheduled dependency audit and a verified live deployment check.

## Screenshots

![ElectroHub home page](docs/screenshots/home.png)
![ElectroHub device listing](docs/screenshots/devices.png)

Captured locally from the production build served by Express, using the seeded demo database.

## Disclaimer

Portfolio demo. Product names belong to their respective owners; prices, ratings and some specifications are fictional demo values. Device visuals are pure CSS.

## License

MIT — see [`LICENSE`](LICENSE).
