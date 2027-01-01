# Engineering decisions
| # | Constraint | Options | Chosen, and why | Reconsider when |
|---|---|---|---|---|
| 1 | Commands race across replicas, even with no row | row lock only; SERIALIZABLE with retry; advisory + row lock | advisory + row lock: serialises creation, bounded wait, per show | 409 "busy" rises under load |
| 2 | Latest view must match the acknowledged version | invalidate on write; version-keyed entries | version-keyed: no stale-fill race, costs one primary-key read | that read dominates p95 |
| 3 | Proof must not trust the planner | reuse engine; separate verifier | separate code, including transitions, inference and optimum | the two disagree (add the case as a test) |
| 4 | Performance assumption: 2-4 cubes, 8 beats is small enough for exact search | heuristics; exact DP in a worker | exact DP; on a 2-core sandbox a 4-cube 8-beat sample solved and verified in about 1 s | a score exceeds a few seconds or memory limits |
| 5 | Wording "distinct fresh fourth-wall marks" | current frame W(t); only W(t) minus W(t-1) | W(t), the fresh exposure. **Confirm with the examiner**; change `features()` and `cost()` | the course states the other reading |
