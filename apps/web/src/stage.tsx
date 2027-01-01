import React, { useCallback, useEffect, useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { aim, api, chooseOutcome, clear, command, journalLoaded, loaded, pick, prepare, previewed, useAct, useApp } from './store';
import { Scene, Levels, L, cellName } from './parts';

export function Stage() {
  const { show = 'orbit' } = useParams();
  const [params, setParams] = useSearchParams();
  const pinned = params.get('v');
  const act = useAct();
  const { view, journal } = useApp((s) => s.show);
  const refresh = useCallback(async () => {
    const r = await act(api({ path: `/shows/${show}${pinned === null ? '' : `?version=${pinned}`}`, quiet: true }));
    if (api.fulfilled.match(r)) act(loaded({ ...r.payload, pinned: pinned !== null, requestedLatest: pinned === null }));
    const j = await act(api({ path: `/shows/${show}/events`, quiet: true }));
    if (api.fulfilled.match(j)) act(journalLoaded(j.payload));
  }, [act, show, pinned]);
  useEffect(() => {
    act(clear());
  }, [act, show]);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 2000);
    window.addEventListener('online', refresh);
    return () => {
      clearInterval(t);
      window.removeEventListener('online', refresh);
    };
  }, [refresh]);

  if (!view || view.show !== show) return <p className="loading">Raising the curtain on {show}…</p>;
  const go = (v: number) => setParams({ v: String(v) });
  return (
    <>
      <header className="title">
        <h1>
          Show “{show}” <span className={`badge ${view.state.status}`}>{view.state.status}</span>
        </h1>
        <p>
          Version {view.version} of {view.latestVersion}
          {view.state.score && (
            <>
              , score <Link to={`/policy/${view.state.score}`}>{view.state.score}</Link>, model {view.state.modelVersion}
            </>
          )}
          {view.parent && <>, revised from {view.parent}</>}
        </p>
        <div className="bar">
          {pinned === null ? <span className="tag live">LIVE</span> : <span className="tag pin">PINNED v{pinned}</span>}
          <button disabled={view.version <= 0} onClick={() => go(view.version - 1)}>
            Earlier version
          </button>
          <button disabled={view.version >= view.latestVersion} onClick={() => go(view.version + 1)}>
            Later version
          </button>
          {pinned !== null && (
            <button className="primary" onClick={() => setParams({})}>
              Go live
            </button>
          )}
        </div>
      </header>
      <Desk show={show} view={view} refresh={refresh} pinned={pinned !== null} />
      {view.score && <Performance view={view} />}
      <section className="panel">
        <h2>Decisions</h2>
        {!journal.length && <p>No decision has been accepted yet.</p>}
        <ol className="decisions">
          {journal.map((j: any) => (
            <li key={j.version} className={j.version === view.version ? 'here' : ''}>
              <button onClick={() => go(j.version)}>v{j.version}</button>
              <span className={`who-${j.role}`}>{j.actor}</span> {j.action} {j.input.target ? `[${j.input.target.join(', ')}]` : ''}
              {j.action === 'record' ? (j.input.stall < 0 ? 'full execution' : `stall of ${L[j.input.stall]}`) : ''}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

function Performance({ view }: { view: any }) {
  const history = view.state.history as any[],
    score = view.score,
    last: number = view.state.beat;
  const [beat, setBeat] = useState(last);
  const [playing, setPlaying] = useState(false);
  const [follow, setFollow] = useState(true);
  useEffect(() => {
    if (follow) setBeat(last);
  }, [last, follow]);
  useEffect(() => {
    if (!playing) return;
    if (beat >= last) return setPlaying(false);
    const t = setTimeout(() => setBeat(beat + 1), 1300);
    return () => clearTimeout(t);
  }, [playing, beat, last]);
  const move = (b: number) => {
    setFollow(false);
    setPlaying(false);
    setBeat(Math.max(0, Math.min(last, b)));
  };
  const b = Math.min(beat, last);
  const h = history[b - 1];
  const sofar = history.slice(0, b);
  const sum = (k: string) => sofar.reduce((t, x) => t + x[k], 0);
  return (
    <section className="panel stagebox">
      <div className="bar" role="group" aria-label="Replay controls">
        <button onClick={() => move(b - 1)}>Step back</button>
        <button
          className="primary"
          disabled={!last}
          onClick={() => {
            setFollow(false);
            if (!playing && b >= last) setBeat(0);
            setPlaying(!playing);
          }}
        >
          {playing ? 'Pause' : 'Replay'}
        </button>
        <button onClick={() => move(b + 1)}>Step forward</button>
        {!follow && <button onClick={() => (setFollow(true), setPlaying(false))}>Return to the current beat</button>}
      </div>
      <div className="timeline" style={{ '--done': b / score.haze.length } as React.CSSProperties}>
        {Array.from({ length: score.haze.length + 1 }, (_, t) => {
          const cue = score.cues.some((c: any) => c.beat === t),
            stall = history[t - 1]?.stall >= 0;
          return (
            <button
              key={t}
              disabled={t > last}
              aria-label={`beat ${t}${cue ? ', cue' : ''}${stall ? ', stall' : ''}`}
              className={`${t === b ? 'on' : ''}${cue ? ' cue' : ''}${stall ? ' stall' : ''}`}
              onClick={() => move(t)}
            >
              {t}
            </button>
          );
        })}
      </div>
      <p className="beatline">
        <strong>
          Beat {b} of {score.haze.length}
        </strong>
        <span>Energy {sum('energy')}</span>
        <span>Loss {sum('loss')}</span>
        <span>Stall allowance {sofar.some((x) => x.stall >= 0) ? 'used' : 'available'}</span>
        {h && (
          <span>
            Planned [{h.target.join(', ')}], realised [{h.pose.join(', ')}]{h.stall >= 0 ? `: ${L[h.stall]} stalled` : ''}
          </span>
        )}
      </p>
      <Scene
        pose={h ? h.pose : score.home}
        previous={h?.from}
        planned={h?.target}
        stalled={h && h.stall >= 0 ? h.stall : undefined}
        cue={score.cues.find((c: any) => c.beat === b)?.masks}
        seal={score.seal}
        blocked={score.blocked}
      />
    </section>
  );
}

const WAITING: Record<string, Record<string, string>> = {
  Dark: { director: 'Choose a certified score and open the show.', other: 'Waiting for the director to open the show.' },
  Live: { director: 'Choose the next target, check it in a private preview, then queue it.', other: 'Waiting for the director to queue the next target.' },
  Pending: { operator: 'Report what the cubes actually did.', other: 'Waiting for the operator to record the outcome.' },
  Review: { critic: 'Check the performance, then publish it.', other: 'Waiting for the critic to review the performance.' },
  Published: { other: 'This performance is published and can no longer change.' },
};

function Desk({ show, view, refresh, pinned }: { show: string; view: any; refresh: () => void; pinned: boolean }) {
  const act = useAct();
  const role = useApp((s) => s.auth.role)!;
  const busy = useApp((s) => s.ui.status === 'pending');
  const { target, outcome, cube, preview } = useApp((s) => s.desk);
  const { state, guide } = view;
  const status: string = state.status;
  const [scores, setScores] = useState<any[]>([]);
  const [score, setScore] = useState('');
  const pose: number[] = state.pose;
  useEffect(() => {
    act(prepare(guide?.preferred ?? pose));
  }, [act, show, view.version]);
  useEffect(() => {
    if (status === 'Dark') act(api({ path: '/scores', quiet: true })).then((r) => api.fulfilled.match(r) && setScores(r.payload));
  }, [act, status]);
  const choice = view.boundScore ?? (score || (scores.some((s) => s.name === show) ? show : 'orbit'));
  const send = async (body: object, done: string) => {
    await act(command({ show, version: view.latestVersion, body, done }));
    refresh();
  };
  const check = async () => {
    const r = await act(
      api({
        path: '/check',
        body: { score: state.score, beat: state.beat, pose, used: state.used, target, stall: outcome },
        done: 'Preview ready. The live show has not moved.',
      }),
    );
    if (api.fulfilled.match(r)) act(previewed(r.payload));
  };
  const report = async () => {
    const r = await act(api({ path: `/shows/${show}/report`, done: 'Report opened in a new tab.' }));
    if (api.fulfilled.match(r)) window.open(URL.createObjectURL(new Blob([r.payload], { type: 'text/html' })));
  };
  const moving = target.map((c, i) => (c !== pose[i] ? i : -1)).filter((i) => i >= 0);
  const off = pinned || busy;
  const complete = status === 'Live' && state.beat === view.score?.haze.length;
  return (
    <section className={`panel desk ${role}`}>
      <h2>{role[0].toUpperCase() + role.slice(1)}’s desk</h2>
      <p>
        {pinned
          ? 'This is a historical view, so commands are disabled.'
          : complete
            ? role === 'director'
              ? 'The performance is complete. Submit it for review.'
              : 'Waiting for the director to submit the performance.'
            : (WAITING[status][role] ?? WAITING[status].other)}
      </p>
      <div className="bar">
        {role === 'director' && status === 'Dark' && (
          <>
            <label>
              Score{' '}
              <select value={choice} disabled={!!view.boundScore} onChange={(e) => setScore(e.target.value)}>
                {(view.boundScore ? [{ name: view.boundScore }] : scores).map((s) => (
                  <option key={s.name}>{s.name}</option>
                ))}
              </select>
            </label>
            <button className="primary" disabled={off} onClick={() => send({ action: 'open', score: choice }, 'Show opened.')}>
              Open show
            </button>
          </>
        )}
        {status === 'Pending' && (
          <p className="pending">
            Pending instruction:{' '}
            {state.pending
              .map((c: number, i: number) => (c === pose[i] ? '' : `${L[i]} ${pose[i]} → ${c}`))
              .filter(Boolean)
              .join(', ') || 'every cube waits'}
          </p>
        )}
        {role === 'operator' && status === 'Pending' && (
          <>
            <button className="primary" disabled={off} onClick={() => send({ action: 'record', stall: -1 }, 'Full execution recorded.')}>
              Full execution
            </button>
            {!state.used &&
              state.pending.map(
                (c: number, i: number) =>
                  c !== pose[i] && (
                    <button key={i} disabled={off} onClick={() => send({ action: 'record', stall: i }, `Stall of ${L[i]} recorded.`)}>
                      {L[i]} stalled
                    </button>
                  ),
              )}
          </>
        )}
        {role === 'director' && complete && (
          <button className="primary" disabled={off} onClick={() => send({ action: 'submit' }, 'Submitted for review.')}>
            Submit for review
          </button>
        )}
        {role === 'critic' && status === 'Review' && (
          <button className="primary" disabled={off} onClick={() => send({ action: 'publish' }, 'Verified and published.')}>
            Verify and publish
          </button>
        )}
        {(status === 'Review' || status === 'Published') && (
          <span className="tag">{state.followedPolicy ? 'Followed the preferred policy' : 'Valid alternative to the preferred policy'}</span>
        )}
        {state.score && <button onClick={report}>Printable critic report</button>}
      </div>
      {guide && status === 'Live' && (
        <div className="plan">
          <div>
            <p>
              Preferred target <strong>[{guide.preferred?.join(', ') ?? 'none'}]</strong>, guaranteed energy and loss ({guide.value?.join(', ') ?? 'losing'}).{' '}
              {guide.counts.geometric} instructions are geometrically possible; {guide.counts.admissible} keep the guarantee.
            </p>
            <fieldset>
              <legend>Next target</legend>
              <p>Choose a cube, then its destination cell.</p>
              <Levels
                pose={pose}
                blocked={view.score.blocked}
                aim={target}
                selected={cube}
                onCube={(i) => act(pick(i))}
                onCell={(c) => act(aim({ cube, cell: c }))}
              />
              <div className="bar">
                {pose.map((_, i) => (
                  <label key={i}>
                    {L[i]}{' '}
                    <select aria-label={`target ${L[i]}`} value={target[i] ?? pose[i]} onChange={(e) => act(aim({ cube: i, cell: Number(e.target.value) }))}>
                      {Array.from({ length: 18 }, (_, c) => (
                        <option key={c} value={c}>
                          {cellName(c)}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                <label>
                  Outcome{' '}
                  <select value={outcome} onChange={(e) => act(chooseOutcome(Number(e.target.value)))}>
                    <option value={-1}>full execution</option>
                    {!state.used &&
                      moving.map((i) => (
                        <option key={i} value={i}>
                          {L[i]} stalls
                        </option>
                      ))}
                  </select>
                </label>
              </div>
              <div className="bar">
                <button onClick={check}>Preview</button>
                <button onClick={() => act(prepare(guide.preferred ?? pose))}>Use preferred</button>
                {role === 'director' && (
                  <button className="primary" disabled={off} onClick={() => send({ action: 'queue', target }, 'Target queued.')}>
                    Queue target
                  </button>
                )}
              </div>
            </fieldset>
          </div>
        </div>
      )}
      {preview && status === 'Live' && (
        <div className="preview">
          <h3>PREVIEW ONLY</h3>
          <p>
            {preview.legal
              ? `Beat ${state.beat + 1} would realise [${preview.realised.join(', ')}]. ${preview.admissible ? 'This instruction keeps the guarantee.' : 'This instruction cannot be queued live.'}`
              : 'This instruction is not legal.'}{' '}
            {preview.reason && `Reason: ${preview.reason}.`}
          </p>
          {preview.legal && (
            <Scene
              pose={preview.realised}
              previous={pose}
              planned={preview.proposed}
              stalled={preview.stall >= 0 ? preview.stall : undefined}
              cue={view.score.cues.find((c: any) => c.beat === state.beat + 1)?.masks}
              seal={view.score.seal}
              blocked={view.score.blocked}
            />
          )}
        </div>
      )}
    </section>
  );
}
