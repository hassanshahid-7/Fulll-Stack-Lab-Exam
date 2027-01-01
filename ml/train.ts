/** npm run train  — sessions 1-75 fit, 76-90 select, 91-140 final test. Deterministic. */
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Model, predict } from '../packages/engine/model';

const raw = readFileSync('data/studio.json', 'utf8');
const parsed = JSON.parse(raw);
const rows = (Array.isArray(parsed) ? parsed : parsed.observations).map((r: any) => ({
  session: Number(r.batch ?? r.session),
  contrast: +r.contrast,
  focus: +r.focus,
  haze: +r.haze,
  visible: +r.visible,
}));
type Row = (typeof rows)[number];
if (rows.some((r: Row) => !Number.isInteger(r.session) || ![0, 1].includes(r.visible)))
  throw new Error('unexpected studio.json format (need batch 1..140, contrast, focus, haze, visible)');
const part = (a: number, b: number): Row[] => rows.filter((r: Row) => r.session >= a && r.session <= b);
const X = (r: Row) => [r.contrast, r.focus, r.haze];

function standardise(d: Row[]) {
  const mean = [0, 1, 2].map((i) => d.reduce((s, r) => s + X(r)[i], 0) / d.length);
  const scale = [0, 1, 2].map((i) => Math.sqrt(d.reduce((s, r) => s + (X(r)[i] - mean[i]) ** 2, 0) / d.length) || 1);
  return { mean, scale };
}
const fit: Record<string, (d: Row[]) => Omit<Model, 'version'>> = {
  constant: (d) => ({ type: 'constant', features: ['contrast', 'focus', 'haze'], params: { p: d.reduce((s, r) => s + r.visible, 0) / d.length } }),
  logistic: (d) => {
    const { mean, scale } = standardise(d);
    const Z = d.map((r) => [1, ...X(r).map((v, i) => (v - mean[i]) / scale[i])]);
    const w = [0, 0, 0, 0];
    for (let it = 0; it < 3000; it++) {
      const g = [0, 0, 0, 0];
      Z.forEach((z, n) => {
        const e = 1 / (1 + Math.exp(-z.reduce((s, v, i) => s + v * w[i], 0))) - d[n].visible;
        z.forEach((v, i) => (g[i] += e * v));
      });
      w.forEach((_, i) => (w[i] -= 0.5 * (g[i] / d.length + (i ? 0.001 * w[i] : 0))));
    }
    return { type: 'logistic', features: ['contrast', 'focus', 'haze'], params: { mean, scale, bias: w[0], weights: w.slice(1) } };
  },
  'naive-bayes': (d) => {
    const { mean, scale } = standardise(d);
    const classes = [0, 1].map((c) => {
      const Z = d.filter((r) => r.visible === c).map((r) => X(r).map((v, i) => (v - mean[i]) / scale[i]));
      const m = [0, 1, 2].map((i) => Z.reduce((s, z) => s + z[i], 0) / Z.length);
      return { prior: Z.length / d.length, mean: m, var: [0, 1, 2].map((i) => Z.reduce((s, z) => s + (z[i] - m[i]) ** 2, 0) / Z.length + 1e-6) };
    });
    return { type: 'naive-bayes', features: ['contrast', 'focus', 'haze'], params: { mean, scale, classes } };
  },
};
function evaluate(m: Model, d: Row[]) {
  const p = d.map((r) => predict(m, r));
  const bands = [0, 1, 2, 3, 4].map((b) => {
    const idx = p.map((v, i) => [v, i] as const).filter(([v]) => v >= b / 5 && (b === 4 ? v <= 1 : v < (b + 1) / 5));
    return {
      band: `[${(b / 5).toFixed(1)}, ${((b + 1) / 5).toFixed(1)}${b === 4 ? ']' : ')'}`,
      count: idx.length,
      empty: idx.length === 0,
      meanPredicted: idx.length ? idx.reduce((s, [v]) => s + v, 0) / idx.length : null,
      observed: idx.length ? idx.reduce((s, [, i]) => s + d[i].visible, 0) / idx.length : null,
    };
  });
  return { n: d.length, brier: p.reduce((s, v, i) => s + (v - d[i].visible) ** 2, 0) / d.length, bands };
}
const version = (t: string, sha: string) => `${t}-${sha.slice(0, 10)}`;
const sha = createHash('sha256').update(raw).digest('hex');
const train = part(1, 75),
  select = part(76, 90),
  test = part(91, 140);
const selection = Object.entries(fit).map(([name, f]) => ({ name, ...evaluate({ ...f(train), version: name } as Model, select) }));
const chosen = [...selection].sort((a, b) => a.brier - b.brier)[0].name;
const models = Object.fromEntries(Object.entries(fit).map(([n, f]) => [n, { ...f(part(1, 90)), version: version(n, sha) } as Model]));
const final = Object.fromEntries(Object.entries(models).map(([n, m]) => [n, evaluate(m, test)]));
const sessions = [...new Set(test.map((r) => r.session))].map((s) => ({
  session: s,
  ...evaluate(
    models[chosen],
    test.filter((r) => r.session === s),
  ),
}));
const worst = sessions.sort((a, b) => b.brier - a.brier)[0];
writeFileSync('ml/model.json', JSON.stringify(models[chosen], null, 2));
writeFileSync('ml/baseline-model.json', JSON.stringify(models.constant, null, 2));
writeFileSync(
  'ml/report.json',
  JSON.stringify(
    {
      dataSha256: sha,
      standInData: raw.includes('STAND-IN'),
      split: { fit: '1-75', select: '76-90', test: '91-140', refit: '1-90' },
      transforms: 'per-feature z-score fitted on the training rows only',
      selection,
      chosen,
      test: final,
      worstSession: {
        session: worst.session,
        brier: worst.brier,
        n: worst.n,
        observedVisible: test.filter((r) => r.session === worst.session).reduce((s, r) => s + r.visible, 0),
        rows: test
          .filter((r) => r.session === worst.session)
          .slice(0, 5)
          .map((r) => ({ ...r, predicted: predict(models[chosen], r) })),
      },
    },
    null,
    2,
  ),
);
writeFileSync(
  'ml/recorded-inputs.json',
  JSON.stringify(
    test.slice(0, 20).map((r) => ({ contrast: r.contrast, focus: r.focus, haze: r.haze, offline: predict(models[chosen], r) })),
    null,
    2,
  ),
);
console.log('selected', chosen, '| test Brier', Object.fromEntries(Object.entries(final).map(([n, e]) => [n, +e.brier.toFixed(4)])));
