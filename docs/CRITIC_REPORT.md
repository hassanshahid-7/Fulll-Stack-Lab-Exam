# Critic's report

> Generated test data is in use, not the files supplied with the Umbra repository.

Model naive-bayes-0691264cac, chosen on sessions 76-90. Test mean squared error: constant 0.2466, logistic 0.1908, naive-bayes 0.1904.
Worst test session 92: error 0.299, 13 of 20 recognised.

| Case | Possible without a stall | Guaranteed | Worst (energy, loss) | Independent verifier |
|---|---|---|---|---|
| The Twins | true | true | (5, 2150) | accepted |
| The Ferryman | true | true | (12, 1487) | accepted |
| Matinee (first cue moved to beat 1) | true | false | - | accepted |
| The Ferryman with one pixel changed | false | false | - | accepted |

Edits are [beat, screen, pixel]. Matinee: 8 edits [[1,1,1],[1,1,2],[1,1,3],[1,1,4],[1,2,0],[1,2,3],[1,2,5],[1,2,8]]. Changed Ferryman: 1 edits [[3,2,0]].

Altered certificate (root claimed loss reduced by 1), first rejected claim: 0:5,12:0: claimed value (5,2149) is not the worst outcome (5,2150)

## The Ferryman: recorded show against the same targets without the stall
First divergence at beat 1. Without the stall the fixed target list becomes illegal (beat 2: cube B must change one coordinate by one unit), because it was written for the stalled positions. The uninterrupted run therefore ends there and never returns to the recorded poses.
Even at equal poses, continuations differ when one run has used its stall: the other must still survive one.

Two performances can end in the same pose yet owe different things on the way: each cue and every wall exposure is checked on its own beat.

## Distance is not enough
In data/challenge-distance.json the distance-minimising director fails (seal visible on the salt wall at beat 2; seal visible on the salt wall at beat 5). The exact policy guarantees (12, 2367); they first differ at beat 2.

## Two lighting models on The Twins
- naive-bayes-0691264cac: guaranteed (5, 2150), first target [8, 9]
- constant-0691264cac: guaranteed (5, 2454), first target [8, 9]

Feasibility, admissibility and energy depend only on geometry. Loss totals and loss tie-breaks among equal-energy instructions depend on the model.
