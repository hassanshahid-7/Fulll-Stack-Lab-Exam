/** Controlled schema step + idempotent seed of the two public scores. */
import { readFileSync } from 'node:fs';
import { dataSource, ScoreRow } from './db';
import { parseScore } from '../../../packages/engine/core';
import { hashOf } from './services';

(async () => {
  const db = await dataSource().initialize();
  const ran = await db.runMigrations({ transaction: 'all' });
  for (const name of ['orbit', 'tide']) {
    const body = parseScore(JSON.parse(readFileSync(`data/${name}.json`, 'utf8')));
    await db
      .getRepository(ScoreRow)
      .createQueryBuilder()
      .insert()
      .values({ name, hash: hashOf(body), body: body as any, parent: null, createdBy: 'seed' })
      .orIgnore()
      .execute();
  }
  console.log(`migrations applied: ${ran.length}; seeds present: orbit, tide`);
  await db.destroy();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
