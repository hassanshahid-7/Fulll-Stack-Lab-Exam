import {
  Inject,
  Injectable,
  NotFoundException,
  ConflictException,
  ForbiddenException,
  BadRequestException,
  ServiceUnavailableException,
  HttpException,
  OnModuleDestroy,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import Redis from 'ioredis';
import { Counter, Registry, Histogram, collectDefaultMetrics } from 'prom-client';
import {
  Pose,
  Score,
  parseScore,
  ScoreError,
  LABELS,
  SCREENS,
  project,
  visibleWall,
  wallMark,
  wallSet,
  cueAt,
  east,
  west,
  roof,
  breach,
  targetProblem,
  realise,
  movers,
} from '../../../packages/engine/core';
import { Model } from '../../../packages/engine/model';
import { Planner, Solved } from '../../../packages/engine/planner';
import { JournalRow, PlanRow, ScoreRow, ShowRow } from './db';
import { Command, Role, ROLE_FOR, Refused, ShowState, apply, canonical, dark } from './show.logic';

@Injectable()
export class Metrics {
  registry = new Registry();
  requests = new Counter({ name: 'http_requests_total', help: 'requests', labelNames: ['method', 'route', 'status'], registers: [this.registry] });
  latency = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'latency',
    labelNames: ['route'],
    buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [this.registry],
  });
  cache = new Counter({ name: 'cache_requests_total', help: 'cache activity', labelNames: ['result'], registers: [this.registry] });
  decisions = new Counter({ name: 'accepted_decisions_total', help: 'accepted performance decisions', labelNames: ['action'], registers: [this.registry] });
  constructor() {
    collectDefaultMetrics({ register: this.registry });
  }
}

@Injectable()
export class Cache implements OnModuleDestroy {
  private redis = process.env.REDIS_URL ? new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1, commandTimeout: 250, enableOfflineQueue: false }) : null;
  constructor() {
    this.redis?.on('error', () => undefined);
  }
  async get(key: string): Promise<{ state: 'HIT' | 'MISS' | 'BYPASS'; value?: any }> {
    if (!this.redis) return { state: 'BYPASS' };
    try {
      const v = await this.redis.get(key);
      return v ? { state: 'HIT', value: JSON.parse(v) } : { state: 'MISS' };
    } catch {
      return { state: 'BYPASS' };
    }
  }
  async set(key: string, value: unknown) {
    try {
      await this.redis?.set(key, JSON.stringify(value), 'EX', 300);
    } catch {
      /* optional cache */
    }
  }
  onModuleDestroy() {
    this.redis?.disconnect();
  }
}

type Loaded = { planner: Planner; certificate: any; stats: any; distance: any; uninterruptedFeasible: boolean };
/** Every model file stays loadable, so a show is always read with the model it was opened under. */
export function loadModels(): { active: Model; all: Map<string, Model> } {
  const read = (p: string): Model => JSON.parse(readFileSync(p, 'utf8'));
  const active = read(process.env.MODEL_PATH ?? 'ml/model.json');
  const all = new Map<string, Model>();
  for (const f of readdirSync('ml').filter((n) => /model.*\.json$/.test(n))) {
    const m = read(join('ml', f));
    all.set(m.version, m);
  }
  return { active, all: all.set(active.version, active) };
}

@Injectable()
export class Plans implements OnModuleDestroy {
  private models = loadModels();
  readonly model = this.models.active;
  private loaded = new Map<string, Promise<Loaded>>();
  private verdicts = new Map<string, Promise<{ ok: boolean; rejected?: string }>>();
  private editResults = new Map<string, Promise<any>>();
  private desk: Worker | null = null;
  private waiting = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private nextId = 0;
  constructor(@InjectDataSource() private db: DataSource) {}

  modelFor(version?: string | null): Model {
    const m = version ? this.models.all.get(version) : this.model;
    if (!m) throw new ConflictException(`model ${version} used by this show is not installed`);
    return m;
  }
  runWorker<T>(kind: 'plan' | 'edits' | 'verify' | 'analysis', score: Score, certificate?: unknown, model = this.model): Promise<T> {
    return new Promise((resolve, reject) => {
      const w = new Worker(join(__dirname, 'planner.worker.js'), { workerData: { kind, score, model, certificate } });
      w.once('message', (m) => (m.error ? reject(new ServiceUnavailableException(m.error)) : resolve(m.result)));
      w.once('error', reject);
    });
  }
  /** Ask the long-lived desk worker about one state, so the request thread never searches. */
  ask<T>(kind: 'state' | 'queue' | 'audit', hash: string, score: Score, model: Model, q: object): Promise<T> {
    if (!this.desk) {
      const w = (this.desk = new Worker(join(__dirname, 'planner.worker.js')));
      const fail = (e: Error) => {
        if (this.desk === w) this.desk = null;
        for (const x of this.waiting.values()) x.reject(e);
        this.waiting.clear();
      };
      w.on('message', (m) => {
        const x = this.waiting.get(m.id);
        this.waiting.delete(m.id);
        if (m.error) x?.reject(new ServiceUnavailableException(m.error));
        else x?.resolve(m.result);
      });
      w.on('error', fail);
    }
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.waiting.set(id, { resolve, reject });
      this.desk!.postMessage({ id, kind, hash, score, model, ...q });
    });
  }
  private cached<T>(map: Map<string, Promise<T>>, key: string, make: () => Promise<T>) {
    let v = map.get(key);
    if (!v) {
      v = make();
      v.catch(() => map.delete(key));
      map.set(key, v);
    }
    return v;
  }
  verified(hash: string, score: Score, certificate: unknown, model: Model) {
    return this.cached(this.verdicts, `${hash}:${model.version}`, () =>
      this.runWorker<{ ok: boolean; rejected?: string }>('verify', score, certificate, model),
    );
  }
  edits(hash: string, score: Score) {
    return this.cached(this.editResults, hash, () => this.runWorker<any>('edits', score));
  }
  ensure(hash: string, score: Score, model = this.model): Promise<Loaded> {
    return this.cached(this.loaded, `${hash}:${model.version}`, async () => {
      const r = await this.runWorker<any>('plan', score, undefined, model);
      await this.db
        .getRepository(PlanRow)
        .createQueryBuilder()
        .insert()
        .values({ scoreHash: hash, modelVersion: model.version, certificate: r.certificate, stats: r.stats })
        .orIgnore()
        .execute();
      return { planner: new Planner(score, model, r.memo as Map<string, Solved>), ...r };
    });
  }
  async onModuleDestroy() {
    await this.desk?.terminate();
  }
}

export const hashOf = (s: Score) => createHash('sha256').update(JSON.stringify(s)).digest('hex');

@Injectable()
export class Scores {
  constructor(
    @InjectDataSource() private db: DataSource,
    @Inject(Plans) private plans: Plans,
  ) {}
  parse(raw: unknown): Score {
    try {
      return parseScore(raw);
    } catch (e) {
      if (e instanceof ScoreError) throw new BadRequestException(e.problems);
      throw e;
    }
  }
  list() {
    return this.db.getRepository(ScoreRow).find({ order: { name: 'ASC' } });
  }
  async get(name: string) {
    const row = await this.db.getRepository(ScoreRow).findOneBy({ name });
    if (!row) throw new NotFoundException(`unknown score ${name}`);
    return { ...row, body: row.body as Score };
  }
  async create(name: string, raw: unknown, actor: string, parent: string | null = null) {
    const body = this.parse(raw);
    const res = await this.db
      .getRepository(ScoreRow)
      .createQueryBuilder()
      .insert()
      .values({ name, hash: hashOf(body), body: body as any, parent, createdBy: actor })
      .orIgnore()
      .returning('name')
      .execute();
    if (!res.raw.length) throw new ConflictException(`score ${name} already exists; scores are immutable`);
    return { name, hash: hashOf(body), parent };
  }
  async planner(name: string, modelVersion?: string | null) {
    const row = await this.get(name);
    return { row, ...(await this.plans.ensure(row.hash, row.body, this.plans.modelFor(modelVersion))) };
  }
  /** A revision and its show are created together or not at all. */
  async accept(source: string, name: string, actor: string, parentShow?: string) {
    const row = await this.get(source);
    const p = await this.plans.edits(row.hash, row.body);
    if (!p.possible || !p.size) throw new BadRequestException('there is no concession to accept');
    const body = this.parse(p.revised);
    return this.db.transaction(async (m) => {
      await m.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [name]);
      if ((await m.existsBy(ScoreRow, { name })) || (await m.existsBy(ShowRow, { name })))
        throw new ConflictException(`${name} already exists; choose another name`);
      if (parentShow && !(await m.existsBy(ShowRow, { name: parentShow }))) throw new BadRequestException(`unknown parent show ${parentShow}`);
      await m.insert(ScoreRow, { name, hash: hashOf(body), body: body as any, parent: source, createdBy: actor });
      await m.insert(ShowRow, { name, version: 0, state: dark() as any, parent: parentShow ?? source, boundScore: name });
      return { name, hash: hashOf(body), parent: source, parentShow: parentShow ?? null, edits: p.edits };
    });
  }
}

const marks = (pose: Pose) => pose.map((c, i) => ({ cube: LABELS[i], cell: c, east: east(c), west: west(c), roof: roof(c), wall: wallMark(c) }));
export function picture(score: Score, beat: number, prev: Pose | null, pose: Pose) {
  const cur = wallSet(pose),
    old = prev ? wallSet(prev) : [],
    cue = cueAt(score, beat),
    got = project(pose);
  return {
    pose,
    cubes: marks(pose),
    previousCubes: prev ? marks(prev) : [],
    screens: got,
    wall: {
      visible: visibleWall(prev, pose),
      fresh: cur.filter((m) => !old.includes(m)),
      persisting: old.filter((m) => !cur.includes(m)),
      both: cur.filter((m) => old.includes(m)),
      breach: breach(score.seal, visibleWall(prev, pose)),
    },
    cue: cue
      ? cue.masks.map((want, i) => ({
          screen: SCREENS[i],
          want,
          missing: want.filter((p) => !got[i].includes(p)),
          extra: got[i].filter((p) => !want.includes(p)),
        }))
      : null,
  };
}

@Injectable()
export class Shows {
  constructor(
    @InjectDataSource() private db: DataSource,
    @Inject(Plans) private plans: Plans,
    @Inject(Scores) private scores: Scores,
    @Inject(Cache) private cache: Cache,
    @Inject(Metrics) private metrics: Metrics,
  ) {}

  async command(name: string, c: Command, actor: string, role: Role, requestId: string): Promise<any> {
    if (ROLE_FOR[c.action] !== role) throw new ForbiddenException(`${c.action} requires the ${ROLE_FOR[c.action]} desk`);
    // Planning is slow, so it happens before any lock is taken.
    const pre = await this.db.getRepository(ShowRow).findOneBy({ name });
    const scoreName = c.action === 'open' ? c.score! : pre?.state.score;
    const loaded = scoreName ? await this.scores.planner(scoreName, c.action === 'open' ? null : pre?.state.modelVersion) : null;
    const current = pre && pre.version === c.version ? (pre.state as ShowState) : null;
    let advice: { admissible: boolean; preferred: Pose | null } | undefined;
    if (c.action === 'queue' && loaded && current?.status === 'Live' && current.beat < loaded.planner.H && c.target!.length === current.pose.length)
      advice = await this.plans.ask('queue', loaded.row.hash, loaded.row.body, loaded.planner.model, {
        beat: current.beat,
        pose: current.pose,
        used: current.used,
        target: c.target,
      });
    if (c.action === 'publish' && loaded) {
      const verdict = await this.plans.verified(loaded.row.hash, loaded.row.body, loaded.certificate, loaded.planner.model);
      if (!verdict.ok) throw new ConflictException(`certificate rejected: ${verdict.rejected}`);
      // Journal rows up to c.version can never change, so the audit may run before the lock is taken.
      if (current?.status === 'Review') await this.audit(name, current, loaded);
    }
    const run = this.db.createQueryRunner();
    await run.connect();
    await run.startTransaction('READ COMMITTED');
    try {
      const m = run.manager;
      // Lock order: (1) advisory lock on the show name, which exists even before the row; (2) the show row.
      await m.query(`SET LOCAL lock_timeout = '3s'`);
      await m.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [name]);
      const row = await m.findOne(ShowRow, { where: { name }, lock: { mode: 'pessimistic_write' } });
      const prior = await m.findOneBy(JournalRow, { showName: name, commandKey: c.key });
      if (prior) {
        if (prior.actor !== actor || canonical(prior.input) !== canonical(c))
          throw new ConflictException('command key was already used for a different command');
        await run.commitTransaction();
        return prior.response;
      }
      const version = row?.version ?? 0;
      if (c.version !== version) throw new ConflictException(`stale version: show is at ${version}`);
      const state: ShowState = row?.state ?? dark();
      if (!loaded || (state.score && state.score !== scoreName)) throw new ConflictException('show has not been opened or changed concurrently');
      if (c.action === 'open' && row?.boundScore && row.boundScore !== c.score)
        throw new ConflictException(`this show performs the revised score ${row.boundScore}`);
      const next = apply(state, c, { scoreName, scoreHash: loaded.row.hash, planner: loaded.planner, advice });
      const response = { show: name, version: version + 1, accepted: c.action, state: next };
      await m.save(ShowRow, { name, version: version + 1, state: next, parent: row?.parent ?? null, boundScore: row?.boundScore ?? null });
      await m.insert(JournalRow, {
        showName: name,
        version: version + 1,
        commandKey: c.key,
        actor,
        role,
        action: c.action,
        input: c as any,
        scoreHash: loaded.row.hash,
        modelVersion: loaded.planner.model.version,
        response: response as any,
        requestId,
      });
      await run.commitTransaction();
      this.metrics.decisions.inc({ action: c.action });
      return response;
    } catch (e: any) {
      await run.rollbackTransaction().catch(() => undefined);
      if (e instanceof Refused) throw new HttpException(e.message, e.status);
      if (e?.driverError?.code === '55P03' || e?.code === '55P03') throw new ConflictException('show is busy; retry the same command key');
      throw e;
    } finally {
      await run.release();
    }
  }

  /** Replays the journal in the worker and compares it with the stored performance. */
  private async audit(name: string, state: ShowState, loaded: { row: ScoreRow; planner: Planner }) {
    const journal = (await this.journal(name)).map((j) => j.input);
    const r = await this.plans.ask<{ problem: string | null; history: ShowState['history'] }>('audit', loaded.row.hash, loaded.row.body, loaded.planner.model, {
      journal,
    });
    if (r.problem) throw new ConflictException(`performance rejected: ${r.problem}`);
    const flat = (h: ShowState['history']) => JSON.stringify(h.map((x) => [x.beat, x.target, x.stall, x.pose, x.energy, x.loss]));
    if (flat(r.history) !== flat(state.history)) throw new ConflictException('journal replay diverges from the stored performance');
  }

  list() {
    return this.db.query(`SELECT name, version, state->>'status' AS status, state->>'score' AS score, parent FROM shows ORDER BY name`);
  }
  journal(name: string) {
    return this.db.getRepository(JournalRow).find({ where: { showName: name }, order: { version: 'ASC' } });
  }

  async view(name: string, requested?: number): Promise<{ body: any; cache: string }> {
    const head = await this.db.query(`SELECT version, parent, bound_score AS "boundScore" FROM shows WHERE name = $1`, [name]);
    const latest: number = head[0]?.version ?? 0;
    const version = requested ?? latest;
    if (version > latest) throw new NotFoundException(`version ${version} does not exist; latest is ${latest}`);
    // Keys include the version, so entries are immutable and never need invalidation.
    const live = { latestVersion: latest, parent: head[0]?.parent ?? null, boundScore: head[0]?.boundScore ?? null };
    const key = `view:${name}:v${version}`;
    const hit = await this.cache.get(key);
    this.metrics.cache.inc({ result: hit.state });
    if (hit.value) return { body: { ...hit.value, ...live }, cache: 'HIT' };
    let state = dark();
    if (version > 0) {
      const j = await this.db.getRepository(JournalRow).findOneByOrFail({ showName: name, version });
      state = j.response.state;
    }
    const body: any = { show: name, version, opened: head.length > 0 && latest > 0, state };
    if (state.score) {
      const { row, planner, stats } = await this.scores.planner(state.score, state.modelVersion);
      const prev = state.history.at(-1)?.from ?? null;
      body.score = row.body;
      body.now = picture(row.body, state.beat, prev, state.pose);
      if (state.beat < planner.H && (state.status === 'Live' || state.status === 'Pending'))
        body.guide = await this.plans.ask('state', row.hash, row.body, planner.model, { beat: state.beat, pose: state.pose, used: state.used });
      body.planning = stats;
      body.stallAllowance = state.used ? 0 : 1;
    }
    await this.cache.set(key, body);
    return { body: { ...body, ...live }, cache: hit.state };
  }

  async preview(hash: string, score: Score, beat: number, prev: Pose | null, pose: Pose, used: boolean, target: Pose, stall: number, planner: Planner) {
    const problem = targetProblem(score, pose, target);
    if (problem) return { legal: false, reason: problem, proposed: target };
    if (stall >= 0 && (used || !movers(pose, target).includes(stall))) return { legal: false, reason: 'that stall outcome is not permitted', proposed: target };
    const to = realise(pose, target, stall);
    const violation = planner.violation(beat + 1, pose, to);
    const { admissible } = await this.plans.ask<{ admissible: boolean }>('queue', hash, score, planner.model, { beat, pose, used, target });
    return {
      legal: true,
      proposed: target,
      realised: to,
      stall,
      moving: movers(pose, target).map((i) => LABELS[i]),
      admissible,
      reason: violation ?? (admissible ? null : 'some permitted outcome cannot reach a successful close'),
      ...picture(score, beat + 1, pose, to),
    };
  }
}
