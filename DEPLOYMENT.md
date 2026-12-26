# ElectroHub — Render deployment notes

> These notes describe the repository's Render configuration. The live Render deployment was
> not re-verified while this documentation was written; values marked "historical" come from
> the repository and the Render dashboard should be checked before relying on them.

Live app (last recorded): **https://electrohub-ety6.onrender.com** (Render service `electrohub`, free plan, oregon)
Database (last recorded): `electrohub-db` (free Postgres, oregon, internal-only — external connections blocked)
Source: https://github.com/Gautamo1/electrohub (branch `master`)

## Architecture

- ONE web service: Express serves `/api/*` and the Vite production build (`client/dist`).
- On boot the server runs an idempotent schema init and seed (`server/db/init.js`), so no manual database setup is needed once `DATABASE_URL` is configured.
- Build command (service): `npm run build:render` → `cd server && npm ci --omit=dev && cd ../client && npm ci && npm run build`
- Start command: `npm start --prefix server` (`node server/server.js`)
- Runtime: Node **22.12.0** (required by Vite 8; `render.yaml` pins this via `NODE_VERSION`).

## Required / recommended environment variables

| Variable | Value | Why |
| --- | --- | --- |
| `NODE_ENV` | `production` | Strict CSP (`upgrade-insecure-requests`), generic 5xx messages |
| `DATABASE_URL` | Internal connection string (set in the dashboard, injected by the Blueprint) | Database access; never commit |
| `TRUST_PROXY` | `1` | Render terminates TLS at one proxy; the app refuses `true` |
| `CORS_ORIGINS` | optional, e.g. `https://your-frontend.example.com` | Only needed if a separate origin calls the API; a same-origin SPA needs nothing |
| `DATABASE_SSL_CA` / `DATABASE_SSL_CA_FILE` | optional PEM | Only if the database certificate is not signed by a system-trusted CA |
| `SKIP_DB_INIT` | `false` | Keep schema/seed bootstrapping enabled |

## TLS to PostgreSQL

- Remote/managed database hosts use TLS with **certificate verification enabled** (`rejectUnauthorized: true`). Certificate validation is not disabled.
- If your provider's CA is not in the system trust store, supply it: `DATABASE_SSL_CA_FILE=/path/to/ca.pem` or `DATABASE_SSL_CA=<PEM text>`.
- Do **not** put `?sslmode=require` in `DATABASE_URL`: `pg` >= 8.14 treats it as `verify-full`, which can conflict with the explicit pool `ssl` option.
- Render's internal connection string host is the short name `dpg-…-a` (not the public `.oregon-postgres.render.com` host). If TLS verification fails with the internal host, obtain the provider CA certificate and set `DATABASE_SSL_CA_FILE` rather than disabling verification.

## Other notes

- `NODE_ENV=production` makes npm skip devDependencies, so the client build toolchain (vite, tailwind, postcss, ...) lives in `client/package.json` **dependencies**, not devDependencies.
- `npm run build --prefix client` goes through `client/scripts/vite-build.mjs`, which locates the vite CLI in either `client/node_modules` or the repo-root `node_modules`.
- The Render service was created via API and Render's GitHub app is not installed on the repo (historical note), so pushes may not auto-deploy; verify in the dashboard.
- Free-tier limits: the web service spins down after idle, and free Postgres may expire.

## Not verified

- The actual Render deploy (build with Node 22.12, Render's PostgreSQL certificate chain, and the live health check) was not tested from the local environment.
