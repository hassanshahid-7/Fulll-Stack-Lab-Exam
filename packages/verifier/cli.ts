/** npm run verify -- score.json ml/model.json certificate.json [--no-optimality] */
import { readFileSync } from 'node:fs';
import { verify, Verdict } from './verify';
let verdict: Verdict;
try {
  const [score, model, cert] = process.argv
    .slice(2)
    .filter((p) => !p.startsWith('--'))
    .map((p) => JSON.parse(readFileSync(p, 'utf8')));
  verdict = verify(score, model, cert, !process.argv.includes('--no-optimality'));
} catch (e) {
  verdict = { ok: false, rejected: `input cannot be read: ${(e as Error).message}`, checkedNodes: 0, optimalityChecked: false };
}
console.log(JSON.stringify(verdict, null, 2));
process.exit(verdict.ok ? 0 : 1);
