/** Tower geometry, score validation and one-beat transition rules. Pure functions, no I/O. */
export type Pose = number[];
export type Masks = [number[], number[], number[]];
export interface Cue {
  beat: number;
  masks: Masks;
}
export interface Score {
  title: string;
  home: Pose;
  blocked: number[];
  haze: number[];
  seal: number[];
  cues: Cue[];
}
export const LABELS = ['A', 'B', 'C', 'D'];
export const CELLS = 18;
export const SCREENS = ['East', 'West', 'Roof'] as const;
export const SCREEN_SIZE = [6, 6, 9];
export const xyz = (c: number) => [c % 3, Math.floor(c / 3) % 3, Math.floor(c / 9)] as const;
export const east = (c: number) => {
  const [x, , z] = xyz(c);
  return x + 3 * z;
};
export const west = (c: number) => {
  const [, y, z] = xyz(c);
  return y + 3 * z;
};
export const roof = (c: number) => {
  const [x, y] = xyz(c);
  return x + 3 * y;
};
export const wallMark = (c: number) => {
  const [x, y, z] = xyz(c);
  return x + y + 5 * z;
};
export const uniq = (a: number[]) => [...new Set(a)].sort((p, q) => p - q);
export const project = (pose: Pose): Masks => [uniq(pose.map(east)), uniq(pose.map(west)), uniq(pose.map(roof))];
export const wallSet = (pose: Pose) => uniq(pose.map(wallMark));
/** W(0) at the opening, W(t-1) union W(t) afterwards. */
export const visibleWall = (prev: Pose | null, cur: Pose) => uniq([...(prev ? wallSet(prev) : []), ...wallSet(cur)]);
export const sameSet = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]);
export const breach = (seal: number[], visible: number[]) => seal.length > 0 && seal.every((p) => visible.includes(p));
export const manhattan = (a: number, b: number) => {
  const p = xyz(a),
    q = xyz(b);
  return Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]);
};
export const cueAt = (s: Score, t: number) => s.cues.find((c) => c.beat === t);

export class ScoreError extends Error {
  constructor(public problems: string[]) {
    super(problems.join('; '));
  }
}

/**
 * Accepts the documented shape and common variants of a cue:
 *   {beat, east, west, roof} | {beat, masks:[e,w,r]} | [beat, e, w, r]
 * If the supplied data/*.json uses other names, this is the only function to adapt.
 */
const named = (v: any): unknown[] => {
  if (Array.isArray(v) || !v || typeof v !== 'object') return v;
  const low = Object.fromEntries(Object.entries(v).map(([k, x]) => [k.toLowerCase(), x]));
  return [low.east, low.west, low.roof];
};
export function parseScore(input: unknown): Score {
  const bad: string[] = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ScoreError(['score must be an object']);
  const o = input as Record<string, unknown>;
  const known = ['title', 'home', 'blocked', 'haze', 'seal', 'cues'];
  for (const k of Object.keys(o)) if (!known.includes(k)) bad.push(`unknown field "${k}"`);
  const ints = (v: unknown, name: string, lo: number, hi: number): number[] => {
    if (!Array.isArray(v) || v.some((n) => !Number.isInteger(n) || (n as number) < lo || (n as number) > hi)) {
      bad.push(`${name} must be an array of integers ${lo}..${hi}`);
      return [];
    }
    if (new Set(v).size !== v.length && name !== 'haze') bad.push(`${name} has duplicate entries`);
    return v as number[];
  };
  if (typeof o.title !== 'string' || !o.title.trim() || /[\u0000-\u001f]/.test(o.title)) bad.push('title must be plain non-empty text');
  const home = ints(o.home, 'home', 0, CELLS - 1);
  const blocked = ints(o.blocked, 'blocked', 0, CELLS - 1);
  const haze = Array.isArray(o.haze) && o.haze.every((h) => Number.isInteger(h) && h >= 0 && h <= 25) ? (o.haze as number[]) : [];
  if (!haze.length) bad.push('haze must be an array of integers 0..25');
  const seal = ints(o.seal, 'seal', 0, 9);
  if (!seal.length) bad.push('seal must be a non-empty set');
  if (home.length < 2 || home.length > 4) bad.push('home must list 2 to 4 cubes');
  if (haze.length && (haze.length < 4 || haze.length > 8)) bad.push('the score must have 4 to 8 beats');
  if (blocked.length > 4) bad.push('at most 4 blocked cells');
  if (home.some((c) => blocked.includes(c))) bad.push('an opening cube is on a blocked cell');
  const cues: Cue[] = [];
  if (!Array.isArray(o.cues)) bad.push('cues must be an array');
  else {
    let last = -1;
    o.cues.forEach((raw: any, i: number) => {
      let beat: unknown, m: unknown[];
      if (Array.isArray(raw)) {
        [beat, ...m] = raw;
        if (m.length === 1) m = named(m[0]);
      } else if (raw && typeof raw === 'object') {
        const low = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.toLowerCase(), v])) as any;
        const groups = ['masks', 'dark', 'pixels', 'screens', 'shadows'].filter((k) => k in low);
        const extra = Object.keys(low).filter((k) => !['beat', 't', 'masks', 'dark', 'pixels', 'screens', 'shadows', 'east', 'west', 'roof'].includes(k));
        if (extra.length) bad.push(`cue ${i} has unknown field(s) ${extra.join(',')}`);
        if (groups.length > 1 || (groups.length && ('east' in low || 'west' in low || 'roof' in low))) bad.push(`cue ${i} gives its pixels twice`);
        beat = low.beat ?? low.t;
        m = named(groups.length ? low[groups[0]] : low);
      } else {
        bad.push(`cue ${i} is malformed`);
        return;
      }
      if (!Number.isInteger(beat) || (beat as number) < 0 || (beat as number) > haze.length) bad.push(`cue ${i} beat is out of range`);
      if ((beat as number) <= last) bad.push('cues must appear in strictly increasing beat order');
      last = beat as number;
      if (!Array.isArray(m) || m.length !== 3) {
        bad.push(`cue ${i} needs three pixel sets`);
        return;
      }
      const masks = m.map((set, s) => [...ints(set, `cue ${i} ${SCREENS[s]}`, 0, SCREEN_SIZE[s] - 1)].sort((a, b) => a - b)) as Masks;
      cues.push({ beat: beat as number, masks });
    });
  }
  if (bad.length) throw new ScoreError(bad);
  return {
    title: o.title as string,
    home: [...home],
    blocked: [...blocked].sort((a, b) => a - b),
    haze: [...haze],
    seal: [...seal].sort((a, b) => a - b),
    cues,
  };
}

/** Why a requested target is not a legal instruction under full execution, or null. */
export function targetProblem(s: Score, from: Pose, target: Pose): string | null {
  if (target.length !== from.length) return 'target must name every cube';
  if (target.some((c) => !Number.isInteger(c) || c < 0 || c >= CELLS)) return 'outside the lattice';
  let moving = 0;
  for (let i = 0; i < from.length; i++) {
    const d = manhattan(from[i], target[i]);
    if (d > 1) return `cube ${LABELS[i]} must change one coordinate by one unit`;
    moving += d;
  }
  if (moving > 2) return 'at most two cubes may be instructed to move';
  return motionProblem(s, from, target);
}

/** Legality of a realised simultaneous motion: bounds already checked. */
export function motionProblem(s: Score, from: Pose, to: Pose): string | null {
  for (let i = 0; i < to.length; i++) if (s.blocked.includes(to[i])) return `cube ${LABELS[i]} would enter blocked cell ${to[i]}`;
  if (new Set(to).size !== to.length) return 'two cubes would share a cell';
  for (let i = 0; i < to.length; i++)
    for (let j = i + 1; j < to.length; j++) {
      if (from[i] === to[j] && from[j] === to[i] && from[i] !== to[i]) return `cubes ${LABELS[i]} and ${LABELS[j]} would exchange positions`;
      // centres: d(u) = d0 + u*(d1-d0); coincidence needs one u in [0,1] solving all three axes
      const a = xyz(from[i]),
        b = xyz(from[j]),
        c = xyz(to[i]),
        d = xyz(to[j]);
      let u: number | null = null,
        possible = true;
      for (let k = 0; k < 3 && possible; k++) {
        const d0 = a[k] - b[k],
          dv = c[k] - d[k] - d0;
        if (dv === 0) possible = d0 === 0;
        else {
          const r = -d0 / dv;
          if (r < 0 || r > 1 || (u !== null && u !== r)) possible = false;
          else u = r;
        }
      }
      if (possible) return `cubes ${LABELS[i]} and ${LABELS[j]} would collide in motion`;
    }
  return null;
}

export const movers = (from: Pose, target: Pose) => from.map((c, i) => (c !== target[i] ? i : -1)).filter((i) => i >= 0);
export const energyOf = (from: Pose, target: Pose) => from.reduce((e, c, i) => e + (c === target[i] ? 0 : xyz(c)[2] !== xyz(target[i])[2] ? 2 : 1), 0);
export const realise = (from: Pose, target: Pose, stall: number) => (stall < 0 ? [...target] : target.map((c, i) => (i === stall ? from[i] : c)));
export const features = (s: Score, t: number, from: Pose, to: Pose) => ({
  contrast: 20 * wallSet(to).length,
  focus: 100 - 20 * movers(from, to).length,
  haze: s.haze[t - 1],
});

/** Violations of the obligations that apply on reaching beat t. */
export function obligations(s: Score, t: number, prev: Pose | null, cur: Pose): string[] {
  const out: string[] = [];
  const cue = cueAt(s, t);
  if (cue) {
    const got = project(cur);
    got.forEach((g, i) => {
      if (!sameSet(g, cue.masks[i])) out.push(`${SCREENS[i]} differs from the cue at beat ${t}`);
    });
  }
  if (breach(s.seal, visibleWall(prev, cur))) out.push(`seal visible on the salt wall at beat ${t}`);
  if (t === s.haze.length && !cur.every((c, i) => c === s.home[i])) out.push('labels are not home at the closing beat');
  return out;
}

/** Every instruction with at most two unit moves (before legality filtering), in target order. */
export function allTargets(from: Pose): Pose[] {
  const nb = (c: number) => {
    const [x, y, z] = xyz(c),
      r: number[] = [];
    if (x > 0) r.push(c - 1);
    if (x < 2) r.push(c + 1);
    if (y > 0) r.push(c - 3);
    if (y < 2) r.push(c + 3);
    if (z > 0) r.push(c - 9);
    if (z < 1) r.push(c + 9);
    return r;
  };
  const out: Pose[] = [[...from]];
  for (let i = 0; i < from.length; i++)
    for (const a of nb(from[i])) {
      const one = [...from];
      one[i] = a;
      out.push(one);
      for (let j = i + 1; j < from.length; j++)
        for (const b of nb(from[j])) {
          const two = [...one];
          two[j] = b;
          out.push(two);
        }
    }
  return out.sort(compareTargets);
}
export function compareTargets(a: Pose, b: Pose) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}
export const legalTargets = (s: Score, from: Pose) => allTargets(from).filter((t) => !motionProblem(s, from, t));
