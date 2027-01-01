/** npm run report : rebuilds docs/CRITIC_REPORT.md from docs/evidence/scenarios.json and ml/report.json. */
import { readFileSync, writeFileSync } from 'node:fs';
const s = JSON.parse(readFileSync('docs/evidence/scenarios.json', 'utf8')),
  r = JSON.parse(readFileSync('ml/report.json', 'utf8'));
const { twins: t, ferryman: f, matinee: m, ferrymanChallenge: c, informativeDistanceCase: d } = s;
const e = f.encore;
const row = (n: string, x: any) =>
  `| ${n} | ${x.uninterruptedFeasible} | ${x.feasible} | ${x.guaranteed ? `(${x.guaranteed.join(', ')})` : '-'} | ${x.verifier.ok ? 'accepted' : 'rejected'} |`;
const ed = (x: any) => (x.concession.edits ? `${x.concession.edits.length} edits ${JSON.stringify(x.concession.edits)}` : x.concession.reason);
writeFileSync(
  'docs/CRITIC_REPORT.md',
  `# Critic's report
${s.standInData ? '\n> Generated test data is in use, not the files supplied with the Umbra repository.\n' : ''}
Model ${s.model}, chosen on sessions 76-90. Test mean squared error: ${Object.entries(r.test)
    .map(([k, v]: any) => `${k} ${v.brier.toFixed(4)}`)
    .join(', ')}.
Worst test session ${r.worstSession.session}: error ${r.worstSession.brier.toFixed(3)}, ${r.worstSession.observedVisible} of ${r.worstSession.n} recognised.

| Case | Possible without a stall | Guaranteed | Worst (energy, loss) | Independent verifier |
|---|---|---|---|---|
${row('The Twins', t)}
${row('The Ferryman', f)}
${row('Matinee (first cue moved to beat 1)', m)}
${row('The Ferryman with one pixel changed', c)}

Edits are [beat, screen, pixel]. Matinee: ${ed(m)}. Changed Ferryman: ${ed(c)}.

Altered certificate (${s.tamper.change}), first rejected claim: ${s.tamper.verdict.rejected}

## The Ferryman: recorded show against the same targets without the stall
First divergence at beat ${e.firstDivergenceBeat}. ${e.uninterruptedViolations.length ? `Without the stall the fixed target list becomes illegal (${e.uninterruptedViolations[0]}), because it was written for the stalled positions. The uninterrupted run therefore ends there and ${e.firstReturnBeat ? `the poses first agree again at beat ${e.firstReturnBeat}` : 'never returns to the recorded poses'}.` : `First return to identical poses: beat ${e.firstReturnBeat}.`}
${e.continuation ? `Remaining worst cost there: after the stall ${JSON.stringify(e.continuation.afterStall)}, without it ${JSON.stringify(e.continuation.uninterrupted)}. Same pose, but the spent stall changes what still has to be survived.` : 'Even at equal poses, continuations differ when one run has used its stall: the other must still survive one.'}

Two performances can end in the same pose yet owe different things on the way: each cue and every wall exposure is checked on its own beat.

## Distance is not enough
${d ? `In ${d.file} the distance-minimising director fails (${d.distanceViolations.join('; ')}). The exact policy guarantees (${d.policyGuarantee.join(', ')}); they first differ at beat ${d.firstDifferenceBeat}.` : 'No informative case was found in the seeded search.'}

## Two lighting models on The Twins
${s.lightingComparison.map((x: any) => `- ${x.model}: guaranteed (${x.guaranteed.join(', ')}), first target [${x.firstTarget.join(', ')}]`).join('\n')}

${s.lightingNote}
`,
);
console.log('docs/CRITIC_REPORT.md written');
