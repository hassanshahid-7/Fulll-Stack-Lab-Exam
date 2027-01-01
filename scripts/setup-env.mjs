// node scripts/setup-env.mjs  — writes a local .env with random secrets and demo desk passwords.
import { existsSync, writeFileSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
const r = (n) => randomBytes(n).toString('hex');
if (!existsSync('.env')) {
  const db = r(16);
  writeFileSync(
    '.env',
    [
      `POSTGRES_PASSWORD=${db}`,
      `DATABASE_URL=postgres://parallax:${db}@localhost:5432/parallax`,
      `JWT_SECRET=${r(32)}`,
      `DIRECTOR_PASSWORD=director-${r(3)}`,
      `OPERATOR_PASSWORD=operator-${r(3)}`,
      `CRITIC_PASSWORD=critic-${r(3)}`,
      `GRAFANA_PASSWORD=grafana-${r(3)}`,
      'TOKEN_TTL_SECONDS=1800',
      'RELEASE_ID=local',
      'APP_IMAGE=parallax:local',
      'HTTP_PORT=8080',
      '',
    ].join('\n'),
  );
}
console.log('Demo credentials (from .env, never commit it):');
for (const line of readFileSync('.env', 'utf8').split('\n'))
  if (/^(DIRECTOR|OPERATOR|CRITIC|GRAFANA)_PASSWORD/.test(line)) console.log('  ' + line.replace('_PASSWORD=', ' / '));
