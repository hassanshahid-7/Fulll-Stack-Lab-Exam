import React, { useRef, useState } from 'react';
import { L } from './parts';

const U = 62; // cell size in px
const LIFT = 150; // distance between the two levels
const at = (c: number) => `translate3d(${(c % 3) * U}px, ${(Math.floor(c / 3) % 3) * U}px, ${Math.floor(c / 9) * LIFT}px)`;
const Faces = ({ label }: { label: string }) => (
  <>
    {['top', 'front', 'back', 'left', 'right'].map((f) => (
      <i key={f} className={`face ${f}`}>
        {label}
      </i>
    ))}
  </>
);

/** The hollow tower. Cubes glide because only their transform changes; a stalled cube shakes and its missed target stays as an outline. */
export function Tower({
  pose,
  planned,
  stalled,
  blocked,
  selected,
  onCube,
}: {
  pose: number[];
  planned?: number[];
  stalled?: number;
  blocked: number[];
  selected?: number | null;
  onCube?: (i: number) => void;
}) {
  const [turn, setTurn] = useState(38);
  const drag = useRef<{ x: number; turn: number } | null>(null);
  return (
    <div className="tower">
      <div
        className="tower-view"
        onPointerDown={(e) => (drag.current = { x: e.clientX, turn })}
        onPointerMove={(e) => drag.current && setTurn(drag.current.turn - (e.clientX - drag.current.x) * 0.5)}
        onPointerUp={() => (drag.current = null)}
        onPointerLeave={() => (drag.current = null)}
      >
        <div className="tower-scene" style={{ transform: `rotateX(62deg) rotateZ(${turn}deg)`, width: U * 3, height: U * 3 }} aria-hidden="true">
          {[0, 1].map((z) => (
            <div key={z} className={`floor z${z}`} style={{ transform: `translateZ(${z * LIFT}px)` }}>
              {Array.from({ length: 9 }, (_, i) => (
                <span key={i} className={blocked.includes(i + 9 * z) ? 'shut' : ''}>
                  {i + 9 * z}
                </span>
              ))}
            </div>
          ))}
          {[0, 1, 2, 3].map((i) => (
            <b key={i} className={`post p${i}`} style={{ height: LIFT }} />
          ))}
          {planned?.map((c, i) => c !== pose[i] && <div key={`p${i}`} className="cube3 outline" style={{ transform: at(c) }} />)}
          {pose.map((c, i) => (
            <div key={i} className={`cube3 c${i}${selected === i ? ' picked' : ''}`} style={{ transform: at(c) }} onClick={() => onCube?.(i)}>
              <div className={`body${stalled === i ? ' stalled' : ''}`}>
                <Faces label={L[i]} />
              </div>
            </div>
          ))}
        </div>
      </div>
      <label className="turn">
        Turn the tower
        <input type="range" min={-180} max={180} value={((((turn + 180) % 360) + 360) % 360) - 180} onChange={(e) => setTurn(Number(e.target.value))} />
      </label>
    </div>
  );
}
