# Requirement checklist
Done = implemented and exercised in the build sandbox. Config = written, not run. Yours = needs your accounts, machine or data.

| Requirement | Status |
|---|---|
| Tower rules, movement, collisions, stalls, salt wall, caretaker experiment | Done |
| Placements, ray inspection, cube removal preview, cubes behind each wall mark | Done |
| Exact minimax, admissible/geometric counts, private preview, distance director | Done |
| Success and failure certificates, independent verifier, tamper rejection | Done |
| Minimum edits, proposal comparison, revision and linked show | Done |
| Three models, session splits, bands, worst session, recorded agreement | Done on generated data |
| JWT, roles, DTOs, error codes, request id, logout and expiry | Done |
| Transactions, locks, idempotency, immutable journal, replay, historical versions | Done |
| Migrations, seeds, upgrade with data, query plan, backup/restore | Done (docs/evidence) |
| React + Redux desks, routing, timeline, replay, live polling, offline/expired states | Done |
| Redis cache and outage fallback; two replicas share sessions and history | Done (two processes, no NGINX) |
| 32+ tests, 3 browser journeys, Postman run | Done: 30 unit, 18 integration, 6 browser |
| Docker Compose, NGINX, Prometheus, Grafana, alerts | Config |
| GitHub Actions, registry release, digest, promotion, rollback | Config |
| Supplied score and command files | Generated test data used; copy yours in and rerun |
| Load test with a replica removed | Done in sandbox with two processes and a small proxy; run lost-replica.ps1 for NGINX |
| Incident report | Done for the sandbox drill |
| Alert trigger, Grafana evidence, failed release demo | Yours |
| Private repository, Agile board, reviewed PR, work record | Yours |

## Known limitations
- Updates use 2 s polling, not push.
- A failure certificate for a large impossible score can be very large.
- The edit search can hit its 90 s limit on hard 4-cube scores; it then reports no proposal.
- Peak memory is the process peak, not one calculation alone.
- "Fresh" wall marks in the contrast formula are read as all marks of the current frame (docs/DECISIONS.md, 5).
- 3 moderate `npm audit` findings remain (docs/evidence/npm-audit.txt).
