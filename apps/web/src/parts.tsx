import React, { useEffect, useState } from 'react';
import { Tower } from './tower';
export const L = 'ABCD';
export const NAMES = ['East', 'West', 'Roof'];
export const cellName = (c: number) => `${c} (x${c % 3} y${Math.floor(c / 3) % 3} z${Math.floor(c / 9)})`;
export const proj = [(c: number) => (c % 3) + 3 * Math.floor(c / 9), (c: number) => (Math.floor(c / 3) % 3) + 3 * Math.floor(c / 9), (c: number) => c % 9];
export const wallMark = (c: number) => (c % 3) + (Math.floor(c / 3) % 3) + 5 * Math.floor(c / 9);
const names = (pose: number[], f: (c: number) => number, p: number) =>
  pose
    .map((c, i) => (f(c) === p ? L[i] : ''))
    .filter(Boolean)
    .join(', ');

/** Flat plan of both levels: the keyboard-friendly twin of the 3D tower. */
export function Levels({
  pose,
  ghost,
  blocked,
  selected,
  onCube,
  onCell,
  aim,
}: {
  pose: number[];
  ghost?: number[];
  blocked: number[];
  selected?: number | null;
  onCube?: (i: number) => void;
  onCell?: (c: number) => void;
  aim?: number[];
}) {
  return (
    <div className="row levels">
      {[1, 0].map((z) => (
        <figure key={z}>
          <figcaption>{z ? 'Upper level (z 1)' : 'Lower level (z 0)'}</figcaption>
          <div className="grid g3">
            {Array.from({ length: 9 }, (_, i) => {
              const c = i + 9 * z,
                who = pose.indexOf(c),
                was = ghost?.indexOf(c) ?? -1,
                goal = aim ? aim.findIndex((a, k) => a === c && a !== pose[k]) : -1,
                shut = blocked.includes(c);
              return (
                <button
                  key={c}
                  type="button"
                  aria-label={`cell ${c}${who >= 0 ? ` cube ${L[who]}` : ''}${goal >= 0 ? ` target of ${L[goal]}` : ''}${shut ? ' blocked' : ''}`}
                  className={`cell${shut ? ' blocked' : ''}${who >= 0 ? ` cube c${who}` : ''}${who >= 0 && selected === who ? ' sel' : ''}${goal >= 0 ? ' goal' : ''}`}
                  onClick={() => (who >= 0 && who !== selected && onCube ? onCube(who) : onCell ? onCell(c) : undefined)}
                >
                  {who >= 0 ? L[who] : goal >= 0 ? `→${L[goal]}` : was >= 0 ? <span className="ghost">{L[was]}</span> : ''}
                  <small>{c}</small>
                </button>
              );
            })}
          </div>
        </figure>
      ))}
    </div>
  );
}

export function Screen({
  title,
  lamp,
  cols,
  rows,
  dark,
  cue,
  marked,
  changed,
  onPixel,
  classes,
}: {
  title: string;
  lamp: string;
  cols: number;
  rows: number;
  dark: number[];
  cue?: number[];
  marked?: number[];
  changed?: number[];
  onPixel?: (p: number) => void;
  classes?: (p: number) => string;
}) {
  return (
    <figure className={`screen ${lamp}`}>
      <figcaption>{title}</figcaption>
      <div className="grid sheet" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, width: `${cols * 2.5}rem` }}>
        {Array.from({ length: cols * rows }, (_, p) => {
          const wrong = cue && cue.includes(p) !== dark.includes(p);
          return (
            <button
              key={p}
              type="button"
              aria-label={`${title} pixel ${p} ${dark.includes(p) ? 'dark' : 'light'}${wrong ? ', differs from the cue' : ''}`}
              onClick={() => onPixel?.(p)}
              className={`px${dark.includes(p) ? ' dark' : ''}${marked?.includes(p) ? ' sel' : ''}${wrong ? ' diff' : ''}${changed?.includes(p) ? ' changed' : ''} ${classes?.(p) ?? ''}`}
            >
              {p}
            </button>
          );
        })}
      </div>
    </figure>
  );
}

/** Tower, plan, three audience screens and the salt wall, all linked: choose a cube, a pixel or a wall mark to trace it. */
export function Scene({
  pose,
  previous,
  planned,
  stalled,
  cue,
  seal,
  blocked,
}: {
  pose: number[];
  previous?: number[];
  planned?: number[];
  stalled?: number;
  cue?: number[][];
  seal: number[];
  blocked: number[];
}) {
  const [pix, setPix] = useState<[number, number] | null>(null); // screen 3 is the salt wall
  const [cube, setCube] = useState<number | null>(null);
  useEffect(() => setPix(null), [pose.join()]);
  const choose = (i: number) => {
    setPix(null);
    setCube(cube === i ? null : i);
  };
  const now = pose.map(wallMark),
    old = (previous ?? []).map(wallMark),
    visible = [...new Set([...now, ...old])],
    breach = seal.every((p) => visible.includes(p)),
    list = (f: (m: number) => boolean) =>
      visible
        .filter(f)
        .sort((a, b) => a - b)
        .join(', ') || 'none';
  const without = (i: number) => pose.filter((_, k) => k !== i);
  return (
    <div className="scene">
      <Tower pose={pose} planned={planned} stalled={stalled} blocked={blocked} selected={cube} onCube={choose} />
      <div className="boards">
        <div className="row">
          {NAMES.map((n, s) => (
            <Screen
              key={n}
              title={n}
              lamp={n.toLowerCase()}
              cols={3}
              rows={s === 2 ? 3 : 2}
              dark={pose.map(proj[s])}
              cue={cue?.[s]}
              marked={cube !== null ? [proj[s](pose[cube])] : pix?.[0] === s ? [pix[1]] : []}
              onPixel={(p) => {
                setPix([s, p]);
                setCube(null);
              }}
            />
          ))}
          <Screen
            title="Salt wall"
            lamp="wall"
            cols={5}
            rows={2}
            dark={visible}
            marked={cube !== null ? [wallMark(pose[cube])] : pix?.[0] === 3 ? [pix[1]] : []}
            onPixel={(p) => {
              setPix([3, p]);
              setCube(null);
            }}
            classes={(p) => (now.includes(p) && old.includes(p) ? 'both' : old.includes(p) ? 'old' : '') + (seal.includes(p) ? ' seal' : '')}
          />
        </div>
        <p className={breach ? 'verdict bad' : 'verdict'} role={breach ? 'alert' : undefined}>
          {breach ? 'Seal breach: every seal pixel is visible.' : 'The seal is not visible.'}{' '}
          {cue
            ? cue.every((want, s) => want.join() === [...new Set(pose.map(proj[s]))].sort((a, b) => a - b).join())
              ? 'This cue is satisfied.'
              : 'This cue is not satisfied; wrong pixels are ringed.'
            : 'No cue on this beat.'}
        </p>
        <p className="legend">
          <span className="key new" /> fresh {list((m) => now.includes(m) && !old.includes(m))}
          <span className="key both" /> in both frames {list((m) => now.includes(m) && old.includes(m))}
          <span className="key old" /> left from the previous frame {list((m) => !now.includes(m))}
          <span className="key seal" /> seal {seal.join(', ')}
        </p>
        <Levels pose={pose} ghost={previous} blocked={blocked} selected={cube} onCube={choose} />
        <div className="trace" aria-live="polite">
          <span>Trace a cube</span>
          {pose.map((_, i) => (
            <button key={i} type="button" className={`chip c${i}${cube === i ? ' on' : ''}`} aria-pressed={cube === i} onClick={() => choose(i)}>
              {L[i]}
            </button>
          ))}
          {cube !== null ? (
            <p>
              {L[cube]} in cell {pose[cube]} casts on East {proj[0](pose[cube])}, West {proj[1](pose[cube])}, Roof {proj[2](pose[cube])} and wall mark{' '}
              {wallMark(pose[cube])}. Without {L[cube]} the dark pixels would be{' '}
              {NAMES.map((n, s) => `${n} {${[...new Set(without(cube).map(proj[s]))].sort((a, b) => a - b).join(', ')}}`).join(', ')}.
            </p>
          ) : pix?.[0] === 3 ? (
            <p>
              Wall mark {pix[1]}: now made by {names(pose, wallMark, pix[1]) || 'no cube'}; in the previous frame by{' '}
              {names(previous ?? [], wallMark, pix[1]) || 'no cube'}.
            </p>
          ) : pix ? (
            <p>
              {NAMES[pix[0]]} pixel {pix[1]}: cubes on this ray are {names(pose, proj[pix[0]], pix[1]) || 'none'}.
            </p>
          ) : (
            <p>Choose a cube, a screen pixel or a wall mark to see what casts it.</p>
          )}
        </div>
      </div>
    </div>
  );
}
