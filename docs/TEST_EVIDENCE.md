# Test evidence (sandbox: Linux, 2 cores, Node 22, PostgreSQL 16, Redis; generated test data; no Docker)
| File in docs/evidence | Content |
|---|---|
| unit-tests.txt, integration-tests.txt, e2e-tests.txt | 30 + 18 + 6 passing |
| postman-run.txt | 19 requests, 19 assertions |
| scenarios.json, *.certificate.json | exam scenarios, policy and model comparison, tamper rejection |
| rehearsal-*.txt, journal-*.json, critic-report-*.html, replay-*.json | both command files to publication |
| replica-redis-drill.txt, cache-read.txt, restore-replay.txt, upgrade-drill.txt, query-plan.txt | drills |
| load-healthy.json, load-one-replica.json, lost-replica-times.txt | two processes behind a small proxy, one killed and restarted |
| ../screenshots | every view, captured by `npm run screenshots` |

Floating-point tolerance: 1e-12 between offline and served probability. Discrete costs must match exactly.
