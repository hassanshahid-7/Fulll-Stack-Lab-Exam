/** Runs against a started API with real PostgreSQL and Redis. BASE_URL defaults to http://localhost:8080 */
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');
const BASE = process.env.BASE_URL ?? 'http://localhost:8080';
const tokens: Record<string, string> = {};
const run = Date.now().toString(36);
async function call(path: string, opts: { as?: string; body?: unknown; method?: string; token?: string } = {}) {
  const token = opts.token ?? (opts.as ? tokens[opts.as] : undefined);
  const res = await fetch(BASE + path, {
    method: opts.method ?? (opts.body === undefined ? 'GET' : 'POST'),
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text };
}
const login = async (role: string) =>
  (await call('/login', { body: { username: role, password: process.env[`${role.toUpperCase()}_PASSWORD`] } })).body.token as string;
const send = (show: string, as: string, body: object) => call(`/shows/${show}/events`, { as, body });

before(async () => {
  for (const r of ['director', 'operator', 'critic']) tokens[r] = await login(r);
});

test('bad password is 401 and missing token is 401', async () => {
  assert.equal((await call('/login', { body: { username: 'director', password: 'wrong' } })).status, 401);
  assert.equal((await call('/shows')).status, 401);
});
test('unknown fields and foreign payload are 400', async () => {
  assert.equal((await send(`x-${run}`, 'director', { key: 'a', version: 0, action: 'open', score: 'orbit', extra: 1 })).status, 400);
  assert.equal((await send(`x-${run}`, 'director', { key: 'a', version: 0, action: 'open', score: 'orbit', stall: 0 })).status, 400);
});
test('the operator cannot open a show (403) and nothing is recorded', async () => {
  assert.equal((await send(`f-${run}`, 'operator', { key: 'a', version: 0, action: 'open', score: 'orbit' })).status, 403);
  assert.deepEqual((await call(`/shows/f-${run}/events`, { as: 'critic' })).body, []);
});
test('identical retry returns the original; a reused key with new meaning is 409', async () => {
  const show = `i-${run}`,
    cmd = { key: 'open-1', version: 0, action: 'open', score: 'orbit' };
  const first = await send(show, 'director', cmd);
  assert.equal(first.status, 200);
  assert.deepEqual((await send(show, 'director', cmd)).body, first.body);
  assert.equal((await send(show, 'director', { ...cmd, score: 'tide' })).status, 409);
  assert.equal((await call(`/shows/${show}/events`, { as: 'critic' })).body.length, 1);
});
test('two first commands on a show with no row: exactly one is accepted', async () => {
  const show = `race-${run}`;
  const [a, b] = await Promise.all(['k1', 'k2'].map((key) => send(show, 'director', { key, version: 0, action: 'open', score: 'orbit' })));
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
});
test('20 concurrent copies of one command produce one journal entry', async () => {
  const show = `dup-${run}`;
  const all = await Promise.all(Array.from({ length: 20 }, () => send(show, 'director', { key: 'same', version: 0, action: 'open', score: 'orbit' })));
  assert.ok(all.every((r) => r.status === 200));
  assert.equal((await call(`/shows/${show}/events`, { as: 'critic' })).body.length, 1);
});
test('independent shows progress concurrently', async () => {
  const all = await Promise.all([1, 2, 3, 4, 5].map((i) => send(`ind${i}-${run}`, 'director', { key: 'o', version: 0, action: 'open', score: 'orbit' })));
  assert.ok(all.every((r) => r.status === 200));
});
test('full performance: queue, record, submit, publish; history is pinned and cached', async () => {
  const show = `full-${run}`;
  let version = 0;
  const ok = async (as: string, body: object) => {
    const r = await send(show, as, { key: `c${version}`, version, ...body });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    version++;
    return r.body.state;
  };
  let state = await ok('director', { action: 'open', score: 'orbit' });
  assert.equal((await send(show, 'operator', { key: 'early', version, action: 'record', stall: -1 })).status, 409);
  const beats = (await call('/scores/orbit', { as: 'director' })).body.body.haze.length;
  while (state.beat < beats) {
    const view = (await call(`/shows/${show}`, { as: 'director' })).body;
    state = await ok('director', { action: 'queue', target: view.guide.preferred });
    assert.equal(state.status, 'Pending');
    state = await ok('operator', { action: 'record', stall: -1 });
  }
  await ok('director', { action: 'submit' });
  assert.equal((await ok('critic', { action: 'publish' })).status, 'Published');
  const pending = await call(`/shows/${show}?version=2`, { as: 'critic' });
  assert.equal(pending.body.state.status, 'Pending');
  assert.equal(pending.body.state.beat, 0);
  const again = await call(`/shows/${show}?version=2`, { as: 'operator' });
  assert.equal(again.headers.get('x-cache'), 'HIT');
  assert.equal((await call(`/shows/${show}?version=999`, { as: 'critic' })).status, 404);
  assert.equal((await send(show, 'director', { key: 'after', version, action: 'submit' })).status, 409);
  const report = await call(`/shows/${show}/report`, { as: 'critic' });
  assert.match(report.body, /Critic's report/);
});
test('private preview never advances the live show', async () => {
  const show = `pre-${run}`;
  await send(show, 'director', { key: 'o', version: 0, action: 'open', score: 'orbit' });
  const view = (await call(`/shows/${show}`, { as: 'critic' })).body;
  const r = await call('/check', { as: 'critic', body: { score: 'orbit', beat: 0, pose: view.state.pose, used: false, target: view.state.pose, stall: -1 } });
  assert.equal(r.status, 200);
  assert.equal((await call(`/shows/${show}`, { as: 'critic' })).body.version, 1);
});
test('a signed-out token is rejected', async () => {
  const token = await login('critic');
  assert.equal((await call('/shows', { token })).status, 200);
  assert.equal((await call('/logout', { token, method: 'POST' })).status, 204);
  assert.equal((await call('/shows', { token })).status, 401);
});
test('service predictions agree with recorded offline predictions', async () => {
  const recorded = JSON.parse(readFileSync('ml/recorded-inputs.json', 'utf8'));
  for (const r of recorded.slice(0, 10)) {
    const out = await call('/model/predict', { as: 'critic', body: { contrast: r.contrast, focus: r.focus, haze: r.haze } });
    assert.ok(Math.abs(out.body.probability - r.offline) < 1e-12);
  }
});
test('malformed score is 400; an unattainable image reaches analysis', async () => {
  assert.equal((await call('/scores', { as: 'director', body: { name: `bad-${run}`, score: { title: 'x' } } })).status, 400);
  const orbit = JSON.parse(readFileSync('data/orbit.json', 'utf8'));
  orbit.cues = [{ beat: 1, masks: [[0, 5], [0, 5], [0]] }];
  const r = await call('/analysis', { as: 'critic', body: { draft: orbit } });
  assert.equal(r.status, 200);
});
test('metrics expose decisions and cache activity', async () => {
  const text = (await call('/metrics')).body as string;
  assert.match(text, /accepted_decisions_total/);
  assert.match(text, /cache_requests_total/);
});
