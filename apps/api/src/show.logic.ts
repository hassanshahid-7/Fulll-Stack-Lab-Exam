/** The show state machine. Pure, so the service and the journal replay share one definition. */
import { Pose, energyOf, movers, realise, targetProblem } from '../../../packages/engine/core';
import { Planner, keyOf } from '../../../packages/engine/planner';

export type Role = 'director' | 'operator' | 'critic';
export type Action = 'open' | 'queue' | 'record' | 'submit' | 'publish';
export interface Command {
  key: string;
  version: number;
  action: Action;
  score?: string;
  target?: Pose;
  stall?: number;
}
export interface Beat {
  beat: number;
  target: Pose;
  stall: number;
  from: Pose;
  pose: Pose;
  energy: number;
  loss: number;
}
export interface ShowState {
  status: 'Dark' | 'Live' | 'Pending' | 'Review' | 'Published';
  score: string | null;
  scoreHash: string | null;
  modelVersion: string | null;
  beat: number;
  pose: Pose;
  used: boolean;
  pending: Pose | null;
  energy: number;
  loss: number;
  history: Beat[];
  followedPolicy: boolean;
}
export const ROLE_FOR: Record<Action, Role> = { open: 'director', queue: 'director', record: 'operator', submit: 'director', publish: 'critic' };
export const PAYLOAD: Record<Action, (keyof Command)[]> = { open: ['score'], queue: ['target'], record: ['stall'], submit: [], publish: [] };
export const dark = (): ShowState => ({
  status: 'Dark',
  score: null,
  scoreHash: null,
  modelVersion: null,
  beat: 0,
  pose: [],
  used: false,
  pending: null,
  energy: 0,
  loss: 0,
  history: [],
  followedPolicy: true,
});

export class Refused extends Error {
  constructor(
    public status: 400 | 409,
    message: string,
  ) {
    super(message);
  }
}
const no = (m: string, status: 400 | 409 = 409) => {
  throw new Refused(status, m);
};

export interface Context {
  scoreName?: string;
  scoreHash?: string;
  planner: Planner;
  /** Answer worked out off the request thread for exactly this state; computed here only during replay. */
  advice?: { admissible: boolean; preferred: Pose | null };
}

export function apply(state: ShowState, c: Command, ctx: Context): ShowState {
  const p = ctx.planner,
    H = p.H;
  if (c.action === 'open') {
    if (state.status !== 'Dark') no('show is already open');
    if (p.root().v === Infinity) no('score is not certified: no guaranteed performance exists');
    return { ...dark(), status: 'Live', score: c.score!, scoreHash: ctx.scoreHash!, modelVersion: p.model.version, pose: [...p.score.home] };
  }
  if (c.action === 'queue') {
    if (state.status !== 'Live') no(`cannot queue while ${state.status}`);
    if (state.beat >= H) no('the last beat has been performed');
    const target = c.target!;
    const problem = targetProblem(p.score, state.pose, target);
    if (problem) no(problem);
    const advice = ctx.advice ?? {
      admissible: p.isAdmissible(state.beat, state.pose, state.used, target),
      preferred: p.solve(state.beat, state.pose, state.used).best,
    };
    if (!advice.admissible) no('instruction is not admissible: a permitted outcome cannot be recovered');
    const { preferred } = advice;
    return { ...state, status: 'Pending', pending: [...target], followedPolicy: state.followedPolicy && preferred?.join() === target.join() };
  }
  if (c.action === 'record') {
    if (state.status !== 'Pending' || !state.pending) no('there is no pending instruction');
    const target = state.pending!,
      stall = c.stall!;
    if (stall !== -1 && !movers(state.pose, target).includes(stall)) no('only a moving cube can stall', 400);
    if (stall !== -1 && state.used) no('the single stall allowance is already used');
    const pose = realise(state.pose, target, stall);
    const energy = energyOf(state.pose, target),
      loss = p.loss(state.beat + 1, state.pose, pose);
    return {
      ...state,
      status: 'Live',
      pending: null,
      pose,
      used: state.used || stall >= 0,
      beat: state.beat + 1,
      energy: state.energy + energy,
      loss: state.loss + loss,
      history: [...state.history, { beat: state.beat + 1, target, stall, from: state.pose, pose, energy, loss }],
    };
  }
  if (c.action === 'submit') {
    if (state.status !== 'Live' || state.beat !== H) no('only a completed performance can be submitted');
    return { ...state, status: 'Review' };
  }
  if (state.status !== 'Review') no('only a show in review can be published');
  return { ...state, status: 'Published' };
}

/** Re-check the actual performance from accepted inputs, independent of stored derived values. */
export function auditPerformance(state: ShowState, p: Planner): string | null {
  let pose = p.score.home,
    used = false;
  for (const h of state.history) {
    const to = realise(pose, h.target, h.stall);
    if (targetProblem(p.score, pose, h.target)) return `beat ${h.beat}: illegal target`;
    if (h.stall >= 0 && used) return `beat ${h.beat}: second stall`;
    const v = p.violation(h.beat, pose, to);
    if (v) return `beat ${h.beat}: ${v}`;
    used = used || h.stall >= 0;
    pose = to;
  }
  return state.history.length === p.H ? null : 'performance is incomplete';
}
export const policyKey = (s: ShowState) => keyOf(s.beat, s.pose, s.used);
export const canonical = (c: Command) =>
  JSON.stringify({ key: c.key, version: c.version, action: c.action, score: c.score ?? null, target: c.target ?? null, stall: c.stall ?? null });
