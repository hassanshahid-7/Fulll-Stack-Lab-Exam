import 'reflect-metadata';
import { Column, CreateDateColumn, DataSource, Entity, MigrationInterface, PrimaryColumn, PrimaryGeneratedColumn, QueryRunner, Unique } from 'typeorm';
import { env } from './config';

@Entity('scores')
export class ScoreRow {
  @PrimaryColumn('text') name!: string;
  @Column('text') hash!: string;
  @Column('jsonb') body!: any;
  @Column('text', { nullable: true }) parent!: string | null;
  @Column('text', { name: 'created_by' }) createdBy!: string;
}
@Entity('shows')
export class ShowRow {
  @PrimaryColumn('text') name!: string;
  @Column('int') version!: number;
  @Column('jsonb') state!: any;
  @Column('text', { nullable: true }) parent!: string | null;
  /** set for a show created by accepting a concession: the only score it may open */
  @Column('text', { name: 'bound_score', nullable: true }) boundScore!: string | null;
}
@Entity('journal')
@Unique(['showName', 'version'])
@Unique(['showName', 'commandKey'])
export class JournalRow {
  @PrimaryGeneratedColumn() id!: number;
  @Column('text', { name: 'show_name' }) showName!: string;
  @Column('int') version!: number;
  @Column('text', { name: 'command_key' }) commandKey!: string;
  @Column('text') actor!: string;
  @Column('text') role!: string;
  @Column('text') action!: string;
  @Column('jsonb') input!: any;
  @Column('text', { name: 'score_hash' }) scoreHash!: string;
  @Column('text', { name: 'model_version' }) modelVersion!: string;
  @Column('jsonb') response!: any;
  @Column('text', { name: 'request_id' }) requestId!: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt!: Date;
}
@Entity('plans')
export class PlanRow {
  @PrimaryColumn('text', { name: 'score_hash' }) scoreHash!: string;
  @PrimaryColumn('text', { name: 'model_version' }) modelVersion!: string;
  @Column('jsonb') certificate!: any;
  @Column('jsonb') stats!: any;
}
@Entity('revoked_tokens')
export class RevokedRow {
  @PrimaryColumn('text') jti!: string;
  @Column('timestamptz', { name: 'expires_at' }) expiresAt!: Date;
}

export class Initial1700000000000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(
      `CREATE TABLE scores(name text PRIMARY KEY, hash text NOT NULL, body jsonb NOT NULL, parent text REFERENCES scores(name), created_by text NOT NULL)`,
    );
    await q.query(`CREATE TABLE shows(name text PRIMARY KEY, version int NOT NULL CHECK (version >= 0), state jsonb NOT NULL, parent text)`);
    await q.query(`CREATE TABLE journal(id serial PRIMARY KEY, show_name text NOT NULL REFERENCES shows(name), version int NOT NULL CHECK (version >= 1),
      command_key text NOT NULL, actor text NOT NULL, role text NOT NULL, action text NOT NULL, input jsonb NOT NULL, score_hash text NOT NULL,
      model_version text NOT NULL, response jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(show_name, version), UNIQUE(show_name, command_key))`);
    await q.query(
      `CREATE TABLE plans(score_hash text, model_version text, certificate jsonb NOT NULL, stats jsonb NOT NULL, PRIMARY KEY(score_hash, model_version))`,
    );
    await q.query(`CREATE TABLE revoked_tokens(jti text PRIMARY KEY, expires_at timestamptz NOT NULL)`);
    await q.query(`CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '% rows are immutable', TG_TABLE_NAME; END $$`);
    await q.query(`CREATE TRIGGER journal_immutable BEFORE UPDATE OR DELETE ON journal FOR EACH ROW EXECUTE FUNCTION forbid_change()`);
    await q.query(`CREATE TRIGGER scores_immutable BEFORE UPDATE OR DELETE ON scores FOR EACH ROW EXECUTE FUNCTION forbid_change()`);
  }
  async down(q: QueryRunner) {
    await q.query('DROP TABLE revoked_tokens, plans, journal, shows, scores; DROP FUNCTION forbid_change');
  }
}
/** Upgrade over existing data: request correlation and a time index for journal lookups. */
export class RequestId1700000100000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`ALTER TABLE journal ADD COLUMN request_id text NOT NULL DEFAULT 'pre-upgrade'`);
    await q.query(`CREATE INDEX journal_show_time ON journal(show_name, created_at DESC)`);
  }
  async down(q: QueryRunner) {
    await q.query(`DROP INDEX journal_show_time; ALTER TABLE journal DROP COLUMN request_id`);
  }
}

export class BoundScore1700000200000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`ALTER TABLE shows ADD COLUMN bound_score text REFERENCES scores(name)`);
  }
  async down(q: QueryRunner) {
    await q.query(`ALTER TABLE shows DROP COLUMN bound_score`);
  }
}

export const dbOptions = () => ({
  type: 'postgres' as const,
  url: env('DATABASE_URL'),
  entities: [ScoreRow, ShowRow, JournalRow, PlanRow, RevokedRow],
  migrations: [Initial1700000000000, RequestId1700000100000, BoundScore1700000200000],
  synchronize: false,
  extra: { max: 15, connectionTimeoutMillis: 3000 },
});
export const dataSource = () => new DataSource(dbOptions());
