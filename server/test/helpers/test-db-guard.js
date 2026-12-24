'use strict';

/**
 * Safety guard for destructive PostgreSQL integration tests.
 *
 * The API integration suite initializes/seeds a real database and deletes
 * rows. Requiring a test marker in the database name prevents an accidentally
 * exported production TEST_DATABASE_URL from touching real data.
 */
const TEST_DB_NAME = /(^|[-_])(test|tests|testing)([-_]|$)/;

function assertDisposableTestDatabase(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('TEST_DATABASE_URL is not a valid URL.');
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('TEST_DATABASE_URL must be a postgres:// or postgresql:// URL.');
  }

  let dbName;
  try {
    dbName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  } catch {
    throw new Error('TEST_DATABASE_URL has an invalid database name.');
  }

  if (!TEST_DB_NAME.test(dbName.toLowerCase())) {
    throw new Error(
      `Refusing to run integration tests against database "${dbName || '(none)'}". `
      + 'TEST_DATABASE_URL must point to a disposable database whose name includes a test marker '
      + '(for example electrohub_test).',
    );
  }
}

module.exports = { assertDisposableTestDatabase };
