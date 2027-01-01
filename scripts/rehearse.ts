/** npm run rehearse -- data/premiere.json twins  — sends a command file through the deployed API. */
import { existsSync } from 'node:fs';
import { readCommands } from './commands';
if (existsSync('.env')) process.loadEnvFile('.env');
const [file = 'data/premiere.json', show = 'premiere'] = process.argv.slice(2);
const BASE = process.env.BASE_URL ?? 'http://localhost:8080';
const ROLE: Record<string, string> = { open: 'director', queue: 'director', record: 'operator', submit: 'director', publish: 'critic' };
(async () => {
  const post = async (path: string, body: unknown, token?: string) => {
    const r = await fetch(BASE + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
    return { status: r.status, instance: r.headers.get('x-instance-id'), body: (await r.json()) as any };
  };
  const tokens: Record<string, string> = {};
  for (const u of ['director', 'operator', 'critic'])
    tokens[u] = (await post('/login', { username: u, password: process.env[`${u.toUpperCase()}_PASSWORD`] })).body.token;
  for (const c of readCommands(file)) {
    const r = await post(`/shows/${show}/events`, c, tokens[ROLE[c.action]]);
    if (r.status !== 200) process.exitCode = 1;
    console.log(c.key, c.action, r.status, r.instance, r.status === 200 ? `v${r.body.version} ${r.body.state.status}` : r.body.message);
  }
})();
