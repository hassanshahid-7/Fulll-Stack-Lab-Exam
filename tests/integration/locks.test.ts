/** Two independent database connections. Skipped when DATABASE_URL is not reachable from the host (e.g. Compose). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { Client } from 'pg';

if (existsSync('.env')) process.loadEnvFile('.env');
async function connect() {
  const c = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 2000 });
  await c.connect();
  return c;
}
const LOCK = 'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))';

test('a held show lock bounds the wait on that show and leaves other shows free', async (t) => {
  let a: Client, b: Client;
  try {
    [a, b] = [await connect(), await connect()];
  } catch {
    return t.skip('database not reachable');
  }
  await a.query('BEGIN');
  await a.query(LOCK, ['show-one']);
  await b.query('BEGIN');
  await b.query(`SET LOCAL lock_timeout = '300ms'`);
  await assert.rejects(b.query(LOCK, ['show-one']), (e: any) => e.code === '55P03');
  await b.query('ROLLBACK');
  await b.query('BEGIN');
  await b.query(`SET LOCAL lock_timeout = '300ms'`);
  await b.query(LOCK, ['show-two']);
  await b.query('ROLLBACK');
  await a.query('ROLLBACK');
  await a.end();
  await b.end();
});
test('the database refuses to edit or delete journal rows', async (t) => {
  let db: Client;
  try {
    db = await connect();
  } catch {
    return t.skip('database not reachable');
  }
  await assert.rejects(db.query(`UPDATE journal SET actor = 'x' WHERE id = (SELECT min(id) FROM journal)`), /immutable/);
  await assert.rejects(db.query('DELETE FROM journal WHERE id = (SELECT min(id) FROM journal)'), /immutable/);
  await db.end();
});
