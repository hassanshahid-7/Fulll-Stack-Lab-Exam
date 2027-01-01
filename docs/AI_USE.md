# AI assistance record
Tool: Claude (Anthropic). It generated the initial code, tests, configuration and documents in this archive from the exam PDF,
without the Umbra repository or its data.

| Claim or output considered | How it was checked | Outcome |
|---|---|---|
| Minimax policy is optimal | independent verifier, seeded small scores | tests pass |
| Commands are idempotent and race-safe | integration tests on PostgreSQL 16 and Redis | tests pass |
| Loss test expected 0.9995 -> 1 | unit test failed (floating point) | test input changed to the exact half 0.9375 |
| First verifier and instruction counting were fast enough | 4-cube 8-beat timing: about 24 s and 12 s | pruning and feasibility search added |
| The first version met the exam text | a separate AI reviewer with its own brute-force checks: planner 220 scores and edits 60 scores without a mismatch, but it found a frozen request thread, wrong replay totals, untraceable wall marks and an unbound revision | fixed, with regression tests (tests/integration/review.test.ts, tests/e2e) |
| Dependencies were acceptable | npm audit showed high findings | NestJS 11 and React Router 7 |

## My own checks (student to complete)
- What I reviewed: ______
- What I changed: ______
- One decision I can defend and an alternative I rejected: ______
