/** Seeded STAND-IN data. Replace data/*.json with the files supplied with the Umbra repository. */
import { existsSync, writeFileSync } from 'node:fs';
import { Pose, Score, allTargets, breach, project, targetProblem, visibleWall, wallSet } from '../packages/engine/core';
import { Planner, guaranteed } from '../packages/engine/planner';
import { Model } from '../packages/engine/model';

if (existsSync('data/studio.json') && !process.argv.includes('--force')) {
  console.error('data/studio.json exists; refusing to overwrite supplied data (use --force).');
  process.exit(1);
}
let seed = 2027;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const obs = [];
for (let batch = 1; batch <= 140; batch++) {
  const shift = (rnd() - 0.5) * 0.8;
  for (let i = 0; i < 20; i++) {
    const contrast = 20 * (1 + Math.floor(rnd() * 4)),
      focus = 100 - 20 * Math.floor(rnd() * 3),
      haze = Math.floor(rnd() * 26);
    const p = 1 / (1 + Math.exp(-(-2 + 0.04 * contrast + 0.025 * focus - 0.12 * haze + shift)));
    obs.push({ batch, contrast, focus, haze, visible: rnd() < p ? 1 : 0, note: i === 0 && batch === 1 ? 'STAND-IN synthetic data' : undefined });
  }
}
writeFileSync('data/studio.json', JSON.stringify(obs));
const model: Model = { version: 'gen', type: 'constant', features: ['contrast', 'focus', 'haze'], params: { p: 0.7 } };

/** Walk a random legal loop and take cues from it, keeping only scores with a stall-proof guarantee. */
function make(title: string, n: number, H: number, cueBeats: number[]): Score {
  for (;;) {
    const cells = Array.from({ length: 18 }, (_, c) => c).sort(() => rnd() - 0.5);
    const home = cells.slice(0, n),
      blocked = cells.slice(n, n + 2).sort((a, b) => a - b);
    const base: Score = { title, home, blocked, haze: Array.from({ length: H }, () => 2 + Math.floor(rnd() * 12)), seal: [0, 4, 9], cues: [] };
    const poses: Pose[] = [home];
    for (let t = 1; t <= H; t++) {
      const prev = poses[t - 1];
      const opts = allTargets(prev).filter(
        (x) =>
          !targetProblem(base, prev, x) &&
          !breach(base.seal, visibleWall(prev, x)) &&
          x.every(
            (c, i) =>
              Math.abs((c % 3) - (home[i] % 3)) + Math.abs((((c / 3) | 0) % 3) - (((home[i] / 3) | 0) % 3)) + Math.abs(((c / 9) | 0) - ((home[i] / 9) | 0)) <=
              H - t,
          ),
      );
      if (!opts.length) break;
      poses.push(opts[Math.floor(rnd() * opts.length)]);
    }
    if (poses.length !== H + 1 || poses[H].join() !== home.join() || wallSet(home).length < 1) continue;
    base.cues = cueBeats.map((beat) => ({ beat, masks: project(poses[beat]) }));
    if (guaranteed(base, model)) return base;
  }
}
const twins = make('The Twins (STAND-IN)', 2, 6, [2, 4]);
const ferry = make('The Ferryman (STAND-IN)', 3, 6, [3]);
writeFileSync('data/orbit.json', JSON.stringify(twins, null, 2));
writeFileSync('data/tide.json', JSON.stringify(ferry, null, 2));

/** Command files: open, then queue/record pairs following the policy with one stall. */
for (const [file, scoreName, score] of [
  ['premiere', 'orbit', twins],
  ['encore', 'tide', ferry],
] as const) {
  const planner = new Planner(score, model);
  const commands: any[] = [{ key: `${file}-open`, version: 0, action: 'open', score: scoreName }];
  let pose = score.home,
    used = false,
    version = 1;
  for (let t = 0; t < score.haze.length; t++) {
    const target = planner.solve(t, pose, used).best!;
    const moving = target.findIndex((c, i) => c !== pose[i]);
    const stall: number = !used && moving >= 0 ? moving : -1;
    commands.push({ key: `${file}-q${t + 1}`, version: version++, action: 'queue', target });
    commands.push({ key: `${file}-r${t + 1}`, version: version++, action: 'record', stall });
    pose = stall < 0 ? target : target.map((c, i) => (i === stall ? pose[i] : c));
    used = used || stall >= 0;
  }
  commands.push({ key: `${file}-submit`, version: version++, action: 'submit' }, { key: `${file}-publish`, version: version++, action: 'publish' });
  writeFileSync(`data/${file}.json`, JSON.stringify({ note: 'STAND-IN command file', show: file, commands }, null, 2));
}
console.log('stand-in data written to data/');
