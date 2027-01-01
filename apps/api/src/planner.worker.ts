/**
 * All exact calculation runs here, never on the request thread.
 * One-shot mode (workerData.kind): plan, edits, verify, analysis.
 * Desk mode (no workerData.kind): stays alive, keeps planners warm and answers questions about single states.
 */
import { parentPort, workerData } from 'node:worker_threads';
import { Planner, greedy, pair, placements, uninterrupted } from '../../../packages/engine/planner';
import { minimumEdits } from '../../../packages/engine/edits';
import { Pose, Score } from '../../../packages/engine/core';
import { Model } from '../../../packages/engine/model';
import { verify } from '../../../packages/verifier/verify';
import { apply, auditPerformance, dark } from './show.logic';

const port = parentPort!;

function once() {
  const { kind, score, model, certificate } = workerData;
  if (kind === 'edits') return minimumEdits(score, model, 90_000);
  if (kind === 'verify') return verify(score, model, certificate);
  const path = kind === 'analysis' || kind === 'plan' ? uninterrupted(score) : null;
  const distance = greedy(score);
  if (kind === 'analysis') return { placements: placements(score), uninterrupted: { feasible: !!path, targets: path }, distanceDirector: distance };
  const started = performance.now();
  const planner = new Planner(score, model);
  const cert = planner.policy() ?? planner.refutation();
  return {
    certificate: cert,
    memo: planner.memo,
    distance,
    uninterruptedFeasible: !!path,
    stats: {
      statesExplored: planner.memo.size,
      elapsedMs: Math.round(performance.now() - started),
      processPeakRssMb: Math.round(process.resourceUsage().maxRSS / 1024),
    },
  };
}

interface Question {
  id: number;
  kind: 'state' | 'queue' | 'audit';
  hash: string;
  score: Score;
  model: Model;
  beat: number;
  pose: Pose;
  used: boolean;
  target?: Pose;
  journal?: any[];
}
const planners = new Map<string, Planner>();
function answer(q: Question) {
  const key = `${q.hash}:${q.model.version}`;
  let p = planners.get(key);
  if (!p) {
    if (planners.size >= 20) planners.delete(planners.keys().next().value!);
    planners.set(key, (p = new Planner(q.score, q.model)));
  }
  if (q.kind === 'queue') return { admissible: p.isAdmissible(q.beat, q.pose, q.used, q.target!), preferred: p.solve(q.beat, q.pose, q.used).best };
  if (q.kind === 'audit') {
    // replay the accepted inputs from the opening and re-check every beat
    let s = dark();
    for (const input of q.journal!) s = apply(s, input, { scoreHash: q.hash, planner: p });
    return { problem: auditPerformance(s, p), history: s.history };
  }
  const best = p.solve(q.beat, q.pose, q.used);
  return {
    preferred: best.best,
    value: pair(best.v),
    counts: p.counts(q.beat, q.pose, q.used),
    outcomes: best.best
      ? p.outcomes(q.beat, q.pose, q.used, best.best).map((o) => ({
          ...o,
          nextTarget: q.beat + 1 < p!.H ? p!.solve(q.beat + 1, o.pose, q.used || o.stall >= 0).best : null,
        }))
      : [],
  };
}

if (workerData?.kind) {
  try {
    port.postMessage({ result: once() });
  } catch (e) {
    port.postMessage({ error: (e as Error).message });
  }
} else
  port.on('message', (q: Question) => {
    try {
      port.postMessage({ id: q.id, result: answer(q) });
    } catch (e) {
      port.postMessage({ id: q.id, error: (e as Error).message });
    }
  });
