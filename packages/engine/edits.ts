/** Fewest pixel toggles giving a guaranteed performance; ties by sorted (beat, screen, pixel) list. */
import { Masks, Pose, SCREEN_SIZE, Score, manhattan, obligations, project } from './core';
import { Model } from './model';
import { allPoses, guaranteed, uninterrupted } from './planner';

export type Edit = [beat: number, screen: number, pixel: number];
export const compareEdits = (a: Edit[], b: Edit[]) => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) for (let k = 0; k < 3; k++) if (a[i][k] !== b[i][k]) return a[i][k] - b[i][k];
  return a.length - b.length;
};
const diff = (beat: number, want: Masks, got: Masks): Edit[] => {
  const out: Edit[] = [];
  for (let s = 0; s < 3; s++) for (let p = 0; p < SCREEN_SIZE[s]; p++) if (want[s].includes(p) !== got[s].includes(p)) out.push([beat, s, p]);
  return out;
};
export function applyEdits(s: Score, edits: Edit[]): Score {
  return {
    ...s,
    cues: s.cues.map((c) => ({
      beat: c.beat,
      masks: c.masks.map((set, i) => {
        const out = new Set(set);
        for (const [b, sc, p] of edits) if (b === c.beat && sc === i) out.has(p) ? out.delete(p) : out.add(p);
        return [...out].sort((x, y) => x - y);
      }) as Masks,
    })),
  };
}

export function minimumEdits(s: Score, model: Model, limitMs = 120_000) {
  const H = s.haze.length,
    started = Date.now();
  const bare = { ...s, cues: [] };
  if (!guaranteed(bare, model))
    return {
      possible: false as const,
      reason: 'no guarantee exists even with every cue removed; cue pixel edits cannot repair the wall/opening/movement constraints',
    };
  const poses = allPoses(s.home.length, s.blocked);
  // candidate images per cue: only poses reachable from home and able to return
  const options = s.cues.map((cue) => {
    const seen = new Map<string, { cost: number; edits: Edit[] }>();
    for (const p of poses as Pose[]) {
      if (!p.every((c, i) => manhattan(c, s.home[i]) <= Math.min(cue.beat, H - cue.beat))) continue;
      if (obligations({ ...bare, haze: s.haze }, cue.beat, null, p).some((v) => v.startsWith('seal'))) continue;
      const img = project(p),
        key = JSON.stringify(img);
      if (!seen.has(key)) {
        const edits = diff(cue.beat, cue.masks, img);
        seen.set(key, { cost: edits.length, edits });
      }
    }
    return [...seen.values()].sort((a, b) => a.cost - b.cost);
  });
  if (options.some((o) => !o.length)) return { possible: false as const, reason: 'a cue beat has no reachable image' };
  const min = options.reduce((t, o) => t + o[0].cost, 0);
  const max = options.reduce((t, o) => t + o[o.length - 1].cost, 0);
  const suffixMin = options.map((_, i) => options.slice(i + 1).reduce((t, o) => t + o[0].cost, 0));
  let tested = 0;
  for (let total = min; total <= max; total++) {
    const level: Edit[][] = [];
    const prefixOk = new Map<string, boolean>();
    const rec = (i: number, left: number, acc: Edit[]) => {
      if (Date.now() - started > limitMs) throw new Error('edit search time limit reached; no proposal is claimed');
      if (i === options.length) {
        if (left === 0) level.push(acc);
        return;
      }
      for (const o of options[i]) {
        if (o.cost + suffixMin[i] > left) break;
        const edits = acc.concat(o.edits);
        if (i + 1 < options.length) {
          // a prefix of cues that cannot even run uninterrupted is hopeless
          const k = JSON.stringify(edits) + i;
          let ok = prefixOk.get(k);
          if (ok === undefined) {
            const partial = applyEdits({ ...s, cues: s.cues.slice(0, i + 1) }, edits);
            prefixOk.set(k, (ok = uninterrupted(partial) !== null));
          }
          if (!ok) continue;
        }
        rec(i + 1, left - o.cost, edits);
      }
    };
    rec(0, total, []);
    level.sort(compareEdits);
    for (const edits of level) {
      if (Date.now() - started > limitMs) throw new Error('edit search time limit reached; no proposal is claimed');
      const revised = applyEdits(s, edits);
      if (!uninterrupted(revised)) continue;
      tested++;
      if (guaranteed(revised, model)) return { possible: true as const, size: total, edits, revised, tested, elapsedMs: Date.now() - started };
    }
  }
  return { possible: false as const, reason: 'no reachable cue images give a guarantee' };
}
