/** Visibility models: offline training output is consumed unchanged by the service. */
export interface Model {
  version: string;
  type: 'constant' | 'logistic' | 'naive-bayes';
  features: ['contrast', 'focus', 'haze'];
  params: any;
  [k: string]: unknown;
}
export interface Features {
  contrast: number;
  focus: number;
  haze: number;
}
export function predict(m: Model, f: Features): number {
  const x = [f.contrast, f.focus, f.haze];
  if (m.type === 'constant') return m.params.p;
  const z = x.map((v, i) => (v - m.params.mean[i]) / m.params.scale[i]);
  if (m.type === 'logistic') return 1 / (1 + Math.exp(-(m.params.bias + z.reduce((s, v, i) => s + v * m.params.weights[i], 0))));
  const [l0, l1] = [0, 1].map((c) => {
    const k = m.params.classes[c];
    return Math.log(k.prior) + z.reduce((s, v, i) => s - 0.5 * Math.log(2 * Math.PI * k.var[i]) - (v - k.mean[i]) ** 2 / (2 * k.var[i]), 0);
  });
  return 1 / (1 + Math.exp(l0 - l1));
}
/** round(1000(1-p)), halves upward */
export const lossOf = (p: number) => Math.floor(1000 * (1 - p) + 0.5);
