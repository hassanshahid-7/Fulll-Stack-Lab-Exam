/** Expected values are worked by hand from the exam rules, not produced by the code under test. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  east,
  west,
  roof,
  wallMark,
  project,
  visibleWall,
  breach,
  targetProblem,
  energyOf,
  parseScore,
  Score,
  movers,
  realise,
  features,
} from '../../packages/engine/core';
import { lossOf, predict } from '../../packages/engine/model';
import { Planner, guaranteed, placements, uninterrupted, greedy } from '../../packages/engine/planner';
import { minimumEdits, applyEdits, compareEdits } from '../../packages/engine/edits';
import { verify } from '../../packages/verifier/verify';

const model = JSON.parse(readFileSync('ml/model.json', 'utf8'));
const load = (n: string) => parseScore(JSON.parse(readFileSync(`data/${n}.json`, 'utf8')));
const open: Score = { title: 't', home: [0, 2, 16], blocked: [], haze: [0, 0, 0, 0], seal: [0, 1, 2], cues: [] };
const tiny: Score = { title: 'tiny', home: [0, 8], blocked: [4], haze: [3, 9, 4, 1], seal: [9], cues: [] };
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

test('projections of cell 13 (x1 y1 z1)', () => assert.deepEqual([east(13), west(13), roof(13), wallMark(13)], [4, 4, 4, 7]));
test('cubes on one ray cast a single dark pixel', () => assert.deepEqual(project([0, 9])[2], [0]));
test('caretaker: the union shows the seal although neither frame does', () => {
  assert.equal(breach([0, 1, 2], visibleWall(null, [0, 2, 16])), false);
  assert.equal(breach([0, 1, 2], visibleWall(null, [3, 2, 16])), false);
  assert.deepEqual(visibleWall([0, 2, 16], [3, 2, 16]), [0, 1, 2, 8]);
  assert.equal(breach([0, 1, 2], visibleWall([0, 2, 16], [3, 2, 16])), true);
});
test('caretaker: with A stalled there is no breach', () => assert.equal(breach([0, 1, 2], visibleWall([0, 2, 16], realise([0, 2, 16], [3, 2, 16], 0))), false));
test('exchange of positions is rejected', () => assert.match(targetProblem(open, [0, 1, 16], [1, 0, 16])!, /exchange/));
test('following into a vacated cell is legal', () => {
  assert.equal(targetProblem(open, [0, 1, 16], [1, 2, 16]), null);
  assert.equal(targetProblem(open, [0, 1, 16], [1, 4, 16]), null);
});
test('duplicate destination, diagonal and third mover are rejected', () => {
  assert.ok(targetProblem(open, [0, 2, 16], [1, 1, 16]));
  assert.ok(targetProblem(open, [0, 2, 16], [4, 2, 16]));
  assert.ok(targetProblem(open, [0, 2, 16], [1, 5, 15]));
});
test('blocked cells and lattice bounds are enforced', () => {
  assert.match(targetProblem(tiny, [1, 8], [4, 8])!, /blocked/);
  assert.match(targetProblem(tiny, [1, 8], [-2, 8])!, /lattice/);
});
test('a stall that causes a collision makes the instruction unusable', () => {
  // A follows B; if B stalls, A would land on B
  assert.equal(targetProblem(open, [0, 1, 16], [1, 2, 16]), null);
  const p = new Planner({ ...open, home: [0, 1], seal: [9] }, model);
  assert.equal(p.isAdmissible(0, [0, 1], false, [1, 2]), false);
});
test('energy: horizontal 1, vertical 2, charged for the request', () => assert.equal(energyOf([0, 1], [9, 4]), 3));
test('stall changes focus but not requested movers', () => {
  assert.deepEqual(movers([0, 2], [1, 5]), [0, 1]);
  assert.equal(features(tiny, 1, [0, 8], realise([0, 8], [1, 7], 0)).focus, 80);
});
test('loss rounds halves upward', () => assert.deepEqual([lossOf(1), lossOf(0.5), lossOf(0.9375), lossOf(0)], [0, 500, 63, 1000]));
test('logistic prediction matches a hand calculation', () => {
  const m: any = { type: 'logistic', params: { mean: [0, 0, 0], scale: [1, 1, 1], bias: 0, weights: [0, 0, 0] } };
  assert.equal(predict(m, { contrast: 20, focus: 100, haze: 5 }), 0.5);
});
test('score validation reports duplicates and unknown fields', () => {
  assert.throws(() => parseScore({ ...tiny, home: [0, 0] }), /duplicate/);
  assert.throws(() => parseScore({ ...tiny, extra: 1 }), /unknown field/);
  assert.throws(() => parseScore({ ...tiny, cues: [{ beat: 1, masks: [[0, 0], [], []] }] }), /duplicate/);
});
test('score limits: beats, cubes and blocked cells', () => {
  assert.throws(() => parseScore({ ...tiny, haze: [1, 1, 1] }));
  assert.throws(() => parseScore({ ...tiny, home: [0] }));
  assert.throws(() => parseScore({ ...tiny, blocked: [1, 2, 3, 4, 5] }));
});
test('an unattainable cue is well formed and reaches feasibility', () => {
  const s = parseScore({ ...tiny, cues: [{ beat: 1, masks: [[0, 5], [0, 5], [0]] }] });
  assert.equal(guaranteed(s, model), false);
});
test('placements keep labelled and occupied counts apart', () => {
  const s = { ...tiny, blocked: [], cues: [{ beat: 2, masks: project([0, 8]) }] };
  const [p] = placements(s);
  assert.equal(p.assignments, p.sets * 2);
});
test('opening with an immediate seal is refuted', () => {
  const s = { ...tiny, seal: [0] };
  const cert = new Planner(s, model).refutation()!;
  assert.equal(verify(s, model, cert).ok, true);
});
for (const name of ['orbit', 'tide'])
  test(`${name}: success certificate passes the independent verifier (optimality included)`, () => {
    const s = load(name);
    const planner = new Planner(s, model);
    const cert = planner.policy() ?? planner.refutation()!;
    const v = verify(s, model, clone(cert));
    assert.equal(v.ok, true, v.rejected);
  });
test('seeded small shows: planner and independent optimiser agree', () => {
  let seed = 99;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 12; i++) {
    const a = rnd(18),
      b = (a + 1 + rnd(17)) % 18;
    const s: Score = {
      title: 'r',
      home: [a, b],
      blocked: [],
      haze: [rnd(26), rnd(26), rnd(26), rnd(26)],
      seal: [rnd(10), rnd(10)].filter((v, k, x) => x.indexOf(v) === k),
      cues: [],
    };
    const p = new Planner(s, model);
    const cert = p.policy() ?? p.refutation()!;
    const v = verify(s, model, clone(cert));
    assert.equal(v.ok, true, `case ${i}: ${v.rejected}`);
  }
});
const success = () => {
  const s = tiny;
  return { s, cert: clone(new Planner(s, model).policy()!) as any };
};
test('tamper: altered value is rejected', () => {
  const { s, cert } = success();
  cert.nodes[cert.root].value[1] += 1;
  assert.equal(verify(s, model, cert).ok, false);
});
test('tamper: a removed outcome is an absent branch', () => {
  const { s, cert } = success();
  cert.nodes[cert.root].outcomes.pop();
  assert.match(verify(s, model, cert).rejected!, /absent branch|outcome/);
});
test('tamper: an unreachable node is rejected', () => {
  const { s, cert } = success();
  cert.nodes['5:1,2:0'] = { t: 5, pose: [1, 2], used: false, target: [1, 2], value: [0, 0], outcomes: [] };
  assert.match(verify(s, model, cert).rejected!, /unreachable/);
});
test('failure certificate verifies and a missing refutation is rejected', () => {
  const s = parseScore({ ...tiny, cues: [{ beat: 1, masks: [[0, 5], [0, 5], [0]] }] });
  const cert = clone(new Planner(s, model).refutation()!) as any;
  assert.equal(verify(s, model, cert).ok, true);
  cert.nodes[cert.root].refutations.pop();
  assert.match(verify(s, model, cert).rejected!, /not refuted/);
});
test('minimum edits: proposal is guaranteed and no earlier single toggle works', () => {
  const s = load('orbit');
  const broken = applyEdits(s, [[s.cues[0].beat, 2, s.cues[0].masks[2][0]]]);
  const r = minimumEdits(broken, model);
  assert.ok(r.possible);
  if (!r.possible) return;
  assert.equal(guaranteed(r.revised, model), true);
  if (guaranteed(s, model)) assert.ok(r.size <= 1);
  if (r.size === 1)
    for (const c of broken.cues)
      for (let sc = 0; sc < 3; sc++)
        for (let px = 0; px < (sc === 2 ? 9 : 6); px++) {
          const e: [number, number, number] = [c.beat, sc, px];
          if (compareEdits([e], r.edits) < 0) assert.equal(guaranteed(applyEdits(broken, [e]), model), false);
        }
});
test('uninterrupted feasibility and distance director run on the public scores', () => {
  for (const n of ['orbit', 'tide']) {
    assert.equal(uninterrupted(load(n)) !== null || !guaranteed(load(n), model), true);
    assert.equal(greedy(load(n)).trace.length, load(n).haze.length);
  }
});
test('tamper: a forged worst path or uninterrupted total is rejected', () => {
  const a = success();
  a.cert.worstPath.pop();
  assert.match(verify(a.s, model, a.cert).rejected!, /worst path/);
  const b = success();
  b.cert.uninterrupted.total[1] += 5;
  assert.match(verify(b.s, model, b.cert).rejected!, /uninterrupted total/);
});
test('cue spellings are read the same way by the engine and the verifier', () => {
  const s = load('orbit');
  const shapes: ((c: any) => any)[] = [
    (c: any) => ({ beat: c.beat, masks: { east: c.masks[0], west: c.masks[1], roof: c.masks[2] } }),
    (c: any) => ({ beat: c.beat, East: c.masks[0], West: c.masks[1], Roof: c.masks[2] }),
    (c: any) => ({ beat: c.beat, dark: c.masks }),
    (c: any) => [c.beat, c.masks],
  ];
  const cert = JSON.parse(JSON.stringify(new Planner(s, model).policy()));
  for (const f of shapes) {
    const raw = { ...s, cues: s.cues.map(f) };
    assert.deepEqual(parseScore(raw).cues, s.cues);
    assert.equal(verify(raw, model, cert).ok, true);
  }
});
test('a cue that gives its pixels twice is refused', () =>
  assert.throws(() => parseScore({ ...tiny, cues: [{ beat: 1, masks: [[], [], []], east: [0] }] }), /twice/));
