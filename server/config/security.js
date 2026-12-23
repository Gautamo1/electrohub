/**
 * Pure security configuration helpers (no Express/DB side effects, unit-testable).
 *
 * - TRUST_PROXY parsing: never blanket-trust `true`; use a hop count or a
 *   comma-separated list of trusted proxy IPs/subnets when behind a proxy.
 * - CORS allowlist: exact origin allowlist; never `*`. Defaults to localhost
 *   Vite origins in development and same-origin-only in production.
 * - Helmet CSP directives for the built React SPA.
 * - PostgreSQL TLS settings: verify certificates by default for remote hosts.
 */
const fs = require('fs');
const net = require('net');

const DEV_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];

function parseTrustProxy(value) {
  if (value === undefined || value === null) return false;
  const raw = String(value).trim();
  if (!raw || /^(false|0|off|no)$/i.test(raw)) return false;
  if (/^true$/i.test(raw)) {
    throw new Error('TRUST_PROXY=true is not allowed; set a hop count (e.g. 1) or a list of proxy subnets');
  }
  if (/^[1-9]\d*$/.test(raw)) {
    const hops = Number(raw);
    if (hops > 10) throw new Error('TRUST_PROXY hop count must be between 1 and 10');
    return hops;
  }
  const entries = raw.split(',').map((s) => s.trim()).filter(Boolean);
  const allowedNames = new Set(['loopback', 'linklocal', 'uniquelocal']);
  if (entries.length === 0) return false;
  for (const entry of entries) {
    if (allowedNames.has(entry)) continue;
    // IPv4 address, IPv6 address, or CIDR subnet
    const [addr, prefix, extra] = entry.split('/');
    const family = net.isIP(addr);
    if (!family || extra !== undefined) {
      throw new Error(`TRUST_PROXY contains an invalid proxy entry: ${entry}`);
    }
    if (prefix !== undefined) {
      const bits = Number(prefix);
      if (!Number.isInteger(bits) || bits < 0 || bits > (family === 4 ? 32 : 128)) {
        throw new Error(`TRUST_PROXY contains an invalid CIDR prefix: ${entry}`);
      }
    }
  }
  return entries.join(',');
}

function normalizeOrigin(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
  return url.origin;
}

function parseCorsOrigins(value, nodeEnv = 'development') {
  if (value === undefined || value === null || String(value).trim() === '') {
    return nodeEnv === 'production' ? [] : [...DEV_ORIGINS];
  }
  const raw = String(value).trim();
  if (raw === '*') {
    throw new Error('CORS_ORIGINS=* is not allowed; provide an explicit comma-separated allowlist');
  }
  const seen = new Set();
  for (const entry of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
    const origin = normalizeOrigin(entry);
    if (!origin) throw new Error(`CORS_ORIGINS contains an invalid origin: ${entry}`);
    seen.add(origin);
  }
  return [...seen];
}

function isOriginAllowed(origin, allowlist) {
  if (!origin) return true; // non-browser client or same-origin GET without Origin
  const normalized = normalizeOrigin(origin);
  return Boolean(normalized && allowlist.includes(normalized));
}

/** Build `cors` middleware options from the environment. */
function buildCorsOptions(env = process.env) {
  const allowlist = parseCorsOrigins(env.CORS_ORIGINS, env.NODE_ENV);
  return {
    origin(origin, callback) {
      callback(null, isOriginAllowed(origin, allowlist));
    },
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type'],
    maxAge: 600,
    optionsSuccessStatus: 204,
  };
}

function buildCspDirectives(nodeEnv = 'development') {
  const directives = {
    'default-src': ["'self'"],
    'base-uri': ["'self'"],
    'connect-src': ["'self'"],
    'font-src': ["'self'", 'data:'],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
    'img-src': ["'self'", 'data:'],
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'script-src': ["'self'"],
    // Tailwind/React emit inline style attributes for device artwork and bars.
    'style-src': ["'self'", "'unsafe-inline'"],
    'upgrade-insecure-requests': [],
  };
  if (nodeEnv !== 'production') {
    // Local development is served over plain http; do not force https upgrades.
    directives['upgrade-insecure-requests'] = null;
  }
  return directives;
}

function isLocalHostname(hostname) {
  const host = String(hostname || '').replace(/^\[|\]$/g, '').toLowerCase();
  return host === 'localhost' || host === '::1' || /^127(\.\d{1,3}){3}$/.test(host);
}

function loadRootCert(env = process.env) {
  const inline = (env.DATABASE_SSL_CA || '').trim();
  if (inline) {
    if (inline.includes('-----BEGIN')) return inline;
    return fs.readFileSync(inline, 'utf8');
  }
  const file = (env.DATABASE_SSL_CA_FILE || '').trim();
  if (file) return fs.readFileSync(file, 'utf8');
  return undefined;
}

/**
 * TLS config for the pg pool.
 * Local/loopback hosts: no TLS. Remote hosts: TLS with certificate
 * verification enabled (system CAs, or DATABASE_SSL_CA / DATABASE_SSL_CA_FILE).
 */
function resolveSslConfig(connectionString, env = process.env) {
  let host = 'localhost';
  try {
    host = new URL(connectionString).hostname;
  } catch {
    /* let pg report the malformed URL */
  }
  if (isLocalHostname(host)) return false;
  const ca = loadRootCert(env);
  return ca ? { rejectUnauthorized: true, ca } : { rejectUnauthorized: true };
}

module.exports = {
  DEV_ORIGINS,
  buildCorsOptions,
  buildCspDirectives,
  isLocalHostname,
  isOriginAllowed,
  normalizeOrigin,
  parseCorsOrigins,
  parseTrustProxy,
  resolveSslConfig,
};
