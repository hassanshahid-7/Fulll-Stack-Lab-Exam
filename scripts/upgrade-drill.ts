/** Schema v1 + existing rows -> v2. Needs an EMPTY database in UPGRADE_DATABASE_URL. */
import { DataSource } from 'typeorm';
import { Initial1700000000000, RequestId1700000100000, BoundScore1700000200000 } from '../apps/api/src/db';
(async () => {
  const url = process.env.UPGRADE_DATABASE_URL;
  if (!url) throw new Error('set UPGRADE_DATABASE_URL to an empty database');
  const old = await new DataSource({ type: 'postgres', url, migrations: [Initial1700000000000] }).initialize();
  await old.runMigrations();
  await old.query(`INSERT INTO shows VALUES ('legacy', 1, '{"status":"Live"}', NULL)`);
  await old.query(
    `INSERT INTO journal(show_name,version,command_key,actor,role,action,input,score_hash,model_version,response) VALUES ('legacy',1,'k','director','director','open','{}','h','m','{}')`,
  );
  console.log('v1 rows:', await old.query('SELECT show_name, version, command_key FROM journal'));
  await old.destroy();
  const next = await new DataSource({
    type: 'postgres',
    url,
    migrations: [Initial1700000000000, RequestId1700000100000, BoundScore1700000200000],
  }).initialize();
  console.log(
    'applied:',
    (await next.runMigrations()).map((m) => m.name),
  );
  console.log('after upgrade:', await next.query('SELECT show_name, version, command_key, request_id FROM journal'));
  await next.destroy();
})();
