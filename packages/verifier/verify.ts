/**
 * Independent certificate verifier. Deliberately imports nothing from packages/engine:
 * geometry, transitions, model inference, scoring and the optimum are re-implemented here.
 */
type P = number[];
const coord = (n: number) => [n % 3, ((n / 3) | 0) % 3, (n / 9) | 0];
const BIG = Infinity;

function readScore(raw: any) {
  const cues = new Map<number, string[]>();
  for (const c of raw.cues) {
    const o: any = Array.isArray(c) ? {} : Object.fromEntries(Object.entries(c).map(([k, v]) => [k.toLowerCase(), v]));
    const beat = Array.isArray(c) ? c[0] : (o.beat ?? o.t);
    let sets: any = Array.isArray(c) ? (c.length === 2 ? c[1] : c.slice(1)) : (o.masks ?? o.dark ?? o.pixels ?? o.screens ?? o.shadows ?? o);
    if (!Array.isArray(sets)) {
      const q: any = Object.fromEntries(Object.entries(sets).map(([k, v]) => [k.toLowerCase(), v]));
      sets = [q.east, q.west, q.roof];
    }
    cues.set(
      beat,
      (sets as number[][]).map((s) => [...s].sort((a, b) => a - b).join('.')),
    );
  }
  return { home: raw.home as P, blocked: new Set<number>(raw.blocked), haze: raw.haze as number[], seal: raw.seal as number[], cues };
}
type S = ReturnType<typeof readScore>;
const image = (pose: P, f: (c: number[]) => number) =>
  Array.from(new Set(pose.map((n) => f(coord(n)))))
    .sort((a, b) => a - b)
    .join('.');
const screens = [(c: number[]) => c[0] + 3 * c[2], (c: number[]) => c[1] + 3 * c[2], (c: number[]) => c[0] + 3 * c[1]];
const mark = (n: number) => {
  const [x, y, z] = coord(n);
  return x + y + 5 * z;
};

function badMotion(s: S, a: P, b: P): boolean {
  if (new Set(b).size < b.length || b.some((c) => s.blocked.has(c))) return true;
  for (let i = 0; i < a.length; i++)
    for (let j = 0; j < i; j++) {
      // unit moves: minimise the squared distance of the linear relative path over [0,1]
      const p = coord(a[i]).map((v, k) => v - coord(a[j])[k]);
      const q = coord(b[i]).map((v, k) => v - coord(b[j])[k]);
      const d = q.map((v, k) => v - p[k]);
      const dd = d.reduce((t, v) => t + v * v, 0);
      const u = dd ? Math.min(1, Math.max(0, -p.reduce((t, v, k) => t + v * d[k], 0) / dd)) : 0;
      if (p.reduce((t, v, k) => t + (v + u * d[k]) ** 2, 0) < 1e-12) return true;
    }
  return false;
}
function badState(s: S, t: number, prev: P | null, cur: P): boolean {
  const want = s.cues.get(t);
  if (want && screens.some((f, i) => image(cur, f) !== want[i])) return true;
  const dark = new Set([...(prev ?? []), ...cur].map(mark));
  if (s.seal.every((m) => dark.has(m))) return true;
  return t === s.haze.length && cur.join() !== s.home.join();
}
function probability(m: any, x: number[]) {
  if (m.type === 'constant') return m.params.p;
  const z = x.map((v, i) => (v - m.params.mean[i]) / m.params.scale[i]);
  if (m.type === 'logistic') return 1 / (1 + Math.exp(-z.reduce((t, v, i) => t + v * m.params.weights[i], m.params.bias)));
  const like = m.params.classes.map(
    (k: any) =>
      k.prior * z.reduce((t: number, v: number, i: number) => (t * Math.exp(-((v - k.mean[i]) ** 2) / (2 * k.var[i]))) / Math.sqrt(2 * Math.PI * k.var[i]), 1),
  );
  return like[1] / (like[0] + like[1]);
}
function cost(s: S, m: any, t: number, from: P, target: P, to: P): [number, number] {
  let energy = 0,
    moved = 0;
  from.forEach((c, i) => {
    if (target[i] !== c) energy += Math.abs(target[i] - c) === 9 ? 2 : 1;
    if (to[i] !== c) moved++;
  });
  const p = probability(m, [20 * new Set(to.map(mark)).size, 100 - 20 * moved, s.haze[t - 1]]);
  return [energy, Math.round(1000 * (1 - p))];
}
function neighbours(n: number) {
  const a = coord(n);
  return Array.from({ length: 18 }, (_, m) => m).filter((m) => coord(m).reduce((t, v, k) => t + Math.abs(v - a[k]), 0) === 1);
}
function instructions(s: S, from: P): P[] {
  const out: P[] = [from];
  from.forEach((c, i) =>
    neighbours(c).forEach((a) => {
      const one = from.map((v, k) => (k === i ? a : v));
      out.push(one);
      for (let j = i + 1; j < from.length; j++) neighbours(from[j]).forEach((b) => out.push(one.map((v, k) => (k === j ? b : v))));
    }),
  );
  return out.filter((t) => !badMotion(s, from, t)).sort(compareTo);
}
function realisations(from: P, target: P, used: boolean) {
  const out = [{ stall: -1, to: target }];
  if (!used)
    from.forEach((c, i) => {
      if (target[i] !== c) out.push({ stall: i, to: target.map((v, k) => (k === i ? c : v)) });
    });
  return out;
}
const N = 1_000_000;
function optimiser(s: S, m: any) {
  const memo = new Map<string, number>();
  const value = (t: number, pose: P, used: boolean): number => {
    if (t === s.haze.length) return pose.join() === s.home.join() ? 0 : BIG;
    const key = `${t}:${pose}:${used ? 1 : 0}`;
    let best = memo.get(key);
    if (best !== undefined) return best;
    best = BIG;
    const far = pose.some((c, i) => coord(c).reduce((d, v, k) => d + Math.abs(v - coord(s.home[i])[k]), 0) > s.haze.length - t);
    if (!far) {
      // cheapest first: requested energy alone is a lower bound on an instruction's value
      const ranked = instructions(s, pose).map((target) => ({ target, floor: cost(s, m, t + 1, pose, target, pose)[0] * N }));
      for (const { target, floor } of ranked.sort((a, b) => a.floor - b.floor)) {
        if (floor > best) break;
        let worst = 0;
        for (const { stall, to } of realisations(pose, target, used)) {
          if (badMotion(s, pose, to) || badState(s, t + 1, pose, to)) {
            worst = BIG;
            break;
          }
          const [e, l] = cost(s, m, t + 1, pose, target, to);
          worst = Math.max(worst, e * N + l + value(t + 1, to, used || stall >= 0));
          if (worst > best) break;
        }
        if (worst < best) best = worst;
      }
    }
    memo.set(key, best);
    return best;
  };
  return value;
}

export interface Verdict {
  ok: boolean;
  rejected?: string;
  checkedNodes: number;
  optimalityChecked: boolean;
}

export function verify(rawScore: unknown, model: any, cert: any, optimality = true): Verdict {
  let s: S;
  try {
    s = readScore(rawScore);
  } catch {
    return { ok: false, rejected: 'the score cannot be read', checkedNodes: 0, optimalityChecked: false };
  }
  const H = s.haze.length;
  const done = new Set<string>();
  let checked = 0;
  class Reject extends Error {}
  const need = (cond: unknown, msg: string) => {
    if (!cond) throw new Reject(msg);
  };
  const value = optimiser(s, model);
  try {
    need(cert && (cert.kind === 'success' || cert.kind === 'failure'), 'unknown certificate kind');
    const rootKey = `0:${s.home.join(',')}:0`;
    need(cert.root === rootKey, 'certificate is not rooted at the opening');
    const openingBad = badState(s, 0, null, s.home);
    if (cert.kind === 'failure' && cert.opening) {
      need(openingBad, 'claimed opening violation does not exist');
      return { ok: true, checkedNodes: 0, optimalityChecked: true };
    }
    need(!openingBad || cert.kind === 'failure', 'success claimed from an illegal opening');
    const walk = (key: string, t: number, pose: P, used: boolean): [number, number] => {
      need(key === `${t}:${pose.join(',')}:${used ? 1 : 0}`, `edge ${key} does not match the realised state`);
      const node = cert.nodes[key];
      need(node, `absent branch: ${key}`);
      need(node.t === t && node.pose.join() === pose.join() && node.used === used, `node ${key} misdescribes its state`);
      if (done.has(key)) return node.value ?? [0, 0];
      checked++;
      if (cert.kind === 'success') {
        need(
          instructions(s, pose).some((x) => x.join() === node.target.join()),
          `${key}: illegal instruction`,
        );
        const expect = realisations(pose, node.target, used);
        need(node.outcomes.length === expect.length, `${key}: absent branch (expected ${expect.length} outcomes)`);
        let worst: [number, number] = [-1, -1];
        for (const { stall, to } of expect) {
          const o = node.outcomes.find((x: any) => x.stall === stall);
          need(o, `${key}: absent branch for stall ${stall}`);
          need(o.pose.join() === to.join(), `${key}: wrong realised pose for stall ${stall}`);
          need(!badMotion(s, pose, to) && !badState(s, t + 1, pose, to), `${key}: stall ${stall} violates an obligation`);
          const c = cost(s, model, t + 1, pose, node.target, to);
          need(o.immediate[0] === c[0] && o.immediate[1] === c[1], `${key}: immediate cost for stall ${stall} should be (${c})`);
          const u = used || stall >= 0;
          const rest = t + 1 === H ? [0, 0] : walk(o.next, t + 1, to, u);
          need(o.next === `${t + 1}:${to.join(',')}:${u ? 1 : 0}`, `${key}: successor key is wrong`);
          const sum: [number, number] = [c[0] + rest[0], c[1] + rest[1]];
          if (sum[0] > worst[0] || (sum[0] === worst[0] && sum[1] > worst[1])) worst = sum;
        }
        need(node.value[0] === worst[0] && node.value[1] === worst[1], `${key}: claimed value (${node.value}) is not the worst outcome (${worst})`);
        if (optimality) {
          const opt = value(t, pose, used);
          need(opt === worst[0] * N + worst[1], `${key}: not optimal (optimum is ${Math.floor(opt / N)},${opt % N})`);
          for (const x of instructions(s, pose)) {
            if (x.join() === node.target.join()) break;
            if (compareTo(x, node.target) > 0) continue;
            if (cost(s, model, t + 1, pose, x, pose)[0] * N > opt) continue; // energy alone already exceeds the optimum
            let w = 0;
            for (const { stall, to } of realisations(pose, x, used)) {
              if (badMotion(s, pose, to) || badState(s, t + 1, pose, to)) {
                w = BIG;
                break;
              }
              const c = cost(s, model, t + 1, pose, x, to);
              w = Math.max(w, c[0] * N + c[1] + value(t + 1, to, used || stall >= 0));
              if (w > opt) break;
            }
            need(w !== opt, `${key}: tie-break violated, ${x} precedes ${node.target}`);
          }
        }
      } else {
        need(t < H, `${key}: failure node beyond the closing beat`);
        const options = instructions(s, pose);
        for (const x of options) {
          const r = node.refutations.find((q: any) => q.target.join() === x.join());
          need(r, `${key}: instruction ${x} is not refuted`);
          const hit = realisations(pose, x, used).find((q) => q.stall === r.stall);
          need(hit, `${key}: outcome ${r.stall} is not permitted`);
          const broken = badMotion(s, pose, hit!.to) || badState(s, t + 1, pose, hit!.to);
          if (r.violation) need(broken, `${key}: claimed violation for ${x} does not occur`);
          else {
            need(!broken && t + 1 < H && r.next, `${key}: refutation of ${x} has no checkable end`);
            walk(r.next, t + 1, hit!.to, used || r.stall >= 0);
          }
        }
        need(node.refutations.length === options.length, `${key}: refutes an instruction that does not exist`);
      }
      done.add(key); // every edge increases the beat, so the graph cannot contain a cycle
      return node.value ?? [0, 0];
    };
    const root = walk(rootKey, 0, s.home, false);
    if (cert.kind === 'success') need(cert.guaranteed[0] === root[0] && cert.guaranteed[1] === root[1], 'guaranteed pair differs from the root value');
    if (cert.kind === 'success') {
      // follow a claimed branch through the (already checked) nodes and add up its cost
      const follow = (steps: any[], stallOf: (x: any) => number, name: string) => {
        need(Array.isArray(steps) && steps.length === H, `${name} does not cover every beat`);
        let key = rootKey;
        const sum = [0, 0];
        for (const [i, x] of steps.entries()) {
          const node = cert.nodes[key];
          const o = node.outcomes.find((q: any) => q.stall === stallOf(x));
          need(o && x.t === i + 1 && x.target.join() === node.target.join() && x.pose.join() === o.pose.join(), `${name} leaves the policy at beat ${i + 1}`);
          sum[0] += o.immediate[0];
          sum[1] += o.immediate[1];
          key = o.next;
        }
        return sum;
      };
      const w = follow(cert.worstPath, (x) => x.stall, 'worst path');
      need(w[0] === root[0] && w[1] === root[1], `worst path costs (${w}), not the guaranteed pair`);
      const f = follow(cert.uninterrupted?.path, () => -1, 'uninterrupted path');
      need(f.join() === cert.uninterrupted.total.join(), `uninterrupted total should be (${f})`);
    }
    for (const k of Object.keys(cert.nodes)) need(done.has(k), `unreachable claim: ${k}`);
    return { ok: true, checkedNodes: checked, optimalityChecked: cert.kind === 'failure' || optimality };
  } catch (e) {
    return { ok: false, rejected: (e as Error).message, checkedNodes: checked, optimalityChecked: false };
  }
}
function compareTo(a: P, b: P) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}
