/** npm run query-plan — 200k synthetic journal rows in a scratch table; real EXPLAIN ANALYZE with and without the index. */
import { existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { Client } from 'pg';
if (existsSync('.env')) process.loadEnvFile('.env');
(async () => {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  await db.query('CREATE TEMP TABLE j(show_name text, version int, payload text)');
  await db.query(`INSERT INTO j SELECT 's' || (g % 2000), g / 2000 + 1, repeat('x', 100) FROM generate_series(0, 199999) g`);
  const explain = async () =>
    (await db.query(`EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM j WHERE show_name = 's42' ORDER BY version`)).rows.map((r) => r['QUERY PLAN']).join('\n');
  let batch = 0;
  const insert = async () => {
    const t = performance.now();
    await db.query(`INSERT INTO j SELECT 'w' || $1 || '-' || g, 1, 'x' FROM generate_series(1, 20000) g`, [++batch]);
    return (performance.now() - t).toFixed(1);
  };
  await db.query('ANALYZE j');
  const before = await explain(),
    writeBefore = await insert();
  await db.query('CREATE UNIQUE INDEX ON j(show_name, version)');
  await db.query('ANALYZE j');
  const after = await explain(),
    writeAfter = await insert();
  mkdirSync('docs/evidence', { recursive: true });
  const text = `200,000 synthetic rows, 2,000 shows. Measured ${new Date().toISOString()}.\n\n--- without index ---\n${before}\n20,000 inserts: ${writeBefore} ms\n\n--- with unique(show_name, version) ---\n${after}\n20,000 inserts: ${writeAfter} ms\n`;
  writeFileSync('docs/evidence/query-plan.txt', text);
  console.log(text);
  await db.end();
})();
