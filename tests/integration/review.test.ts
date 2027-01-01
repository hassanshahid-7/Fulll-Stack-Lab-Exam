/** Regression checks for faults found in the independent review. */
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');
const BASE = process.env.BASE_URL ?? 'http://localhost:8080';
const run = Date.now().toString(36);
const tokens: Record<string, string> = {};
async function call(path: string, as?: string, body?: unknown) {
  const res = await fetch(BASE + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', ...(as ? { authorization: `Bearer ${tokens[as]}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
}
before(async () => {
  for (const r of ['director', 'operator', 'critic'])
    tokens[r] = (await call('/login', undefined, { username: r, password: process.env[`${r.toUpperCase()}_PASSWORD`] })).body.token;
});

test('an accepted concession creates a linked show that only opens its revised score', async () => {
  const matinee = JSON.parse(readFileSync('data/orbit.json', 'utf8'));
  matinee.cues[0].beat = 1;
  const score = `mat-${run}`,
    rev = `rev-${run}`;
  assert.equal((await call('/scores', 'director', { name: score, score: matinee })).status, 201);
  assert.equal((await call('/edits/accept', 'operator', { score, name: rev })).status, 403);
  assert.equal((await call('/edits/accept', 'director', { score, name: rev })).status, 201);
  assert.equal((await call('/edits/accept', 'director', { score, name: rev })).status, 409);
  const view = (await call(`/shows/${rev}`, 'critic')).body;
  assert.equal(view.parent, score);
  assert.equal(view.boundScore, rev);
  assert.equal((await call(`/shows/${rev}/events`, 'director', { key: 'a', version: 0, action: 'open', score: 'orbit' })).status, 409);
  assert.equal((await call(`/shows/${rev}/events`, 'director', { key: 'a', version: 0, action: 'open', score: rev })).status, 200);
  assert.deepEqual((await call(`/scores/${score}`, 'critic')).body.body.cues[0].beat, 1);
});
test('other requests stay quick while a four-cube state is being solved', async () => {
  const score = `big-${run}`;
  await call('/scores', 'director', {
    name: score,
    score: { title: 'big', home: [0, 2, 6, 8], blocked: [], haze: [1, 2, 3, 4, 5, 6, 7, 8], seal: [0, 4, 9], cues: [] },
  });
  await call('/plan', 'critic', { score });
  let finished = false;
  const heavy = call('/policy/node', 'critic', { score, beat: 1, pose: [1, 5, 7, 8], used: false }).then((r) => {
    finished = true;
    return r;
  });
  let worst = 0;
  for (let i = 0; i < 10 && !finished; i++) {
    const start = performance.now();
    assert.equal((await call('/shows', 'critic')).status, 200);
    worst = Math.max(worst, performance.now() - start);
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.ok(worst < 500, `slowest read took ${worst} ms`);
  assert.equal((await heavy).status, 200);
});
test('control characters in names and keys are 400, not 500', async () => {
  assert.equal((await call(`/shows/n-${run}/events`, 'director', { key: 'a\u0000', version: 0, action: 'open', score: 'orbit' })).status, 400);
  assert.equal((await call('/shows/a%00b', 'critic')).status, 400);
});
