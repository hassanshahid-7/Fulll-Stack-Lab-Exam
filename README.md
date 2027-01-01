# Parallax: The Fourth Shadow

React + Redux console, NestJS API, PostgreSQL (TypeORM), Redis, exact minimax planner, independent verifier.

> **data/ contains generated test data**, not the files supplied with the Umbra repository. To use those, see below.

## Launch on Windows (PowerShell)
Needs Docker Desktop (running) and Node.js 22.

```powershell
Set-ExecutionPolicy -Scope Process Bypass   # lets npm and the .ps1 scripts run in this window
cd parallax
npm ci
npm run setup                 # writes .env and prints the demo passwords
docker compose build migrate
docker compose up -d
docker compose ps             # wait until api1, api2 and nginx are healthy
```
- App: http://localhost:8080 (desks: `director`, `operator`, `critic`; passwords printed by `npm run setup`)
- Prometheus: http://localhost:9090 · Grafana: http://localhost:3001 (user `admin`, GRAFANA_PASSWORD in .env)
- Stop: `docker compose down` (add `-v` to erase the database)

## Using the supplied data
```powershell
Copy-Item <umbra>\data\*.json .\data\ -Force
npm run train                 # retrains and versions ml\model.json
npm run scenarios             # rebuilds docs\evidence certificates and comparisons
npm run report                # rebuilds docs\CRITIC_REPORT.md
npm test
docker compose down -v
docker compose build migrate
docker compose up -d
```
Cue pixels may be named masks, dark, pixels, screens, or east/west/roof. If a file is still rejected, the message names the
field; change `parseScore` (packages/engine/core.ts) and `readScore` (packages/verifier/verify.ts).

## Demonstration (about 5 minutes)
1. Sign in as director, open show `demo` with score `orbit`, preview a stall, then **Queue target**.
2. In a private window sign in as operator, open `/stage/demo`, record full execution or a stall. The director updates within 2 s.
3. Repeat to beat H. Director: **Submit for review**. Critic: **Verify and publish**, then **Printable critic report**.
4. Add `?v=2` to the address: pinned pending frame, no later outcome.
5. Policy view (expand outcomes), Studio (caretaker), Lab (models), Scores (edit a cue, analyse, **Smallest concession**).

## Commands
```powershell
npm run rehearse -- data/premiere.json twins-1
npm run verify -- docs/evidence/orbit.score.json ml/model.json docs/evidence/orbit.certificate.json
npm run verify -- docs/evidence/orbit.score.json ml/model.json docs/evidence/orbit.tampered.certificate.json   # must fail
docker compose exec api1 node dist/apps/api/src/replay.js twins-1
.\scripts\backup-restore.ps1 -Show twins-1
.\scripts\lost-replica.ps1     # healthy run, then the same seed with api1 stopped for 20 s
npm run screenshots           # plays a show in a browser and refreshes docs\screenshots
```

### The Ferryman in a separate environment
The second stack gets its own containers, database and ports, so both can run together.
```powershell
$env:COMPOSE_PROJECT_NAME='ferry'; $env:HTTP_PORT='8081'; $env:PROMETHEUS_PORT='9091'; $env:GRAFANA_PORT='3002'
docker compose up -d
$env:BASE_URL='http://localhost:8081'; npm run rehearse -- data/encore.json ferry-1
docker compose down -v
Remove-Item Env:COMPOSE_PROJECT_NAME,Env:HTTP_PORT,Env:PROMETHEUS_PORT,Env:GRAFANA_PORT,Env:BASE_URL
```

### A different lighting model
`$env:MODEL_PATH='ml/baseline-model.json'; docker compose up -d`. Shows already open keep the model they were opened with.

## Tests
`npm test` (unit, no services). With the stack running: `npm run test:integration` and
`npx playwright install chromium; npm run test:e2e`. The two direct-database lock tests skip against Compose because
PostgreSQL is deliberately not published.

More: docs/ARCHITECTURE.md, API.md, DECISIONS.md, OPERATIONS.md, CHECKLIST.md (what is and is not done).
