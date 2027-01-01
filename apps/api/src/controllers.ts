import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  PipeTransform,
  Post,
  Query,
  Req,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { readFileSync } from 'node:fs';
import { DataSource } from 'typeorm';
import { Auth, Public, Roles } from './auth';
import { AcceptDto, AnalysisDto, CheckDto, CommandDto, LoginDto, NodeDto, PredictDto, ScoreDto, ScoreRefDto } from './dto';
import { Metrics, Plans, Scores, Shows, picture } from './services';
import { INSTANCE, RELEASE } from './config';
import { PAYLOAD } from './show.logic';
import { predict, lossOf } from '../../../packages/engine/model';
import { compareTargets } from '../../../packages/engine/core';

class NamePipe implements PipeTransform {
  transform(v: string) {
    if (!/^[a-z0-9_-]{1,40}$/.test(v)) throw new BadRequestException('names use a-z, 0-9, _ and -, up to 40 characters');
    return v;
  }
}

@Controller()
export class ApiController {
  constructor(
    @Inject(Auth) private auth: Auth,
    @Inject(Scores) private scores: Scores,
    @Inject(Shows) private shows: Shows,
    @Inject(Plans) private plans: Plans,
    @Inject(Metrics) private metrics: Metrics,
    @InjectDataSource() private db: DataSource,
  ) {}

  @Public() @Post('login') @HttpCode(200) login(@Body() b: LoginDto) {
    return this.auth.login(b.username, b.password);
  }
  @Post('logout') @HttpCode(204) logout(@Req() r: any) {
    return this.auth.logout(r.user);
  }

  @Public() @Get('health') health() {
    return { status: 'ok', instance: INSTANCE, release: RELEASE };
  }
  @Public() @Get('ready') async ready() {
    try {
      await this.db.query('SELECT 1');
    } catch {
      throw new ServiceUnavailableException('database unavailable');
    }
    return { status: 'ready', instance: INSTANCE, model: this.plans.model.version, release: RELEASE };
  }
  @Public() @Get('metrics') @Header('content-type', 'text/plain; version=0.0.4') prom() {
    return this.metrics.registry.metrics();
  }

  @Get('scores') list() {
    return this.scores.list();
  }
  @Get('scores/:name') score(@Param('name', NamePipe) n: string) {
    return this.scores.get(n);
  }
  @Roles('director') @Post('scores') create(@Body() b: ScoreDto, @Req() r: any) {
    return this.scores.create(b.name, b.score, r.user.sub);
  }

  @Get('shows') showList() {
    return this.shows.list();
  }
  @Get('shows/:name') async show(@Param('name', NamePipe) n: string, @Query('version') v: string | undefined, @Res({ passthrough: true }) res: any) {
    if (v !== undefined && !/^\d{1,6}$/.test(v)) throw new BadRequestException('version must be a non-negative integer');
    const out = await this.shows.view(n, v === undefined ? undefined : Number(v));
    res.setHeader('x-cache', out.cache);
    return out.body;
  }
  @Get('shows/:name/events') events(@Param('name', NamePipe) n: string) {
    return this.shows.journal(n);
  }
  @Post('shows/:name/events') @HttpCode(200) command(@Param('name', NamePipe) n: string, @Body() b: CommandDto, @Req() r: any) {
    for (const f of ['score', 'target', 'stall'] as const) {
      const wanted = PAYLOAD[b.action].includes(f);
      if (wanted !== (b[f] !== undefined && b[f] !== null))
        throw new BadRequestException(wanted ? `${b.action} requires ${f}` : `${f} does not belong to ${b.action}`);
    }
    return this.shows.command(n, { ...b }, r.user.sub, r.user.role, r.requestId);
  }

  @Post('analysis') @HttpCode(200) async analysis(@Body() b: AnalysisDto) {
    if (!b.score === !b.draft) throw new BadRequestException('send exactly one of score or draft');
    const s = b.draft ? this.scores.parse(b.draft) : (await this.scores.get(b.score!)).body;
    return this.plans.runWorker('analysis', s);
  }
  @Post('plan') @HttpCode(200) async plan(@Body() b: ScoreRefDto) {
    const { row, certificate, stats, planner, distance, uninterruptedFeasible } = await this.scores.planner(b.score);
    const c = certificate;
    return {
      score: b.score,
      scoreHash: row.hash,
      model: planner.model.version,
      feasible: c.kind === 'success',
      stats,
      ...(c.kind === 'success'
        ? { guaranteed: c.guaranteed, worstPath: c.worstPath, uninterrupted: c.uninterrupted, comparison: compare(c, distance.trace) }
        : { opening: c.opening ?? null, losingStates: Object.keys(c.nodes).length, uninterruptedFeasible }),
    };
  }
  @Get('certificates/:name') async certificate(@Param('name', NamePipe) n: string) {
    return (await this.scores.planner(n)).certificate;
  }

  @Post('policy/node') @HttpCode(200) async node(@Body() b: NodeDto) {
    const { planner, row } = await this.scores.planner(b.score);
    if (b.pose.length !== row.body.home.length || b.beat > planner.H) throw new BadRequestException('state does not fit the score');
    const r = await this.plans.ask<any>('state', row.hash, row.body, planner.model, { beat: b.beat, pose: b.pose, used: b.used });
    return { ...r, target: r.preferred };
  }
  @Post('check') @HttpCode(200) async check(@Body() b: CheckDto) {
    const { planner, row } = await this.scores.planner(b.score);
    if (b.pose.length !== row.body.home.length || b.beat >= planner.H) throw new BadRequestException('state does not fit the score');
    return this.shows.preview(row.hash, row.body, b.beat, b.previous ?? null, b.pose, b.used, b.target, b.stall, planner);
  }

  @Post('edits') @HttpCode(200) async edits(@Body() b: ScoreRefDto) {
    const row = await this.scores.get(b.score);
    return { original: row.body, ...(await this.plans.edits(row.hash, row.body)) };
  }
  @Roles('director') @Post('edits/accept') async accept(@Body() b: AcceptDto, @Req() r: any) {
    return this.scores.accept(b.score, b.name, r.user.sub, b.parentShow);
  }

  @Get('studio/experiment') experiment() {
    const s = { title: 'studio', home: [0, 2, 16], blocked: [], haze: [0, 0, 0, 0], seal: [0, 1, 2], cues: [] };
    const full = [3, 2, 16];
    return { seal: s.seal, opening: picture(s, 0, null, s.home), full: picture(s, 1, s.home, full), stalled: picture(s, 1, s.home, s.home) };
  }
  @Get('model') model() {
    return {
      active: this.plans.model.version,
      report: JSON.parse(readFileSync('ml/report.json', 'utf8')),
      recorded: JSON.parse(readFileSync('ml/recorded-inputs.json', 'utf8')),
    };
  }
  @Post('model/predict') @HttpCode(200) predictOne(@Body() b: PredictDto) {
    const p = predict(this.plans.model, b);
    return { model: this.plans.model.version, probability: p, loss: lossOf(p) };
  }

  @Get('shows/:name/report') @Header('content-type', 'text/html') async report(@Param('name', NamePipe) n: string) {
    const { body } = await this.shows.view(n);
    if (!body.score) throw new NotFoundException('show has not been opened');
    const journal = await this.shows.journal(n);
    const { certificate, row, distance } = await this.scores.planner(body.state.score, body.state.modelVersion);
    const esc = (x: unknown) => String(x).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    const table = (head: string[], rows: unknown[][]) =>
      `<table><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`;
    const s = body.state;
    return `<!doctype html><meta charset="utf-8"><title>Critic report ${esc(n)}</title><style>body{font:13px sans-serif;margin:2em}td,th{border:1px solid #999;padding:3px 8px}table{border-collapse:collapse}pre{white-space:pre-wrap}</style>
<h1>Critic's report: ${esc(n)}</h1><p>Status <b>${esc(s.status)}</b>, version ${body.version}, release ${esc(RELEASE)}.</p>
<p>Score ${esc(s.score)} (sha256 ${row.hash})<br>Model ${esc(s.modelVersion)}<br>Total (energy, loss): (${s.energy}, ${s.loss}); guaranteed at opening: (${certificate.guaranteed})<br>Followed preferred policy: <b>${s.followedPolicy ? 'yes' : 'no, valid alternative'}</b></p>
<h2>Opening score</h2><pre>${esc(JSON.stringify(row.body))}</pre>
<h2>Realised beats</h2>${table(
      ['beat', 'target', 'stall', 'realised', 'energy', 'loss'],
      s.history.map((h: any) => [h.beat, h.target, h.stall < 0 ? 'full' : 'ABCD'[h.stall], h.pose, h.energy, h.loss]),
    )}
<h2>Policy comparison</h2><pre>${esc(JSON.stringify(compare(certificate, distance.trace)))}</pre>
<h2>Journal</h2>${table(
      ['v', 'actor', 'action', 'key', 'time', 'request'],
      journal.map((j) => [j.version, j.actor, j.action, j.commandKey, j.createdAt.toISOString(), j.requestId]),
    )}
<h2>Evidence supporting publication</h2><p>${s.status === 'Published' ? 'Publication was accepted only after the performance audit, independent certificate verification and journal replay all passed.' : 'Not yet published.'}</p>`;
  }
}

/** Earliest beat at which the distance director's fixed targets differ from the preferred policy (no stall). */
function compare(certificate: any, fixed: { t: number; target: number[]; violations: string[] }[]) {
  const ours = certificate.uninterrupted.path as { t: number; target: number[] }[];
  const first = ours.find((o, i) => fixed[i] && compareTargets(o.target, fixed[i].target) !== 0);
  return {
    firstDifferenceBeat: first?.t ?? null,
    fixedViolations: fixed.flatMap((f) => f.violations),
    fixed: fixed.map((f) => f.target),
    policy: ours.map((o) => o.target),
  };
}
