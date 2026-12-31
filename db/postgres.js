const { Pool, types } = require('pg');

// Calendar dates (Postgres DATE) stay plain 'YYYY-MM-DD' strings. By default pg turns them into a JS Date at the
// server's local midnight, which JSON sends as a UTC timestamp ('2026-01-01T00:00:00.000Z'); a phone in Canada then
// reads that as 31 Dec. A calendar date has no time zone, so it must travel as text and mean the same day everywhere.
const PG_DATE_OID = 1082;
types.setTypeParser(PG_DATE_OID, (value) => value);

let pool;

function hasExplicitPgConfig() {
  return !!(process.env.PGHOST && process.env.PGUSER && process.env.PGDATABASE);
}

function getPool() {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL || '';
    const useExplicitConfig = hasExplicitPgConfig();
    pool = new Pool(
      !useExplicitConfig && connectionString
        ? {
            connectionString,
            ssl: process.env.PGSSL === 'require'
              ? { rejectUnauthorized: false }
              : undefined,
          }
        : {
            host: process.env.PGHOST || '127.0.0.1',
            port: Number(process.env.PGPORT || 5432),
            user: process.env.PGUSER || 'postgres',
            password: process.env.PGPASSWORD || '',
            database: process.env.PGDATABASE || 'expense_lite_ai',
            ssl: process.env.PGSSL === 'require'
              ? { rejectUnauthorized: false }
              : undefined,
          }
    );
  }
  return pool;
}

async function query(text, params = []) {
  return getPool().query(text, params);
}

async function withTransaction(work) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  getPool,
  query,
  withTransaction,
};
