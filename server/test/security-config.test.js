const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  DEV_ORIGINS,
  buildCorsOptions,
  buildCspDirectives,
  isLocalHostname,
  isOriginAllowed,
  normalizeOrigin,
  parseCorsOrigins,
  parseTrustProxy,
  resolveSslConfig,
} = require('../config/security');
const { assertDisposableTestDatabase } = require('./helpers/test-db-guard');

test('assertDisposableTestDatabase accepts test-marked database names', () => {
  for (const url of [
    'postgresql://postgres@127.0.0.1:5432/electrohub_test',
    'postgres://u:p@localhost:5432/test',
    'postgresql://u:p@db.example.com:5432/electrohub_ci_test?sslmode=require',
  ]) {
    assert.doesNotThrow(() => assertDisposableTestDatabase(url), url);
  }
});

test('assertDisposableTestDatabase rejects production-looking or unmarked databases', () => {
  for (const url of [
    'postgresql://postgres@127.0.0.1:5432/electrohub',
    'postgresql://postgres@127.0.0.1:5432/prod',
    'postgresql://postgres@127.0.0.1:5432/contest',
    'postgresql://postgres@127.0.0.1:5432/',
  ]) {
    assert.throws(() => assertDisposableTestDatabase(url), /Refusing to run integration tests/, url);
  }
});

test('assertDisposableTestDatabase rejects invalid URLs and non-PostgreSQL schemes', () => {
  assert.throws(() => assertDisposableTestDatabase('not a url'), /not a valid URL/);
  assert.throws(() => assertDisposableTestDatabase('sqlite:///tmp/test.db'), /postgres/);
});

test('parseTrustProxy defaults to false and never blanket-trusts', () => {
  assert.equal(parseTrustProxy(undefined), false);
  assert.equal(parseTrustProxy(null), false);
  assert.equal(parseTrustProxy(''), false);
  assert.equal(parseTrustProxy('false'), false);
  assert.equal(parseTrustProxy('0'), false);
  assert.equal(parseTrustProxy('off'), false);
  assert.throws(() => parseTrustProxy('true'), /not allowed/);
});

test('parseTrustProxy accepts hop counts and proxy subnet lists', () => {
  assert.equal(parseTrustProxy('1'), 1);
  assert.equal(parseTrustProxy(' 3 '), 3);
  assert.equal(parseTrustProxy('loopback, 10.0.0.0/8, 172.16.0.1, ::1, fd00::/8'), 'loopback,10.0.0.0/8,172.16.0.1,::1,fd00::/8');
  assert.throws(() => parseTrustProxy('11'), /between 1 and 10/);
  assert.throws(() => parseTrustProxy('10.0.0.0/33'), /invalid CIDR/);
  assert.throws(() => parseTrustProxy('fd00::/129'), /invalid CIDR/);
  assert.throws(() => parseTrustProxy('not-an-ip'), /invalid proxy entry/);
  assert.throws(() => parseTrustProxy('10.0.0.1/8/2'), /invalid proxy entry/);
  assert.equal(parseTrustProxy(',,,'), false);
});

test('normalizeOrigin only accepts bare http(s) origins', () => {
  assert.equal(normalizeOrigin('https://example.com'), 'https://example.com');
  assert.equal(normalizeOrigin('https://Example.COM:443/'), 'https://example.com');
  assert.equal(normalizeOrigin('http://localhost:5173'), 'http://localhost:5173');
  assert.equal(normalizeOrigin('https://example.com/path'), null);
  assert.equal(normalizeOrigin('https://user:pass@example.com'), null);
  assert.equal(normalizeOrigin('javascript:alert(1)'), null);
  assert.equal(normalizeOrigin('not a url'), null);
});

test('parseCorsOrigins defaults are safe and explicit allowlists are validated', () => {
  assert.deepEqual(parseCorsOrigins(undefined, 'development'), DEV_ORIGINS);
  assert.deepEqual(parseCorsOrigins(undefined, 'production'), []);
  assert.deepEqual(
    parseCorsOrigins('https://app.example.com/, https://app.example.com, http://localhost:3000', 'production'),
    ['https://app.example.com', 'http://localhost:3000'],
  );
  assert.throws(() => parseCorsOrigins('*', 'production'), /not allowed/);
  assert.throws(() => parseCorsOrigins('https://app.example.com/path', 'production'), /invalid origin/);
  assert.throws(() => parseCorsOrigins('null', 'production'), /invalid origin/);
});

test('isOriginAllowed allows non-browser requests and exact allowlisted origins only', () => {
  const allowlist = ['https://app.example.com'];
  assert.equal(isOriginAllowed(undefined, allowlist), true);
  assert.equal(isOriginAllowed('https://app.example.com', allowlist), true);
  assert.equal(isOriginAllowed('https://app.example.com:443', allowlist), true);
  assert.equal(isOriginAllowed('https://evil.example.com', allowlist), false);
  assert.equal(isOriginAllowed('https://app.example.com.evil.test', allowlist), false);
  assert.equal(isOriginAllowed('https://app.example.com/some/path', allowlist), false);
  assert.equal(isOriginAllowed('null', allowlist), false);
});

test('buildCorsOptions never reflects arbitrary origins', () => {
  const options = buildCorsOptions({ CORS_ORIGINS: 'https://allowed.example', NODE_ENV: 'production' });
  const check = (origin) => new Promise((resolve) => {
    options.origin(origin, (err, allowed) => resolve({ err, allowed }));
  });
  return (async () => {
    assert.deepEqual(await check('https://allowed.example'), { err: null, allowed: true });
    assert.deepEqual(await check('https://evil.example'), { err: null, allowed: false });
    assert.deepEqual(await check(undefined), { err: null, allowed: true });
    assert.deepEqual(options.methods, ['GET', 'POST', 'OPTIONS']);
    assert.deepEqual(options.allowedHeaders, ['Content-Type']);
  })();
});

test('production CSP is strict and development does not force https upgrades', () => {
  const prod = buildCspDirectives('production');
  assert.deepEqual(prod['default-src'], ["'self'"]);
  assert.deepEqual(prod['script-src'], ["'self'"]);
  assert.deepEqual(prod['object-src'], ["'none'"]);
  assert.deepEqual(prod['frame-ancestors'], ["'none'"]);
  assert.deepEqual(prod['base-uri'], ["'self'"]);
  assert.deepEqual(prod['form-action'], ["'self'"]);
  assert.deepEqual(prod['connect-src'], ["'self'"]);
  assert.deepEqual(prod['upgrade-insecure-requests'], []);
  // style attributes are used by React visuals; scripts must never allow inline.
  assert.ok(prod['style-src'].includes("'unsafe-inline'"));
  assert.ok(!prod['script-src'].includes("'unsafe-inline'"));

  const dev = buildCspDirectives('development');
  assert.equal(dev['upgrade-insecure-requests'], null);
});

test('resolveSslConfig disables TLS only for loopback hosts', () => {
  assert.equal(isLocalHostname('localhost'), true);
  assert.equal(isLocalHostname('127.0.0.1'), true);
  assert.equal(isLocalHostname('[::1]'), true);
  assert.equal(isLocalHostname('db.example.com'), false);
  assert.equal(isLocalHostname('10.0.0.5'), false);

  assert.equal(resolveSslConfig('postgresql://u:p@localhost:5432/db', {}), false);
  assert.equal(resolveSslConfig('postgresql://u:p@127.0.0.1:5432/db', {}), false);
  assert.equal(resolveSslConfig('postgresql://u:p@[::1]:5432/db', {}), false);

  const remote = resolveSslConfig('postgresql://u:p@dpg-abc-a:5432/db', {});
  assert.deepEqual(remote, { rejectUnauthorized: true });
});

test('resolveSslConfig loads a custom CA from env and verifies certificates', () => {
  const ca = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----';
  assert.deepEqual(
    resolveSslConfig('postgresql://u:p@db.example.com:5432/db', { DATABASE_SSL_CA: ca }),
    { rejectUnauthorized: true, ca },
  );

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'electrohub-ca-'));
  const file = path.join(dir, 'ca.pem');
  fs.writeFileSync(file, ca);
  try {
    assert.deepEqual(
      resolveSslConfig('postgresql://u:p@db.example.com:5432/db', { DATABASE_SSL_CA_FILE: file }),
      { rejectUnauthorized: true, ca },
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
