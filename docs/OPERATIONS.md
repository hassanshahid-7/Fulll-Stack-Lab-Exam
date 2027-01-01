# Operations
## Follow one decision
Browser response header `x-request-id` -> NGINX log (`docker compose logs nginx`) -> API JSON log (`requestId`, `instance`) ->
journal column `request_id` and the journal view. Passwords and tokens are never logged.

## Alerts (infra/prometheus/alerts.yml)
| Alert | Window and threshold | Inspect | First response | Recovered |
|---|---|---|---|---|
| ReplicaRedundancyLost | fewer than 2 up for 30 s | Grafana health, `docker compose ps` | read logs, start the replica | both up and serving `x-instance-id` |
| DegradedUserExperience | 2 min: p95 > 500 ms or 5xx > 1% | latency and failure panels, logs | check database and CPU | below both thresholds for 2 min |

Trigger one: `docker compose stop api1`, wait 45 s, open http://localhost:9090/alerts, then `docker compose start api1`.

## Lost replica exercise
On your machine: `.\scripts\lost-replica.ps1` (Compose and NGINX, 60 s per run, api1 stopped for 20 s).

Measured in the build sandbox: two API processes behind a small local round-robin proxy, **not NGINX or Docker**; 2 cores,
8 GB, seed 42, 20 clients, 100 warm reads, then 888 reads and 112 decisions paced over 20 s.

| Run | Read p50 / p95 | Decision p50 / p95 | Errors | Timeouts | Conflicts | api1 / api2 | Accepted / in journal |
|---|---|---|---|---|---|---|---|
| Healthy | 3.4 / 5.7 ms | 7.3 / 11.9 ms | 0 | 0 | 0 | 500 / 500 | 112 / 112 |
| api2 killed | 3 / 5 ms | 6.3 / 9.3 ms | 0 | 0 | 0 | 684 / 316 | 112 / 112 |

Throughput was limited by the pacing, so it is not a capacity figure.

## Incident report (sandbox drill)
- Symptom: api2 answered nothing from 8.5 s to 15.9 s of the run. Clients saw no errors.
- Evidence: `perInstanceWindowMs` and per-request rows in docs/evidence/load-one-replica.json; kill and restart times in lost-replica-times.txt.
- Cause: the process was killed on purpose.
- Redundancy lost for 7.4 s. api1 carried all traffic.
- Correction: restart the replica. It needs no local state, because shows and journal are in PostgreSQL.
- Recovery check: api2 served requests again until the end, and every accepted key has exactly one journal row.
- Not measured here: Prometheus and Grafana graphs. Take those from your Compose run.

## Release and rollback
Tag `v*` runs release.yml. `scripts/deploy.ps1` checks health, release id and a rehearsal, and restores the previous image on
failure. To demonstrate a failed release, deploy with a wrong `-Release` value in an isolated project
(`$env:COMPOSE_PROJECT_NAME='rollback-demo'`). Migrations are additive; rollback does not revert them.
Backup and restore: `scripts/backup-restore.ps1`.
