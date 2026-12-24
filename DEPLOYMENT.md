# ElectroHub — Render deployment notes

> Status: these notes describe the existing Render service configuration. The live Render
> deployment was **not** re-verified during the Phase 2 remediation (no external deploy/push was
> performed). Values below marked "historical" came from the repository; confirm them in the
> Render dashboard before relying on them.

Live app (historical): **https://electrohub-ety6.onrender.com** (Render service `electrohub`, free plan, oregon)
Database (historical): `electrohub-db` (free Postgres, oregon, internal-only — external connections blocked)
Source: https://github.com/Gautamo1/electrohub (branch `master`)

## Architecture
- ONE web service: Express serves `/api/*` and the Vite production build (`client/dist`).
- On boot the server runs an idempotent schema init + seed (`server/db/init.js`), so no
  manual DB setup is needed once `DATABASE_URL` is configured.
- Build command (service): `npm run build:render` →
  `npm ci --omit=dev --prefix server && npm ci --prefix client && npm run build --prefix client`
- Start command: `npm start --prefix server` (`node server/server.js`)
- Runtime: Node **22.12.0** (required by Vite 8; `render.yaml` pins this via `NODE_VERSION`).

## Required / recommended environment variables
| Variable | Value | Why |
|---|---|---|
| `NODE_ENV` | `production` | Strict CSP (`upgrade-insecure-requests`), generic 5xx messages |
| `DATABASE_URL` | Internal connection string (owner pastes in dashboard) | DB access; never commit |
| `TRUST_PROXY` | `1` | Render terminates TLS at one proxy; the app refuses `true` |
| `CORS_ORIGINS` | optional, e.g. `https://your-frontend.example.com` | Only needed if a separate origin calls the API; same-origin SPA needs nothing |
| `DATABASE_SSL_CA` / `DATABASE_SSL_CA_FILE` | optional PEM | Only if the database certificate is not signed by a system-trusted CA |
| `SKIP_DB_INIT` | `false` | Keep schema/seed bootstrapping enabled |

## TLS to PostgreSQL (changed in Phase 2)
- Remote/managed DB hosts now use TLS with **certificate verification enabled**
  (`rejectUnauthorized: true`). The old hardcoded `rejectUnauthorized: false` was removed.
- If your provider's CA is not in the system trust store, supply it:
  `DATABASE_SSL_CA_FILE=/path/to/ca.pem` or `DATABASE_SSL_CA=<PEM text>`.
- Do **not** put `?sslmode=require` in `DATABASE_URL`: `pg` >= 8.14 treats it as `verify-full`,
  which can also conflict with the explicit pool `ssl` option.
- Render's internal connection string host is the short name `dpg-…-a` (not the public
  `.oregon-postgres.render.com` host). If TLS verification fails with the internal host,
  obtain the provider CA certificate and set `DATABASE_SSL_CA_FILE` rather than disabling
  verification.

## Other gotchas (keep them)
- `NODE_ENV=production` makes npm skip devDependencies → the client build toolchain
  (vite, tailwind, postcss…) lives in `client/package.json` **dependencies**, not devDependencies.
- `npm run build --prefix client` goes through `client/scripts/vite-build.mjs`, which locates
  the vite CLI in either `client/node_modules` or the repo-root `node_modules`.
- The Render service was created via API and Render's GitHub app is NOT installed on the
  repo (historical note), so pushes may not auto-deploy. Verify in the dashboard.
- Free-tier limits: web service spins down after idle; free Postgres may expire.

## Unverified during remediation
- Actual deploy on Render (build with Node 22.12, Render's PostgreSQL certificate chain,
  and the live health check) could not be tested from the local environment.
