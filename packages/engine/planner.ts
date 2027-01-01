/** Exact minimax over (beat, labelled pose, stall used). */
import {
  Pose,
  Score,
  allTargets,
  compareTargets,
  energyOf,
  features,
  legalTargets,
  manhattan,
  motionProblem,
  movers,
  obligations,
  project,
  realise,
  sameSet,
  cueAt,
} from './core';
import { Model, lossOf, predict } from './model';

export const K = 1_000_000; // value = energy*K + loss; total loss <= 8000
export const FAIL = Number.POSITIVE_INFINITY;
export const pair = (v: number) => (v === FAIL ? null : [Math.floor(v / K), v % K]);
export interface Solved {
  v: number;
  best: Pose | null;
}
export interface Node {
  t: number;
  pose: Pose;
  used: boolean;
  target: Pose;
  value: number[];
  outcomes: { stall: number; pose: Pose; immediate: number[]; next: string }[];
}
export const keyOf = (t: number, pose: Pose, used: boolean) => `${t}:${pose.join(',')}:${used ? 1 : 0}`;

export class Planner {
  readonly H: number;
  memo = new Map<string, Solved>();
  private targets = new Map<string, { target: Pose; energy: number; ms: number[] }[]>();
  private losses = new Map<string, number>();
  constructor(
    readonly score: Score,
    readonly model: Model,
    memo?: Map<string, Solved>,
  ) {
    this.H = score.haze.length;
    if (memo) this.memo = memo;
  }
  private movesFrom(pose: Pose) {
    const k = pose.join(',');
    let v = this.targets.get(k);
    if (!v) {
      v = legalTargets(this.score, pose)
        .map((target) => ({ target, energy: energyOf(pose, target), ms: movers(pose, target) }))
        .sort((a, b) => a.energy - b.energy || compareTargets(a.target, b.target));
      this.targets.set(k, v);
    }
    return v;
  }
  loss(t: number, from: Pose, to: Pose): number {
    const f = features(this.score, t, from, to);
    const k = `${f.contrast}|${f.focus}|${f.haze}`;
    let v = this.losses.get(k);
    if (v === undefined) this.losses.set(k, (v = lossOf(predict(this.model, f))));
    return v;
  }
  /** Reason why the realised motion from beat t-1 to t breaks an obligation, or null. */
  violation(t: number, from: Pose, to: Pose): string | null {
    return motionProblem(this.score, from, to) ?? obligations(this.score, t, from, to)[0] ?? null;
  }
  private reachable(t: number, pose: Pose) {
    return pose.every((c, i) => manhattan(c, this.score.home[i]) <= this.H - t);
  }
  /** Worst-case value of one instruction; FAIL if any permitted outcome loses. Stops early above `bound`. */
  evaluate(t: number, pose: Pose, used: boolean, target: Pose, energy: number, ms: number[], bound = FAIL): number {
    let worst = 0;
    const outcomes = used ? [-1] : [-1, ...ms];
    for (const stall of outcomes) {
      const to = stall < 0 ? target : realise(pose, target, stall);
      if (this.violation(t + 1, pose, to)) return FAIL;
      const rest = this.solve(t + 1, to, used || stall >= 0).v;
      if (rest === FAIL) return FAIL;
      const v = energy * K + this.loss(t + 1, pose, to) + rest;
      if (v > worst) worst = v;
      if (worst > bound) return worst;
    }
    return worst;
  }
  solve(t: number, pose: Pose, used: boolean): Solved {
    if (t === this.H) return { v: pose.every((c, i) => c === this.score.home[i]) ? 0 : FAIL, best: null };
    const key = keyOf(t, pose, used);
    let r = this.memo.get(key);
    if (r) return r;
    let v = FAIL,
      best: Pose | null = null;
    if (this.reachable(t, pose)) {
      for (const m of this.movesFrom(pose)) {
        if (m.energy * K > v) break; // sorted by energy: nothing later can improve
        const val = this.evaluate(t, pose, used, m.target, m.energy, m.ms, v);
        if (val < v || (val === v && val !== FAIL && compareTargets(m.target, best!) < 0)) {
          v = val;
          best = m.target;
        }
      }
    }
    r = { v, best };
    this.memo.set(key, r);
    return r;
  }
  private wins = new Map<string, boolean>();
  /** Feasibility only: stops at the first instruction all of whose outcomes can still succeed. */
  winning(t: number, pose: Pose, used: boolean): boolean {
    if (t === this.H) return pose.every((c, i) => c === this.score.home[i]);
    const key = keyOf(t, pose, used);
    const solved = this.memo.get(key);
    if (solved) return solved.v !== FAIL;
    let w = this.wins.get(key);
    if (w === undefined) {
      w = this.reachable(t, pose) && this.movesFrom(pose).some((m) => this.safe(t, pose, used, m.target, m.ms));
      this.wins.set(key, w);
    }
    return w;
  }
  private safe(t: number, pose: Pose, used: boolean, target: Pose, ms: number[]): boolean {
    return (used ? [-1] : [-1, ...ms]).every((stall) => {
      const to = stall < 0 ? target : realise(pose, target, stall);
      return !this.violation(t + 1, pose, to) && this.winning(t + 1, to, used || stall >= 0);
    });
  }
  openingViolation() {
    return obligations(this.score, 0, null, this.score.home)[0] ?? null;
  }
  root(): Solved {
    return this.openingViolation() ? { v: FAIL, best: null } : this.solve(0, this.score.home, false);
  }
  isAdmissible(t: number, pose: Pose, used: boolean, target: Pose) {
    if (t >= this.H || motionProblem(this.score, pose, target)) return false;
    return this.safe(t, pose, used, target, movers(pose, target));
  }
  counts(t: number, pose: Pose, used: boolean) {
    if (t >= this.H) return { geometric: 0, admissible: 0 };
    const legal = this.movesFrom(pose);
    return { geometric: legal.length, admissible: legal.filter((m) => this.safe(t, pose, used, m.target, m.ms)).length };
  }
  outcomes(t: number, pose: Pose, used: boolean, target: Pose) {
    return (used ? [-1] : [-1, ...movers(pose, target)]).map((stall) => {
      const to = realise(pose, target, stall);
      return { stall, pose: to, immediate: [energyOf(pose, target), this.loss(t + 1, pose, to)], next: keyOf(t + 1, to, used || stall >= 0) };
    });
  }
  /** Success certificate: the preferred policy as a shared graph rooted at the opening. */
  policy() {
    const root = this.root();
    if (root.v === FAIL) return null;
    const nodes: Record<string, Node> = {};
    const visit = (t: number, pose: Pose, used: boolean) => {
      const key = keyOf(t, pose, used);
      if (t === this.H || nodes[key]) return;
      const s = this.solve(t, pose, used);
      const node: Node = { t, pose, used, target: s.best!, value: pair(s.v)!, outcomes: this.outcomes(t, pose, used, s.best!) };
      nodes[key] = node;
      for (const o of node.outcomes) visit(t + 1, o.pose, used || o.stall >= 0);
    };
    visit(0, this.score.home, false);
    const path: { t: number; target: Pose; stall: number; pose: Pose }[] = [];
    let key = keyOf(0, this.score.home, false);
    while (nodes[key]) {
      const n = nodes[key];
      const worst = n.outcomes.find((o) => {
        const rest = nodes[o.next]?.value ?? [0, 0];
        return (o.immediate[0] + rest[0]) * K + o.immediate[1] + rest[1] === n.value[0] * K + n.value[1];
      })!;
      path.push({ t: n.t + 1, target: n.target, stall: worst.stall, pose: worst.pose });
      key = worst.next;
    }
    const full: { t: number; target: Pose; pose: Pose }[] = [];
    const total = [0, 0];
    for (let k = keyOf(0, this.score.home, false); nodes[k];) {
      const o = nodes[k].outcomes[0];
      total[0] += o.immediate[0];
      total[1] += o.immediate[1];
      full.push({ t: nodes[k].t + 1, target: nodes[k].target, pose: o.pose });
      k = o.next;
    }
    return {
      kind: 'success' as const,
      root: keyOf(0, this.score.home, false),
      guaranteed: pair(root.v)!,
      nodes,
      worstPath: path,
      uninterrupted: { path: full, total },
    };
  }
  /** Failure certificate: every legal instruction at each losing state is refuted. */
  refutation() {
    const opening = this.openingViolation();
    if (opening) return { kind: 'failure' as const, opening, root: keyOf(0, this.score.home, false), nodes: {} };
    if (this.winning(0, this.score.home, false)) return null;
    const nodes: Record<string, { t: number; pose: Pose; used: boolean; refutations: { target: Pose; stall: number; violation?: string; next?: string }[] }> =
      {};
    const visit = (t: number, pose: Pose, used: boolean) => {
      const key = keyOf(t, pose, used);
      if (nodes[key]) return;
      const node = (nodes[key] = { t, pose, used, refutations: [] as any[] });
      for (const target of legalTargets(this.score, pose)) {
        const outs = used ? [-1] : [-1, ...movers(pose, target)];
        let found: any;
        for (const stall of outs) {
          const violation = this.violation(t + 1, pose, realise(pose, target, stall));
          if (violation) {
            found = { target, stall, violation };
            break;
          }
        }
        if (!found)
          for (const stall of outs) {
            const to = realise(pose, target, stall),
              u = used || stall >= 0;
            if (!this.winning(t + 1, to, u)) {
              found = { target, stall, next: keyOf(t + 1, to, u) };
              visit(t + 1, to, u);
              break;
            }
          }
        node.refutations.push(found);
      }
    };
    visit(0, this.score.home, false);
    return { kind: 'failure' as const, root: keyOf(0, this.score.home, false), nodes };
  }
}

/** Fast yes/no for the edit search and for reports. */
export const guaranteed = (s: Score, m: Model) => {
  const p = new Planner(s, m);
  return !p.openingViolation() && p.winning(0, s.home, false);
};

/** Is there a legal performance when nothing stalls? Returns the targets or null. */
export function uninterrupted(s: Score): Pose[] | null {
  if (obligations(s, 0, null, s.home).length) return null;
  const H = s.haze.length,
    dead = new Set<string>();
  const go = (t: number, pose: Pose): Pose[] | null => {
    if (t === H) return pose.every((c, i) => c === s.home[i]) ? [] : null;
    const k = `${t}:${pose}`;
    if (dead.has(k)) return null;
    if (pose.every((c, i) => manhattan(c, s.home[i]) <= H - t))
      for (const target of legalTargets(s, pose)) {
        if (obligations(s, t + 1, pose, target).length) continue;
        const rest = go(t + 1, target);
        if (rest) return [target, ...rest];
      }
    dead.add(k);
    return null;
  };
  return go(0, s.home);
}

/** All labelled assignments of n cubes to free cells. */
export function allPoses(n: number, blocked: number[]): Pose[] {
  const out: Pose[] = [],
    cur: number[] = [];
  const rec = () => {
    if (cur.length === n) {
      out.push([...cur]);
      return;
    }
    for (let c = 0; c < 18; c++)
      if (!cur.includes(c) && !blocked.includes(c)) {
        cur.push(c);
        rec();
        cur.pop();
      }
  };
  rec();
  return out;
}
export function placements(s: Score) {
  const poses = allPoses(s.home.length, s.blocked);
  return s.cues.map((cue) => {
    const ok = poses.filter((p) => project(p).every((m, i) => sameSet(m, cue.masks[i])));
    const sets = [...new Set(ok.map((p) => [...p].sort((a, b) => a - b).join(',')))];
    return { beat: cue.beat, sets: sets.length, assignments: ok.length, examples: sets.slice(0, 50).map((x) => x.split(',').map(Number)) };
  });
}

/** Comparison director: minimise Manhattan distance to a placement at the next cue, full execution only. */
export function greedy(s: Score) {
  const poses = allPoses(s.home.length, s.blocked);
  let pose = s.home;
  const trace: { t: number; target: Pose; violations: string[] }[] = [];
  for (let t = 0; t < s.haze.length; t++) {
    const next = s.cues.find((c) => c.beat > t);
    const goals = next ? poses.filter((p) => project(p).every((m, i) => sameSet(m, cueAt(s, next.beat)!.masks[i]))) : [s.home];
    const dist = (p: Pose) =>
      goals.reduce(
        (best, g) =>
          Math.min(
            best,
            g.reduce((d, c, i) => d + manhattan(p[i], c), 0),
          ),
        Infinity,
      );
    let target = pose,
      best = Infinity;
    for (const c of allTargets(pose)) {
      if (motionProblem(s, pose, c)) continue;
      const d = dist(c);
      if (d < best || (d === best && compareTargets(c, target) < 0)) {
        best = d;
        target = c;
      }
    }
    trace.push({ t: t + 1, target, violations: obligations(s, t + 1, pose, target) });
    pose = target;
  }
  return { trace, succeeds: trace.every((x) => !x.violations.length) };
}
