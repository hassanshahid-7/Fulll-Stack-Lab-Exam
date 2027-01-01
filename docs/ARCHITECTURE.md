# Architecture

```
Browser (React, Redux) -> NGINX -> api1 | api2 (NestJS) -> PostgreSQL (system of record)
                                         |                -> Redis (optional view cache)
                                   worker threads (planner, edits, verifier)
Prometheus scrapes both replicas -> Grafana
```
| Layer | Where | Responsibility |
|---|---|---|
| Rules | packages/engine | geometry, transitions, minimax, certificates, edits, model inference |
| Verifier | packages/verifier | separate re-implementation; imports nothing from the engine |
| Transport | dto.ts, controllers.ts | validation, status codes, payload ownership |
| Authority | auth.ts | JWT, roles, shared revocation table |
| Decisions | show.logic.ts | pure state machine used by the service and by replay |
| Persistence | services.ts, db.ts | one transaction per command, migrations |

## Command path
Click -> Redux thunk -> POST /shows/:name/events -> guard -> DTO -> role check -> plan loaded (no lock held) ->
transaction: advisory lock on the show name, then `SELECT ... FOR UPDATE` on the row -> key lookup (retry or conflict) ->
version check -> state machine -> show row + journal row (with stored response) -> commit.

Lock order is always name lock, then row. `lock_timeout` is 3 s (409, retry with the same key). The name lock exists before
the row does, so two first commands are serialised. Unrelated names hash to different locks and proceed in parallel.

## Planner
State = (beat, labelled pose, stall used). The wall depends only on the previous and current pose, so it is checked on the edge.
Value = energy*1e6 + loss; an instruction's value is its worst permitted outcome; ties take the smaller target from A onward.
Any illegal or losing outcome rejects the instruction. Energy ordering gives a safe lower bound for pruning.

## Where calculation runs
Nothing exact is solved on the request thread. One-off jobs (plan, edits, verify, analysis) each get a worker. Questions about a
single state (live guide, policy view, preview, queue check, publication audit) go to one long-lived worker per replica that keeps
planners warm. A journal version never changes, so the answer for version n is still valid once the lock is held and the version matches.

## Revisions
Accepting a concession creates the new score and its show in one transaction. `shows.parent` names the source and `shows.bound_score`
is the only score that show may open. The original score is never changed.

## Minimum edits
Only cue pixels change. For each cue the reachable images are listed with their Hamming distance; combinations are tried by total
size, then in lexicographic edit order; the first with a guarantee is minimal. A cue-free check reports when no edit can help.
The search stops with an explicit error after 90 s and claims no proposal. Results are kept per score.

## Caching
Key `view:<show>:v<version>`, TTL 300 s. The current version is read from PostgreSQL on every request, so entries are
immutable, need no invalidation, and the latest view reflects the acknowledged version. Redis failure gives `X-Cache: BYPASS`,
recomputation and more database load. Database failure is 503; an unopened show is 200 with `opened: false`.

## Restart
Must survive: scores, shows, journal (with stored responses), revoked tokens. Regenerated: plans, winning states, projections,
wall images (from the previous and current poses), cache. The pending target and stall allowance are part of the show state.
After restoring a pending version only the operator can resume; re-sending the original queue command returns its first response.
