/** npm run replay -- <show> : recompute from opening data + journal in version order and compare. */
import { loadModels } from './services';
import { dataSource, JournalRow, ScoreRow, ShowRow } from './db';
import { Planner } from '../../../packages/engine/planner';
import { apply, dark } from './show.logic';

(async () => {
  const name = process.argv[2];
  if (!name) throw new Error('usage: npm run replay -- <show>');
  const db = await dataSource().initialize();
  const models = loadModels().all;
  const journal = await db.getRepository(JournalRow).find({ where: { showName: name }, order: { version: 'ASC' } });
  const show = await db.getRepository(ShowRow).findOneByOrFail({ name });
  let state = dark(),
    planner: Planner | undefined,
    divergence: string | null = null;
  for (const [i, j] of journal.entries()) {
    try {
      if (j.version !== i + 1) throw new Error(`missing version ${i + 1}`);
      const model = models.get(j.modelVersion);
      if (!model) throw new Error(`model ${j.modelVersion} is not installed`);
      planner ??= new Planner((await db.getRepository(ScoreRow).findOneByOrFail({ name: j.input.score })).body, model);
      state = apply(state, j.input, { scoreHash: j.scoreHash, planner });
      if (JSON.stringify(sorted(state)) !== JSON.stringify(sorted(j.response.state))) throw new Error('recomputed state differs from recorded response');
    } catch (e) {
      divergence = `version ${j.version}: ${(e as Error).message}`;
      break;
    }
  }
  if (!divergence && JSON.stringify(sorted(state)) !== JSON.stringify(sorted(show.state))) divergence = 'final state differs from the stored show';
  console.log(
    JSON.stringify(
      {
        show: name,
        versions: journal.length,
        agrees: !divergence,
        earliestDivergence: divergence,
        final: { status: state.status, beat: state.beat, pose: state.pose, energy: state.energy, loss: state.loss },
      },
      null,
      2,
    ),
  );
  await db.destroy();
  process.exit(divergence ? 1 : 0);
})().catch((e) => {
  console.error(e.message);
  process.exit(2);
});

/** jsonb does not preserve key order */
function sorted(x: any): any {
  if (Array.isArray(x)) return x.map(sorted);
  if (x && typeof x === 'object')
    return Object.fromEntries(
      Object.keys(x)
        .sort()
        .map((k) => [k, sorted(x[k])]),
    );
  return x;
}
