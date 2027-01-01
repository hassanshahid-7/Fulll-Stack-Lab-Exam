/** npm run load — 100 warm reads, then 1000 operations, 20 clients, 100+ decisions on independent shows. Writes docs/evidence/load-<label>.json */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { cpus, totalmem, platform } from 'node:os';
if (existsSync('.env')) process.loadEnvFile('.env');
const BASE = process.env.BASE_URL ?? 'http://localhost:8080',
  label = process.argv[2] ?? 'healthy';
const SEED = Number(process.env.SEED ?? 42),
  PACE = Number(process.env.PACE_SECONDS ?? 0); // spread the run over this many seconds so a replica can be stopped during it
let seed = SEED;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
(async () => {
  const call = async (path: string, token?: string, body?: unknown) => {
    const start = performance.now();
    try {
      const r = await fetch(BASE + path, {
        method: body ? 'POST' : 'GET',
        signal: AbortSignal.timeout(5000),
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await r.text();
      let data: any = null;
      try {
        data = JSON.parse(text);
      } catch {
        /* a proxy error page */
      }
      return { status: r.status, ms: performance.now() - start, instance: r.headers.get('x-instance-id') ?? 'proxy', data, timeout: false };
    } catch (e: any) {
      return { status: 0, ms: performance.now() - start, instance: 'none', data: null, timeout: e?.name === 'TimeoutError' };
    }
  };
  const auth = await call('/login', undefined, { username: 'director', password: process.env.DIRECTOR_PASSWORD });
  if (auth.status !== 200) throw new Error(`login failed with ${auth.status}; check .env`);
  const token = auth.data.token as string;
  const run = `${label}-${Date.now().toString(36)}`.slice(0, 30);
  for (let i = 0; i < 100; i++) await call('/shows/orbit', token);
  const ops = Array.from({ length: 1000 }, (_, i) => ({ decision: i % 9 === 0, i, read: Math.floor(rnd() * 10) }));
  const results: any[] = [],
    accepted: string[] = [],
    unacknowledged: string[] = [];
  let next = 0;
  const started = performance.now();
  await Promise.all(
    Array.from({ length: 20 }, async () => {
      while (next < ops.length) {
        const op = ops[next++];
        const due = started + (op.i / ops.length) * PACE * 1000 - performance.now();
        if (due > 0) await new Promise((r) => setTimeout(r, due));
        const at = Math.round(performance.now() - started);
        if (op.decision) {
          const show = `${run}-${op.i}`.slice(-40),
            body = { key: 'open', version: 0, action: 'open', score: 'orbit' };
          let r = await call(`/shows/${show}/events`, token, body);
          if (r.status === 0 || r.status >= 500) r = await call(`/shows/${show}/events`, token, body); // same key: safe retry
          (r.status === 200 ? accepted : unacknowledged).push(show);
          results.push({ at, kind: 'decision', ...r, data: undefined });
        } else results.push({ at, kind: 'read', ...(await call(`/shows/${run}-${op.read * 9}`.slice(0, 80), token)), data: undefined });
      }
    }),
  );
  const seconds = (performance.now() - started) / 1000;
  const pct = (kind: string, p: number) => {
    const d = results
      .filter((r) => r.kind === kind && r.status === 200)
      .map((r) => r.ms)
      .sort((a, b) => a - b);
    return d.length ? +d[Math.ceil(p * d.length) - 1].toFixed(1) : null;
  };
  let journalled = 0;
  for (const show of [...accepted, ...unacknowledged]) {
    const j = await call(`/shows/${show}/events`, token);
    if (j.data?.length === 1) journalled++;
  }
  const summary = {
    label,
    when: new Date().toISOString(),
    hardware: { cpu: cpus()[0].model, cores: cpus().length, memoryGb: Math.round(totalmem() / 2 ** 30), platform: platform() },
    seed: SEED,
    paceSeconds: PACE,
    clients: 20,
    mix: { reads: ops.filter((o) => !o.decision).length, decisions: ops.filter((o) => o.decision).length },
    throughputPerSecond: +(results.length / seconds).toFixed(1),
    read: { p50: pct('read', 0.5), p95: pct('read', 0.95) },
    decision: { p50: pct('decision', 0.5), p95: pct('decision', 0.95) },
    errors: results.filter((r) => !r.timeout && r.status !== 200 && r.status !== 409).length,
    timeouts: results.filter((r) => r.timeout).length,
    conflicts: results.filter((r) => r.status === 409).length,
    byInstance: results.reduce((a: any, r) => ((a[r.instance] = (a[r.instance] ?? 0) + 1), a), {}),
    perInstanceWindowMs: Object.fromEntries(
      [...new Set(results.map((r) => r.instance))].map((n) => {
        const t = results.filter((r) => r.instance === n).map((r) => r.at);
        let gap = [0, 0];
        t.sort((a, b) => a - b).forEach((x, i) => {
          if (i && x - t[i - 1] > gap[1] - gap[0]) gap = [t[i - 1], x];
        });
        return [n, { first: t[0], last: t.at(-1), longestGap: gap }];
      }),
    ),
    reconciliation: { acknowledged: accepted.length, unacknowledged, journalled },
  };
  mkdirSync('docs/evidence', { recursive: true });
  writeFileSync(`docs/evidence/load-${label}.json`, JSON.stringify({ summary, results }, null, 1));
  console.log(JSON.stringify(summary, null, 2));
})();
