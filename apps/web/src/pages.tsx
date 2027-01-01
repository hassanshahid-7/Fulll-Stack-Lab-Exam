import React, { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, edit, useAct, useApp } from './store';
import { Scene, Screen, L, NAMES } from './parts';

function useData(path: string | null, body?: unknown) {
  const act = useAct();
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    let live = true;
    setData(null);
    if (path)
      act(api({ path, body, quiet: true })).then((r) => live && setData(api.fulfilled.match(r) ? r.payload : { failed: r.payload ?? 'request failed' }));
    return () => {
      live = false;
    };
  }, [path, JSON.stringify(body)]);
  return data;
}
function save(name: string, data: unknown) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  a.download = name;
  a.click();
}
const masksOf = (c: any): number[][] => c.masks ?? [c.east, c.west, c.roof];

function CueRow({ cue, title, changed, onPixel }: { cue: any; title: string; changed?: number[][]; onPixel?: (screen: number, pixel: number) => void }) {
  return (
    <div className="cuerow">
      <h4>{title}</h4>
      <div className="row">
        {masksOf(cue).map((m, s) => (
          <Screen
            key={s}
            title={NAMES[s]}
            lamp={NAMES[s].toLowerCase()}
            cols={3}
            rows={s === 2 ? 3 : 2}
            dark={m}
            changed={changed?.filter((e) => e[1] === s).map((e) => e[2])}
            onPixel={onPixel && ((p) => onPixel(s, p))}
          />
        ))}
      </div>
    </div>
  );
}

export function Editor() {
  const act = useAct();
  const role = useApp((s) => s.auth.role);
  const { name, text } = useApp((s) => s.draft);
  const [version, setVersion] = useState(0);
  const [scores, setScores] = useState<any[]>([]);
  const [analysis, setAnalysis] = useState<any>(null);
  const [edits, setEdits] = useState<any>(null);
  const [revision, setRevision] = useState('');
  const [made, setMade] = useState<string | null>(null);
  useEffect(() => {
    act(api({ path: '/scores', quiet: true })).then((r) => {
      if (!api.fulfilled.match(r)) return;
      setScores(r.payload);
      if (!text && r.payload[0]) act(edit({ text: JSON.stringify(r.payload[0].body, null, 1) }));
    });
  }, [act, version]);
  let score: any = null;
  try {
    score = JSON.parse(text);
    if (!Array.isArray(score.cues)) score = null;
  } catch {
    score = null;
  }
  const put = (s: any) => {
    act(edit({ text: JSON.stringify(s, null, 1) }));
    setAnalysis(null);
  };
  const change = (f: (s: any) => void) => {
    const s = JSON.parse(text);
    f(s);
    put(s);
  };
  const run = async (path: string, body: unknown, done: string) => {
    const r = await act(api({ path, body, done }));
    return api.fulfilled.match(r) ? r.payload : null;
  };
  const stored = scores.find((s) => s.name === name);
  return (
    <>
      <header className="title">
        <h1>Score editor</h1>
        <p>Stored scores never change. Start from one, edit the copy, then save it under a new name.</p>
        <div className="bar">
          {scores.map((s) => (
            <button
              key={s.name}
              className={s.name === name ? 'on' : ''}
              onClick={() => {
                put(s.body);
                act(edit({ name: s.name }));
                setEdits(null);
                setMade(null);
              }}
            >
              {s.name}
              {s.parent && <small> from {s.parent}</small>}
            </button>
          ))}
        </div>
      </header>
      <section className="panel">
        {score ? (
          <>
            <h2>{score.title}</h2>
            <p>
              Home [{score.home?.join(', ')}], blocked [{score.blocked?.join(', ')}], seal [{score.seal?.join(', ')}], {score.haze?.length} beats with haze [
              {score.haze?.join(', ')}]. Select a pixel to toggle it.
            </p>
            {score.cues.map((c: any, i: number) => (
              <div key={i} className="cueedit">
                <label>
                  Beat{' '}
                  <input
                    type="number"
                    min={0}
                    max={score.haze?.length}
                    value={c.beat}
                    onChange={(e) => change((s) => (s.cues[i].beat = Number(e.target.value)))}
                  />
                </label>
                <CueRow
                  cue={c}
                  title={`Cue ${i + 1}`}
                  onPixel={(sc, p) =>
                    change((s) => {
                      const m = masksOf(s.cues[i])[sc];
                      const at = m.indexOf(p);
                      if (at >= 0) m.splice(at, 1);
                      else m.push(p);
                      m.sort((a, b) => a - b);
                    })
                  }
                />
              </div>
            ))}
          </>
        ) : (
          <p className="bad">The score text is not valid JSON with a cues list.</p>
        )}
        <details>
          <summary>Edit as JSON</summary>
          <textarea aria-label="score json" rows={16} value={text} onChange={(e) => act(edit({ text: e.target.value }))} />
        </details>
        <div className="bar">
          <label>
            Name <input value={name} pattern="[a-z0-9_\-]{1,40}" onChange={(e) => act(edit({ name: e.target.value }))} />
          </label>
          <button disabled={!score} onClick={async () => setAnalysis(await run('/analysis', { draft: score }, 'Draft analysed.'))}>
            Analyse draft
          </button>
          {role === 'director' && (
            <button
              className="primary"
              disabled={!score || !!stored}
              onClick={async () => {
                if (await run('/scores', { name, score }, `Saved as ${name}.`)) setVersion(version + 1);
              }}
            >
              Save new score
            </button>
          )}
          {stored && (
            <>
              <Link className="button" to={`/policy/${name}`}>
                Plan {name}
              </Link>
              <button
                onClick={async () => {
                  setEdits(await run('/edits', { score: name }, 'Search finished.'));
                  setRevision(`${name}-rev`);
                  setMade(null);
                }}
              >
                Smallest concession
              </button>
            </>
          )}
        </div>
      </section>
      {analysis && (
        <section className="panel rise">
          <h2>Static analysis</h2>
          <p>
            {analysis.uninterrupted.feasible ? 'The score can be performed if nothing stalls.' : 'The score cannot be performed even when nothing stalls.'} Save
            it and open its policy to test the guarantee.
          </p>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Cue beat</th>
                  <th>Distinct occupied sets</th>
                  <th>Labelled assignments</th>
                  <th>Examples of occupied cells</th>
                </tr>
              </thead>
              <tbody>
                {analysis.placements.map((p: any) => (
                  <tr key={p.beat}>
                    <td>{p.beat}</td>
                    <td>{p.sets}</td>
                    <td>{p.assignments}</td>
                    <td>
                      {p.examples
                        .slice(0, 6)
                        .map((e: number[]) => `{${e.join(', ')}}`)
                        .join('  ') || 'none: this image is unattainable'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Distance-minimising director without stalls:{' '}
            {analysis.distanceDirector.succeeds ? 'reaches the close.' : analysis.distanceDirector.trace.flatMap((t: any) => t.violations).join('; ')}
          </p>
        </section>
      )}
      {edits && (
        <section className="panel rise">
          <h2>Smallest concession for {name}</h2>
          {!edits.possible ? (
            <p>No concession exists: {edits.reason}.</p>
          ) : edits.size === 0 ? (
            <p>None needed. The submitted score already has a guaranteed performance.</p>
          ) : (
            <>
              <p>
                {edits.size} pixel {edits.size === 1 ? 'change' : 'changes'}:{' '}
                {edits.edits.map(([b, s, p]: number[]) => `beat ${b}, ${NAMES[s]} audience, pixel ${p}`).join('; ')}.
              </p>
              {edits.original.cues.map((c: any, i: number) => {
                const mine = edits.edits.filter((e: number[]) => e[0] === c.beat);
                return (
                  <div key={i} className="compare">
                    <CueRow cue={c} changed={mine} title={`Submitted, beat ${c.beat}`} />
                    <CueRow
                      cue={edits.revised.cues[i]}
                      changed={mine}
                      title={mine.length ? `Proposed: seen by ${[...new Set(mine.map((e: number[]) => NAMES[e[1]]))].join(', ')}` : 'Proposed: unchanged'}
                    />
                  </div>
                );
              })}
              {role === 'director' && !made && (
                <div className="bar">
                  <label>
                    New score and show <input value={revision} onChange={(e) => setRevision(e.target.value)} />
                  </label>
                  <button
                    className="primary"
                    onClick={async () => {
                      const r = await run('/edits/accept', { score: name, name: revision }, `Created ${revision}.`);
                      if (r) {
                        setMade(r.name);
                        setVersion(version + 1);
                      }
                    }}
                  >
                    Accept the concession
                  </button>
                </div>
              )}
              {made && (
                <p>
                  The original is unchanged. <Link to={`/stage/${made}`}>Open the new show {made}</Link>
                </p>
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}

const describe = (from: number[], to: number[]) =>
  to
    .map((c, i) => (c === from[i] ? '' : `${L[i]} ${from[i]} → ${c}`))
    .filter(Boolean)
    .join(', ') || 'every cube waits';

export function Policy() {
  const { score = 'orbit' } = useParams();
  const [params, setParams] = useSearchParams();
  const plan = useData('/plan', { score });
  const source = useData(`/scores/${score}`);
  const cert = useData(`/certificates/${score}`);
  const scores = useData('/scores');
  if (!plan || !source || !cert) return <p className="loading">Calculating the exact policy for {score}…</p>;
  if (plan.failed)
    return (
      <p className="panel">
        The policy for {score} could not be loaded: {plan.failed}
      </p>
    );
  const s = source.body;
  const beat = Number(params.get('beat') ?? 0),
    used = params.get('used') === '1',
    pose: number[] = params.get('pose')?.split(',').map(Number) ?? s.home,
    from = params.get('from')?.split(',').map(Number);
  const go = (next: number[], stall: number) =>
    setParams({ beat: String(beat + 1), pose: next.join(','), from: pose.join(','), used: used || stall >= 0 ? '1' : '0' });
  const c = plan.comparison;
  return (
    <>
      <header className="title">
        <h1>Policy for {score}</h1>
        <p className={plan.feasible ? 'good' : 'bad'}>
          {plan.feasible
            ? `Guaranteed: whatever stalls, energy and loss never exceed (${plan.guaranteed.join(', ')}). Without a stall the total is (${plan.uninterrupted.total.join(', ')}).`
            : 'No performance of this score can be guaranteed.'}
        </p>
        <div className="bar">
          {Array.isArray(scores) &&
            scores.map((x: any) => (
              <Link key={x.name} className={`button${x.name === score ? ' on' : ''}`} to={`/policy/${x.name}`}>
                {x.name}
              </Link>
            ))}
          <button onClick={() => save(`${score}.certificate.json`, cert)}>Export certificate</button>
          <button onClick={() => save(`${score}.score.json`, s)}>Export score</button>
        </div>
        <p className="legend">
          Model {plan.model}, {plan.stats.statesExplored} states in {plan.stats.elapsedMs} ms, peak process memory {plan.stats.processPeakRssMb} MB, score hash{' '}
          {plan.scoreHash.slice(0, 12)}.
        </p>
      </header>
      <section className="panel">
        <div className="bar">
          <h2>
            Beat {beat} of {s.haze.length}, stall {used ? 'already used' : 'still possible'}
          </h2>
          {beat > 0 && <button onClick={() => setParams({})}>Back to the opening</button>}
        </div>
        {plan.feasible ? (
          <Decision score={score} beat={beat} pose={pose} used={used} onGo={go} />
        ) : (
          <Refutation cert={cert} score={s} beat={beat} pose={pose} used={used} onGo={go} />
        )}
        <Scene pose={pose} previous={from} cue={s.cues.find((q: any) => q.beat === beat)?.masks} seal={s.seal} blocked={s.blocked} />
      </section>
      {plan.feasible && (
        <section className="panel">
          <h2>A branch that reaches the worst total</h2>
          <ol className="branch">
            {plan.worstPath.map((x: any) => (
              <li key={x.t} className={x.stall >= 0 ? 'stalled' : ''}>
                <b>Beat {x.t}</b> target [{x.target.join(', ')}]{x.stall >= 0 ? `, ${L[x.stall]} stalls` : ''}
              </li>
            ))}
          </ol>
          <h2>Compared with a director who only minimises distance</h2>
          <p>
            {c.firstDifferenceBeat ? `The two first differ at beat ${c.firstDifferenceBeat}.` : 'Both choose the same targets when nothing stalls.'}{' '}
            {c.fixedViolations.length
              ? `That director fails: ${c.fixedViolations.join('; ')}.`
              : 'That director also finishes when nothing stalls, but offers no promise if a cube does.'}
          </p>
        </section>
      )}
    </>
  );
}
function Decision({
  score,
  beat,
  pose,
  used,
  onGo,
}: {
  score: string;
  beat: number;
  pose: number[];
  used: boolean;
  onGo: (pose: number[], stall: number) => void;
}) {
  const node = useData('/policy/node', { score, beat, pose, used });
  if (!node) return <p>Looking up this state…</p>;
  if (!node.target) return <p>{node.value ? 'The performance is complete and every cube is home.' : 'No instruction from this state keeps the guarantee.'}</p>;
  return (
    <>
      <p>
        Instruct <strong>{describe(pose, node.target)}</strong>. Worst remaining cost ({node.value.join(', ')}). {node.counts.geometric} instructions are
        possible and {node.counts.admissible} keep the guarantee. Choose an outcome to follow it:
      </p>
      <div className="outcomes">
        {node.outcomes.map((o: any) => {
          const changes = o.stall >= 0 && String(o.nextTarget) !== String(node.outcomes[0].nextTarget);
          return (
            <button key={o.stall} className={`outcome${o.stall >= 0 ? ' stall' : ''}`} onClick={() => onGo(o.pose, o.stall)}>
              <b>{o.stall < 0 ? 'Full execution' : `${L[o.stall]} stalls`}</b>
              <span>
                Pose [{o.pose.join(', ')}], cost ({o.immediate.join(', ')})
              </span>
              {o.nextTarget && <span>Next target [{o.nextTarget.join(', ')}]</span>}
              {changes && <em>Preferred continuation changes at beat {beat + 2}</em>}
            </button>
          );
        })}
      </div>
    </>
  );
}
function Refutation({
  cert,
  score,
  beat,
  pose,
  used,
  onGo,
}: {
  cert: any;
  score: any;
  beat: number;
  pose: number[];
  used: boolean;
  onGo: (pose: number[], stall: number) => void;
}) {
  if (cert.opening) return <p>The opening itself breaks a rule: {cert.opening}.</p>;
  const node = cert.nodes[`${beat}:${pose.join(',')}:${used ? 1 : 0}`];
  if (!node) return <p>This state is not part of the explanation for “{score.title}”.</p>;
  return (
    <>
      <p>
        Every possible instruction from here is listed with one permitted outcome that defeats it. Follow a losing state until it ends in a rule that is broken.
      </p>
      <div className="scroll tall">
        <table>
          <thead>
            <tr>
              <th>Instruction</th>
              <th>Outcome</th>
              <th>Why it fails</th>
            </tr>
          </thead>
          <tbody>
            {node.refutations.map((r: any) => (
              <tr key={r.target.join()}>
                <td>{describe(pose, r.target)}</td>
                <td>{r.stall < 0 ? 'full execution' : `${L[r.stall]} stalls`}</td>
                <td>
                  {r.violation ?? (
                    <button
                      onClick={() =>
                        onGo(
                          r.target.map((c: number, i: number) => (i === r.stall ? pose[i] : c)),
                          r.stall,
                        )
                      }
                    >
                      Leads to a losing state at beat {beat + 1}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function Journal() {
  const { show = 'orbit' } = useParams();
  const rows = useData(`/shows/${show}/events`);
  if (!rows) return <p className="loading">Reading the journal…</p>;
  if (rows.failed) return <p className="panel">The journal could not be read: {rows.failed}</p>;
  return (
    <>
      <header className="title">
        <h1>Journal of {show}</h1>
        <p>Every accepted decision, in order. Rows cannot be edited or deleted.</p>
        <div className="bar">
          <button className="primary" disabled={!rows.length} onClick={() => save(`${show}-journal.json`, rows)}>
            Export journal
          </button>
          <Link className="button" to={`/stage/${show}`}>
            Back to the stage
          </Link>
        </div>
      </header>
      <section className="panel scroll">
        {!rows.length ? (
          <p>No decision has been accepted yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                {['Version', 'Actor', 'Action', 'Input', 'Time', 'Command key', 'Request', 'Model'].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r: any) => (
                <tr key={r.version}>
                  <td>
                    <Link to={`/stage/${show}?v=${r.version}`}>v{r.version}</Link>
                  </td>
                  <td>
                    <span className={`who-${r.role}`}>{r.actor}</span>
                  </td>
                  <td>{r.action}</td>
                  <td>
                    {r.input.target
                      ? `[${r.input.target.join(', ')}]`
                      : r.action === 'record'
                        ? r.input.stall < 0
                          ? 'full execution'
                          : `${L[r.input.stall]} stalled`
                        : (r.input.score ?? '')}
                  </td>
                  <td>{new Date(r.createdAt).toLocaleString()}</td>
                  <td>
                    <code>{r.commandKey}</code>
                  </td>
                  <td>
                    <code>{r.requestId.slice(0, 8)}</code>
                  </td>
                  <td>{r.modelVersion}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}

export function Studio() {
  const d = useData('/studio/experiment');
  const [which, setWhich] = useState<'opening' | 'full' | 'stalled'>('opening');
  if (!d) return <p className="loading">Setting up the studio…</p>;
  const f = d[which];
  const wall = (title: string, marks: number[]) => (
    <Screen title={title} lamp="wall" cols={5} rows={2} dark={marks} classes={(p) => (d.seal.includes(p) ? 'seal' : '')} />
  );
  const marks = (cubes: any[]) => cubes.map((c) => c.wall);
  return (
    <>
      <header className="title">
        <h1>The caretaker’s experiment</h1>
        <p>Cubes start in cells 0, 2 and 16. A is told to move to cell 3. This studio is separate from both public shows.</p>
        <div className="bar">
          {(
            [
              ['opening', 'Opening'],
              ['full', 'A moves'],
              ['stalled', 'A stalls'],
            ] as const
          ).map(([k, t]) => (
            <button key={k} className={which === k ? 'on' : ''} aria-pressed={which === k} onClick={() => setWhich(k)}>
              {t}
            </button>
          ))}
        </div>
      </header>
      <section className="panel">
        <Scene
          pose={f.pose}
          previous={which === 'opening' ? undefined : d.opening.pose}
          planned={which === 'opening' ? undefined : d.full.pose}
          stalled={which === 'stalled' ? 0 : undefined}
          seal={d.seal}
          blocked={[]}
        />
      </section>
      <section className="panel">
        <h2>Two exposures, one photograph</h2>
        <div className="row">
          {wall('Frame at beat 0', marks(d.opening.cubes))}
          {wall('Frame if A moves', marks(d.full.cubes))}
          {wall('Photograph if A moves', d.full.wall.visible)}
          {wall('Photograph if A stalls', d.stalled.wall.visible)}
        </div>
        <p>
          A cube marks wall pixel x + y + 5z. The opening marks 0, 2 and 8. After the move A marks 1, so the frame is 1, 2 and 8. Neither frame holds the whole
          seal 0, 1, 2, but the photograph adds them together and does.
        </p>
        <h2>Why the operator’s receipt matters</h2>
        <p>
          The instruction was the same both times. Only the receipt says whether A really moved. Without it, nobody can tell which two frames the photograph
          combines, so nobody can say whether the seal should have appeared.
        </p>
      </section>
    </>
  );
}

export function Lab() {
  const act = useAct();
  const d = useData('/model');
  const [f, setF] = useState({ contrast: 40, focus: 80, haze: 5 });
  const [p, setP] = useState<any>(null);
  useEffect(() => {
    const t = setTimeout(() => act(api({ path: '/model/predict', body: f, quiet: true })).then((r) => api.fulfilled.match(r) && setP(r.payload)), 150);
    return () => clearTimeout(t);
  }, [act, f]);
  if (!d) return <p className="loading">Warming the lamps…</p>;
  const r = d.report;
  return (
    <>
      <header className="title">
        <h1>Lighting laboratory</h1>
        <p>
          Active model {d.active}. Fitted on sessions {r.split.fit}, chosen on {r.split.select}, tested on {r.split.test}.
        </p>
        {r.standInData && <p className="bad">Trained on generated test data, not on the observations supplied with the exam.</p>}
      </header>
      <section className="panel">
        <h2>Ask the model</h2>
        <div className="bar">
          {(
            [
              ['contrast', 0, 80, 20],
              ['focus', 0, 100, 20],
              ['haze', 0, 25, 1],
            ] as const
          ).map(([k, min, max, step]) => (
            <label key={k}>
              {k} {f[k]}
              <input type="range" min={min} max={max} step={step} value={f[k]} onChange={(e) => setF({ ...f, [k]: Number(e.target.value) })} />
            </label>
          ))}
        </div>
        {p && (
          <p>
            Probability that an audience recognises the image: <strong>{(p.probability * 100).toFixed(1)}%</strong>, loss {p.loss}.
          </p>
        )}
        <div className="meter">
          <i style={{ width: `${(p?.probability ?? 0) * 100}%` }} />
        </div>
      </section>
      <section className="panel">
        <h2>Calibration on the test sessions</h2>
        <p className="legend">
          <span className="key predicted" /> mean predicted <span className="key observed" /> observed
        </p>
        <div className="models">
          {Object.entries(r.test).map(([n, m]: any) => (
            <article key={n} className={n === r.chosen ? 'chosen' : ''}>
              <h3>
                {n}
                {n === r.chosen ? ' (selected)' : ''}
              </h3>
              <p>
                Mean squared error <strong>{m.brier.toFixed(4)}</strong> over {m.n} observations
              </p>
              <table>
                <thead>
                  <tr>
                    <th>Band</th>
                    <th>Count</th>
                    <th>Predicted and observed</th>
                  </tr>
                </thead>
                <tbody>
                  {m.bands.map((b: any) => (
                    <tr key={b.band}>
                      <td>{b.band}</td>
                      <td>{b.count}</td>
                      <td>
                        {b.empty ? (
                          'empty'
                        ) : (
                          <>
                            <span className="calib predicted" style={{ width: `${b.meanPredicted * 7}rem` }} /> {b.meanPredicted.toFixed(3)}
                            <br />
                            <span className="calib observed" style={{ width: `${b.observed * 7}rem` }} /> {b.observed.toFixed(3)}
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </article>
          ))}
        </div>
        <p>
          The selected model does worst on session {r.worstSession.session}: error {r.worstSession.brier.toFixed(3)}, with {r.worstSession.observedVisible} of{' '}
          {r.worstSession.n} images recognised. Session-level conditions are not among the three features, so the model cannot see them.
        </p>
      </section>
    </>
  );
}
