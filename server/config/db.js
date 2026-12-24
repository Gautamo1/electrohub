/**
 * PostgreSQL connection pool.
 * Reads DATABASE_URL from the environment (never hardcode credentials).
 * Works with local PostgreSQL and managed PostgreSQL providers.
 */
require('dotenv').config({
  path: [require('path').join(__dirname, '..', '.env'), require('path').join(__dirname, '..', '..', '.env')],
});

const { Pool } = require('pg');
const { resolveSslConfig } = require('./security');

const connectionString =
  process.env.DATABASE_URL ||
  'postgresql://postgres@localhost:5432/electrohub';

// Local dev uses no TLS. Remote/managed hosts use TLS with certificate
// verification enabled by default; supply the provider's CA via
// DATABASE_SSL_CA (PEM or path) or DATABASE_SSL_CA_FILE when it is not in
// the system trust store. See DEPLOYMENT.md.
const pool = new Pool({
  connectionString,
  max: Number(process.env.PG_POOL_MAX || 10),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  ssl: resolveSslConfig(connectionString),
});

pool.on('error', (err) => {
  // eslint-disable-next-line no-console
  console.error('Unexpected error on idle PostgreSQL client:', err.message);
});

/**
 * Run a parameterized query.
 * @param {string} text SQL with $1, $2 ... placeholders
 * @param {Array} [params] bind parameters
 */
const query = (text, params) => pool.query(text, params);

module.exports = { pool, query };
