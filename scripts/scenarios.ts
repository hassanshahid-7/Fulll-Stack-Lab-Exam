/** npm run scenarios — runs every exam scenario offline and writes docs/evidence/. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Pose, Score, allTargets, targetProblem, parseScore, project, realise } from '../packages/engine/core';
import { Planner, greedy, guaranteed, pair, placements, uninterrupted } from '../packages/engine/planner';
import { applyEdits, minimumEdits } from '../packages/engine/edits';
import { verify } from '../packages/verifier/verify';
import { readCommands } from './commands';

const json = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const model = json('ml/model.json'),
  baseline = json('ml/baseline-model.json');
const out: any = { generated: new Date().toISOString(), model: model.version, standInData: readFileSync('data/orbit.json', 'utf8').includes('STAND-IN') };
mkdirSync('docs/evidence', { recursive: true });

function analyse(name: string, s: Score) {
  const planner = new Planner(s, model),
    started = Date.now();
  const cert: any = planner.policy() ?? planner.refutation();
  const elapsedMs = Date.now() - started;
  writeFileSync(`docs/evidence/${name}.certificate.json`, JSON.stringify(cert));
  writeFileSync(`docs/evidence/${name}.score.json`, JSON.stringify(s, null, 1));
  const v = verify(s, model, JSON.parse(JSON.stringify(cert)));
  return {
    feasible: cert.kind === 'success',
    guaranteed: cert.guaranteed ?? null,
    uninterruptedTotal: cert.uninterrupted?.total ?? null,
    uninterruptedFeasible: !!uninterrupted(s),
    placements: placements(s).map(({ beat, sets, assignments }) => ({ beat, sets, assignments })),
    statesExplored: planner.memo.size,
    elapsedMs,
    verifier: v,
  };
}
/** Record the beats of a command file without any server: which commands the agreement accepts. */
function rehearse(file: string, s: Score) {
  const p = new Planner(s, model);
  let pose = s.home,
    used = false,
    t = 0,
    pending: Pose | null = null;
  const log: any[] = [],
    targets: Pose[] = [],
    actual: Pose[] = [s.home],
    stalls: number[] = [];
  for (const c of readCommands(`data/${file}.json`)) {
    if (c.action === 'queue') {
      const ok = !pending && p.isAdmissible(t, pose, used, c.target!);
      log.push({ key: c.key, accepted: ok, preferred: ok && p.solve(t, pose, used).best?.join() === c.target!.join() });
      if (!ok) break;
      pending = c.target!;
    } else if (c.action === 'record' && pending) {
      const stall: number = c.stall ?? -1;
      const to = realise(pose, pending, stall);
      const violation = p.violation(t + 1, pose, to);
      log.push({ key: c.key, accepted: !violation, violation });
      targets.push(pending);
      stalls.push(stall);
      used = used || stall >= 0;
      pose = to;
      t++;
      pending = null;
      actual.push(pose);
    }
  }
  // same target arrays with no stall
  let q = s.home;
  const full = [s.home];
  const fullViolations: string[] = [];
  for (const [i, target] of targets.entries()) {
    const problem = targetProblem(s, q, target) ?? p.violation(i + 1, q, target);
    if (problem) {
      fullViolations.push(`beat ${i + 1}: ${problem}`);
      break; // later beats have no meaning once one is illegal
    }
    q = target;
    full.push(q);
  }
  const diverge = actual.findIndex((x, i) => i < full.length && x.join() !== full[i].join());
  const back = diverge < 0 ? -1 : actual.findIndex((x, i) => i > diverge && i < full.length && x.join() === full[i].join());
  let continuation: any = null;
  if (back >= 0 && back < s.haze.length)
    continuation = {
      afterStall: pair(p.solve(back, actual[back], true).v),
      uninterrupted: pair(p.solve(back, full[back], false).v),
      note: 'same pose, but a spent stall allowance changes the obligations that remain',
    };
  // earliest decision where the adaptive policy leaves the fixed sequence
  let x = s.home,
    u = false,
    adaptsAt: number | null = null;
  for (let i = 0; i < targets.length; i++) {
    if (p.solve(i, x, u).best?.join() !== targets[i].join()) {
      adaptsAt = i + 1;
      break;
    }
    x = realise(x, targets[i], stalls[i]);
    u = u || stalls[i] >= 0;
  }
  const firstCue = s.cues.find((c) => c.beat >= 1)?.beat ?? 1;
  const frame = (beat: number) => ({ beat, version: 1 + 2 * beat, pose: actual[beat], screens: actual[beat] ? project(actual[beat]) : null });
  return {
    log,
    targets,
    recorded: actual,
    sameTargetsUninterrupted: full,
    uninterruptedViolations: fullViolations,
    firstDivergenceBeat: diverge < 0 ? null : diverge,
    firstReturnBeat: back < 0 ? null : back,
    continuation,
    policyDiffersFromFixedSequenceAt: adaptsAt,
    frames: { opening: frame(0), firstPending: { version: 2, pose: s.home, target: targets[0] }, firstCue: frame(Math.min(firstCue, t)), curtain: frame(t) },
  };
}

const orbit = parseScore(json('data/orbit.json')),
  tide = parseScore(json('data/tide.json'));
out.twins = { ...analyse('orbit', orbit), comparison: greedy(orbit), premiere: rehearse('premiere', orbit) };
out.ferryman = { ...analyse('tide', tide), comparison: greedy(tide), encore: rehearse('encore', tide) };

const first = orbit.cues[0];
const matinee: Score = { ...orbit, title: `${orbit.title} matinee`, cues: [{ beat: 1, masks: first.masks }, ...orbit.cues.slice(1).filter((c) => c.beat > 1)] };
out.matinee = { ...analyse('matinee', matinee), concession: strip(concede(matinee)) };

const cue = tide.cues[0];
const pixel = [0, 1, 2, 3, 4, 5, 6, 7, 8].find((p) => !cue.masks[2].includes(p))!;
const revised = applyEdits(tide, [[cue.beat, 2, pixel]]);
out.ferrymanChallenge = {
  change: { beat: cue.beat, screen: 'Roof', pixel },
  ...analyse('ferryman-revised', revised),
  concession: strip(concede(revised)),
};

/** A seeded search for a score where distance alone fails although a guaranteed performance exists. */
{
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 5000; i++) {
    const cells = Array.from({ length: 18 }, (_, c) => c).sort(() => rnd(3) - 1);
    const home = cells.slice(0, 2);
    const seal = [...new Set([rnd(10), rnd(10)])].sort((a, b) => a - b);
    const blocked = cells.slice(2, 5).sort((a, b) => a - b);
    const s: Score = { title: 'Distance is not enough', home, blocked, haze: [3, 6, 2, 8, 5, 4, 9, 1], seal, cues: [] };
    let aimAt = home;
    for (let k = 0; k < 2; k++) {
      const options = allTargets(aimAt).filter((x) => !targetProblem(s, aimAt, x));
      aimAt = options[rnd(options.length)];
    }
    s.cues = [{ beat: 4, masks: project(aimAt) }];
    const g = greedy(s);
    if (g.succeeds || !guaranteed(s, model)) continue;
    writeFileSync('data/challenge-distance.json', JSON.stringify(s, null, 1));
    const c: any = new Planner(s, model).policy();
    const fixed = g.trace.map((t) => t.target);
    out.informativeDistanceCase = {
      file: 'data/challenge-distance.json',
      attempts: i + 1,
      distanceTargets: fixed,
      distanceViolations: g.trace.flatMap((t) => t.violations),
      policyGuarantee: c.guaranteed,
      policyTargets: c.uninterrupted.path.map((x: any) => x.target),
      firstDifferenceBeat: c.uninterrupted.path.findIndex((x: any, k: number) => x.target.join() !== fixed[k].join()) + 1,
    };
    break;
  }
}

const good: any = new Planner(orbit, model).policy()!;
const tampered = JSON.parse(JSON.stringify(good));
tampered.nodes[tampered.root].value[1] -= 1;
writeFileSync('docs/evidence/orbit.tampered.certificate.json', JSON.stringify(tampered));
out.tamper = { change: 'root claimed loss reduced by 1', verdict: verify(orbit, model, tampered) };

out.lightingComparison = [model, baseline].map((m) => {
  const c: any = new Planner(orbit, m).policy();
  return { model: m.version, guaranteed: c.guaranteed, firstTarget: c.nodes[c.root].target };
});
out.lightingNote =
  'Feasibility, admissibility and energy depend only on geometry. Loss totals and loss tie-breaks among equal-energy instructions depend on the model.';
function concede(s: Score): any {
  try {
    return minimumEdits(s, model);
  } catch (e) {
    return { possible: false, reason: (e as Error).message };
  }
}
function strip(r: any) {
  const { revised: _r, ...rest } = r;
  return rest;
}
writeFileSync('docs/evidence/scenarios.json', JSON.stringify(out, null, 2));
console.log(
  JSON.stringify({
    twins: out.twins.guaranteed,
    ferryman: out.ferryman.guaranteed,
    matinee: {
      feasible: out.matinee.feasible,
      uninterrupted: out.matinee.uninterruptedFeasible,
      edits: out.matinee.concession.edits ?? out.matinee.concession.reason,
    },
    ferrymanRevised: { feasible: out.ferrymanChallenge.feasible, edits: out.ferrymanChallenge.concession.edits ?? out.ferrymanChallenge.concession.reason },
    tamper: out.tamper.verdict.rejected,
    lighting: out.lightingComparison,
    diverge: [out.ferryman.encore.firstDivergenceBeat, out.ferryman.encore.firstReturnBeat],
  }),
);
