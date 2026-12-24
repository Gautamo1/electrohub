/**
 * API integration tests against a real PostgreSQL database.
 * Set TEST_DATABASE_URL to a disposable database (schema is created and
 * seeded by the app itself; contact rows created here are cleaned up).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { assertDisposableTestDatabase } = require('./helpers/test-db-guard');

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
if (!TEST_DATABASE_URL) {
  throw new Error(
    'TEST_DATABASE_URL is required for API integration tests, e.g. '
    + 'postgresql://postgres@127.0.0.1:5432/electrohub_test',
  );
}
assertDisposableTestDatabase(TEST_DATABASE_URL);

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = TEST_DATABASE_URL;
process.env.CORS_ORIGINS = 'https://allowed.example';
process.env.TRUST_PROXY = '1';

const app = require('../server');
const { initDatabase } = require('../db/init');
const { pool, query } = require('../config/db');

const DIST_INDEX = path.join(__dirname, '..', '..', 'client', 'dist', 'index.html');
const HAS_CLIENT_BUILD = fs.existsSync(DIST_INDEX);

let server;
let baseUrl;
let devices;

async function request(pathname, options = {}) {
  const res = await fetch(baseUrl + pathname, options);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* non-JSON body */
  }
  return { res, json, text };
}

function postJson(pathname, body, headers = {}) {
  return request(pathname, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

test.before(async () => {
  await initDatabase();
  await query('DELETE FROM contacts WHERE email LIKE $1', ['%@test.electrohub.invalid']);
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  const list = await request('/api/devices?limit=48&sort=price_asc');
  devices = list.json.devices;
});

test.after(async () => {
  await query('DELETE FROM contacts WHERE email LIKE $1', ['%@test.electrohub.invalid']);
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

test('app is configured with explicit trust proxy hop count', () => {
  assert.equal(app.get('trust proxy'), 1);
});

test('API sends hardened security headers, including a strict CSP without inline scripts', async () => {
  const { res } = await request('/api/devices?limit=1');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-powered-by'), null);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  const csp = res.headers.get('content-security-policy');
  assert.ok(csp, 'Content-Security-Policy header should be present');
  const directives = Object.fromEntries(
    csp.split(';').map((part) => part.trim()).filter(Boolean).map((part) => {
      const [name, ...values] = part.split(/\s+/);
      return [name, values];
    }),
  );
  assert.deepEqual(directives['default-src'], ["'self'"]);
  assert.deepEqual(directives['script-src'], ["'self'"]);
  assert.deepEqual(directives['object-src'], ["'none'"]);
  assert.deepEqual(directives['frame-ancestors'], ["'none'"]);
  assert.deepEqual(directives['base-uri'], ["'self'"]);
  assert.deepEqual(directives['connect-src'], ["'self'"]);
});

test('CORS reflects only allowlisted origins and does not emit wildcards', async () => {
  const disallowed = await request('/api/health', { headers: { Origin: 'https://evil.example' } });
  assert.equal(disallowed.res.status, 200);
  assert.equal(disallowed.res.headers.get('access-control-allow-origin'), null);

  const allowed = await request('/api/health', { headers: { Origin: 'https://allowed.example' } });
  assert.equal(allowed.res.headers.get('access-control-allow-origin'), 'https://allowed.example');
  assert.match(allowed.res.headers.get('vary'), /(^|, )Origin(,|$)/);

  const preflight = await request('/api/contact', {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://allowed.example',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type',
    },
  });
  assert.equal(preflight.res.status, 204);
  assert.equal(preflight.res.headers.get('access-control-allow-origin'), 'https://allowed.example');
  assert.match(preflight.res.headers.get('access-control-allow-methods'), /POST/);

  const blockedPreflight = await request('/api/contact', {
    method: 'OPTIONS',
    headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' },
  });
  assert.equal(blockedPreflight.res.headers.get('access-control-allow-origin'), null);
});

test('GET /api/health reports ok with a working database', async () => {
  const { res, json } = await request('/api/health');
  assert.equal(res.status, 200);
  assert.deepEqual(json, { status: 'ok' });
});

test('GET /api/devices paginates the 34 seeded devices and caps limit', async () => {
  const page1 = await request('/api/devices');
  assert.equal(page1.res.status, 200);
  assert.equal(page1.json.total, 34);
  assert.equal(page1.json.devices.length, 9);
  assert.equal(page1.json.page, 1);
  assert.equal(page1.json.limit, 9);
  assert.equal(page1.json.totalPages, 4);

  const explicit = await request('/api/devices?page=2&limit=10');
  assert.equal(explicit.json.page, 2);
  assert.equal(explicit.json.limit, 10);
  assert.equal(explicit.json.devices.length, 10);
  assert.equal(explicit.json.totalPages, 4);

  const capped = await request('/api/devices?limit=1000&page=-3');
  assert.equal(capped.json.limit, 48);
  assert.equal(capped.json.page, 1);
  assert.equal(capped.json.devices.length, 34);

  const ids1 = new Set(page1.json.devices.map((d) => d.id));
  const ids2 = new Set(explicit.json.devices.map((d) => d.id));
  assert.equal([...ids1].filter((id) => ids2.has(id)).length, 0);
});

test('GET /api/devices sorts by price ascending and descending', async () => {
  const asc = await request('/api/devices?limit=48&sort=price_asc');
  const ascPrices = asc.json.devices.map((d) => Number(d.price));
  assert.deepEqual(ascPrices, [...ascPrices].sort((a, b) => a - b));

  const desc = await request('/api/devices?limit=48&sort=price_desc');
  const descPrices = desc.json.devices.map((d) => Number(d.price));
  assert.deepEqual(descPrices, [...descPrices].sort((a, b) => b - a));

  const unknownSort = await request('/api/devices?limit=5&sort=not-a-sort');
  assert.equal(unknownSort.res.status, 200);
  assert.equal(unknownSort.json.devices.length, 5);
});

test('GET /api/devices filters by search, category, brand and price range', async () => {
  const sample = devices[0];
  const needle = sample.name.split(' ')[0];
  const bySearch = await request(`/api/devices?limit=48&q=${encodeURIComponent(needle)}`);
  assert.ok(bySearch.json.total >= 1);
  assert.ok(bySearch.json.devices.every((d) => d.id > 0));

  const slug = sample.category.toLowerCase().replace(/ /g, '-');
  const byCategory = await request(`/api/devices?limit=48&category=${encodeURIComponent(slug)}`);
  assert.ok(byCategory.json.total >= 1);
  assert.ok(byCategory.json.devices.every((d) => d.category.toLowerCase() === sample.category.toLowerCase()));

  const byBrand = await request(`/api/devices?limit=48&brand=${encodeURIComponent(sample.brand)}`);
  assert.ok(byBrand.json.total >= 1);
  assert.ok(byBrand.json.devices.every((d) => d.brand.toLowerCase() === sample.brand.toLowerCase()));

  const byPrice = await request('/api/devices?limit=48&minPrice=500&maxPrice=1000');
  assert.ok(byPrice.json.devices.every((d) => Number(d.price) >= 500 && Number(d.price) <= 1000));
});

test('GET /api/devices/brands and /api/categories return aggregates for the seed', async () => {
  const brands = await request('/api/devices/brands');
  assert.equal(brands.res.status, 200);
  assert.ok(Array.isArray(brands.json.brands));
  assert.ok(brands.json.brands.length >= 2);
  assert.ok(brands.json.brands.every((b) => typeof b.brand === 'string' && b.count >= 1));

  const categories = await request('/api/categories');
  assert.equal(categories.res.status, 200);
  assert.equal(categories.json.categories.length, 11);
  const total = categories.json.categories.reduce((sum, c) => sum + c.deviceCount, 0);
  assert.equal(total, 34);
  for (const c of categories.json.categories) {
    assert.match(c.slug, /^[a-z0-9-]+$/);
    assert.ok(c.minPrice <= c.maxPrice);
  }
});

test('GET /api/devices/:id returns device, specifications and related devices', async () => {
  const target = devices[0];
  const { res, json } = await request(`/api/devices/${target.id}`);
  assert.equal(res.status, 200);
  assert.equal(json.device.id, target.id);
  assert.ok(json.device.specifications && typeof json.device.specifications === 'object');
  assert.ok(Array.isArray(json.related));
  assert.ok(json.related.length <= 4);
  assert.ok(json.related.every((d) => d.id !== target.id));
  assert.ok(json.related.every((d) => d.category.toLowerCase() === json.device.category.toLowerCase()));

  const missing = await request('/api/devices/999999');
  assert.equal(missing.res.status, 404);
  assert.match(missing.json.error, /Device not found/);

  const invalid = await request('/api/devices/not-a-number');
  assert.equal(invalid.res.status, 404);
});

test('GET /api/devices/category/:category returns devices or 404 for unknown slugs', async () => {
  const sample = devices[0];
  const slug = sample.category.toLowerCase().replace(/ /g, '-');
  const known = await request(`/api/devices/category/${slug}`);
  assert.equal(known.res.status, 200);
  assert.ok(known.json.total >= 1);

  const unknown = await request('/api/devices/category/quantum-toasters');
  assert.equal(unknown.res.status, 404);
  assert.match(unknown.json.error, /Unknown category/);
});

test('GET /api/search validates q and returns matching devices', async () => {
  const missing = await request('/api/search');
  assert.equal(missing.res.status, 400);
  assert.match(missing.json.error, /required/);

  const sample = devices[0];
  const term = sample.brand.split(' ')[0];
  const { res, json } = await request(`/api/search?q=${encodeURIComponent(term)}`);
  assert.equal(res.status, 200);
  assert.equal(json.query, term);
  assert.equal(json.count, json.results.length);
  assert.ok(json.count >= 1);
  assert.ok(json.count <= 10);
  assert.ok(json.results.every((d) => 'name' in d && 'price' in d));
});

const validContact = {
  name: '  Test Person  ',
  email: '  Test.Person@Example.COM ',
  subject: '  Question about a device  ',
  message: '  I would like to know more about the warranty coverage.  ',
};

test('POST /api/contact rejects invalid payloads with per-field errors', async () => {
  const empty = await postJson('/api/contact', {});
  assert.equal(empty.res.status, 400);
  assert.equal(empty.json.error, 'Validation failed');
  assert.deepEqual(Object.keys(empty.json.details).sort(), ['email', 'message', 'name', 'subject']);

  const badEmail = await postJson('/api/contact', { ...validContact, email: 'not-an-email' });
  assert.equal(badEmail.res.status, 400);
  assert.ok(badEmail.json.details.email);

  const shortMessage = await postJson('/api/contact', { ...validContact, message: 'short' });
  assert.equal(shortMessage.res.status, 400);
  assert.ok(shortMessage.json.details.message);

  const oversizeField = await postJson('/api/contact', { ...validContact, subject: 'x'.repeat(201) });
  assert.equal(oversizeField.res.status, 400);
  assert.ok(oversizeField.json.details.subject);

  const noBody = await request('/api/contact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: 'not json',
  });
  assert.equal(noBody.res.status, 400);
});

test('POST /api/contact normalizes and persists a valid submission', async () => {
  const email = 'valid.case@test.electrohub.invalid';
  const { res, json } = await postJson('/api/contact', { ...validContact, email });
  assert.equal(res.status, 201);
  assert.equal(json.message, 'Thanks! Your message has been received.');
  assert.ok(Number.isInteger(json.id));
  assert.ok(json.createdAt);

  const { rows } = await query('SELECT name, email, subject, message FROM contacts WHERE id = $1', [json.id]);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], {
    name: 'Test Person',
    email,
    subject: 'Question about a device',
    message: 'I would like to know more about the warranty coverage.',
  });
});

test('POST /api/contact rejects request bodies over the 100kb JSON limit', async () => {
  const { res } = await postJson('/api/contact', { ...validContact, message: 'a'.repeat(150 * 1024) });
  assert.equal(res.status, 413);
});

test('unknown API routes return a JSON 404 rather than the SPA shell', async () => {
  const { res, json } = await request('/api/does-not-exist');
  assert.equal(res.status, 404);
  assert.deepEqual(json, { error: 'Not found: GET /api/does-not-exist' });
});

test('unknown HTTP method on an API route returns a JSON 404', async () => {
  const { res, json } = await request('/api/health', { method: 'DELETE' });
  assert.equal(res.status, 404);
  assert.match(json.error, /Not found: DELETE \/api\/health/);
});

test('serves the built SPA with CSP headers when client/dist exists', { skip: !HAS_CLIENT_BUILD }, async () => {
  const root = await request('/');
  assert.equal(root.res.status, 200);
  assert.match(root.res.headers.get('content-type'), /text\/html/);
  assert.match(root.text, /<div id="root"><\/div>/);
  assert.ok(root.res.headers.get('content-security-policy'));
  assert.equal(root.res.headers.get('x-powered-by'), null);
  // Inline theme script was moved to a same-origin file for script-src 'self'.
  assert.match(root.text, /<script src="\/theme-init\.js"><\/script>/);
  assert.doesNotMatch(root.text, /<script>\s*\/\//);

  const spaRoute = await request('/devices/1');
  assert.equal(spaRoute.res.status, 200);
  assert.match(spaRoute.res.headers.get('content-type'), /text\/html/);
  assert.match(spaRoute.text, /<div id="root"><\/div>/);

  const themeScript = await request('/theme-init.js');
  assert.equal(themeScript.res.status, 200);
  assert.match(themeScript.text, /electrohub-theme/);

  const apiMiss = await request('/api/nope');
  assert.equal(apiMiss.res.status, 404);
  assert.match(apiMiss.res.headers.get('content-type'), /application\/json/);
});
