import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import initSqlJs from 'sql.js';
import type { Database, SqlValue } from 'sql.js';
import { PluginError, type ToolError } from './errors.js';

export type RunStatus = 'running' | 'passed' | 'failed' | 'cancelled' | 'interrupted';
export type StepStatus = 'passed' | 'failed' | 'skipped';

export interface RunRecord {
  id: string;
  caseId: string;
  caseName: string;
  casePath?: string;
  serial?: string;
  status: RunStatus;
  startedAt: string;
  endedAt?: string;
  totalSteps: number;
  executedSteps: number;
  passedSteps: number;
  failedSteps: number;
  error?: ToolError;
  metadata?: Record<string, unknown>;
}

export interface EvidenceRecord {
  id: number;
  runId: string;
  stepIndex: number | null;
  kind: string;
  path: string;
  createdAt: string;
  metadata?: Record<string, unknown>;
}

export interface EvidenceInput {
  kind: string;
  path: string;
  metadata?: Record<string, unknown>;
}

export interface StepResultRecord {
  id: number;
  runId: string;
  stepIndex: number;
  action: string;
  description?: string;
  status: StepStatus;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  message?: string;
  details?: Record<string, unknown>;
  evidence: EvidenceInput[];
}

export interface RunDetails extends RunRecord {
  steps: StepResultRecord[];
  evidence: EvidenceRecord[];
}

export interface CreateRunInput {
  caseId: string;
  caseName: string;
  casePath?: string;
  serial?: string;
  totalSteps: number;
  metadata?: Record<string, unknown>;
}

export interface StepResultInput {
  runId: string;
  stepIndex: number;
  action: string;
  description?: string;
  status: StepStatus;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  message?: string;
  details?: Record<string, unknown>;
  evidence?: EvidenceInput[];
}

export interface FinishRunInput {
  runId: string;
  status: Exclude<RunStatus, 'running'>;
  endedAt: string;
  error?: ToolError;
}

type Row = Record<string, SqlValue>;

function parseJsonValue<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string' || value.length === 0) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function requiredString(value: unknown): string {
  return typeof value === 'string' ? value : String(value ?? '');
}

function requiredNumber(value: unknown): number {
  return typeof value === 'number' ? value : Number(value ?? 0);
}

function rowToRun(row: Row): RunRecord {
  const error = parseJsonValue<ToolError | undefined>(row.error_json, undefined);
  const metadata = parseJsonValue<Record<string, unknown> | undefined>(row.metadata_json, undefined);
  return {
    id: requiredString(row.id),
    caseId: requiredString(row.case_id),
    caseName: requiredString(row.case_name),
    ...(optionalString(row.case_path) ? { casePath: optionalString(row.case_path) } : {}),
    ...(optionalString(row.serial) ? { serial: optionalString(row.serial) } : {}),
    status: requiredString(row.status) as RunStatus,
    startedAt: requiredString(row.started_at),
    ...(optionalString(row.ended_at) ? { endedAt: optionalString(row.ended_at) } : {}),
    totalSteps: requiredNumber(row.total_steps),
    executedSteps: requiredNumber(row.executed_steps),
    passedSteps: requiredNumber(row.passed_steps),
    failedSteps: requiredNumber(row.failed_steps),
    ...(error ? { error } : {}),
    ...(metadata ? { metadata } : {}),
  };
}

function rowToStep(row: Row, evidenceRows: EvidenceRecord[]): StepResultRecord {
  const allEvidence = parseJsonValue<EvidenceInput[]>(row.evidence_json, []);
  const evidence = allEvidence.length > 0
    ? allEvidence
    : evidenceRows
        .filter((entry) => entry.stepIndex === requiredNumber(row.step_index))
        .map((entry) => ({ kind: entry.kind, path: entry.path, ...(entry.metadata ? { metadata: entry.metadata } : {}) }));

  const details = parseJsonValue<Record<string, unknown> | undefined>(row.details_json, undefined);

  return {
    id: requiredNumber(row.id),
    runId: requiredString(row.run_id),
    stepIndex: requiredNumber(row.step_index),
    action: requiredString(row.action),
    ...(optionalString(row.description) ? { description: optionalString(row.description) } : {}),
    status: requiredString(row.status) as StepStatus,
    startedAt: requiredString(row.started_at),
    endedAt: requiredString(row.ended_at),
    durationMs: requiredNumber(row.duration_ms),
    ...(optionalString(row.message) ? { message: optionalString(row.message) } : {}),
    ...(details ? { details } : {}),
    evidence,
  };
}

function rowToEvidence(row: Row): EvidenceRecord {
  const metadata = parseJsonValue<Record<string, unknown> | undefined>(row.metadata_json, undefined);
  const stepIndexValue = row.step_index;
  return {
    id: requiredNumber(row.id),
    runId: requiredString(row.run_id),
    stepIndex: stepIndexValue === null || stepIndexValue === undefined ? null : requiredNumber(stepIndexValue),
    kind: requiredString(row.kind),
    path: requiredString(row.path),
    createdAt: requiredString(row.created_at),
    ...(metadata ? { metadata } : {}),
  };
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL,
  case_name TEXT NOT NULL,
  case_path TEXT,
  serial TEXT,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  total_steps INTEGER NOT NULL,
  executed_steps INTEGER NOT NULL DEFAULT 0,
  passed_steps INTEGER NOT NULL DEFAULT 0,
  failed_steps INTEGER NOT NULL DEFAULT 0,
  error_json TEXT,
  metadata_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_runs_started_at ON runs(started_at DESC);

CREATE TABLE IF NOT EXISTS step_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  step_index INTEGER NOT NULL,
  action TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  message TEXT,
  details_json TEXT,
  evidence_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_step_results_run ON step_results(run_id, step_index);

CREATE TABLE IF NOT EXISTS evidence (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  step_index INTEGER,
  kind TEXT NOT NULL,
  path TEXT NOT NULL,
  created_at TEXT NOT NULL,
  metadata_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_evidence_run ON evidence(run_id);
`;

export class RunStore {
  private persistChain: Promise<void> = Promise.resolve();

  private constructor(
    private readonly dbPath: string,
    private readonly db: Database,
  ) {}

  static async open(dbPath: string): Promise<RunStore> {
    let SQL: Awaited<ReturnType<typeof initSqlJs>>;
    let wasmPath: string;
    try {
      const { createRequire } = await import('node:module');
      const require = createRequire(import.meta.url);
      wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm');
      SQL = await initSqlJs({ locateFile: () => wasmPath });
    } catch (error) {
      throw new PluginError('RUN_STORE_INIT_FAILED', 'Could not load the sql.js WebAssembly runtime.', (error as Error).message);
    }

    let existing: Buffer | null = null;
    try {
      existing = await readFile(dbPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw new PluginError('RUN_STORE_READ_FAILED', `Failed to read run store: ${dbPath}`, (error as Error).message);
      }
    }

    const db = existing ? new SQL.Database(existing) : new SQL.Database();
    const store = new RunStore(dbPath, db);
    store.migrate();
    store.markInterruptedRuns();
    await store.persist();
    return store;
  }

  private migrate(): void {
    this.db.run(SCHEMA_SQL);
  }

  private queryAll<T>(sql: string, params: SqlValue[] = []): T[] {
    const statement = this.db.prepare(sql);
    try {
      if (params.length > 0) statement.bind(params);
      const rows: T[] = [];
      while (statement.step()) rows.push(statement.getAsObject() as T);
      return rows;
    } finally {
      statement.free();
    }
  }

  private queryOne<T>(sql: string, params: SqlValue[] = []): T | null {
    return this.queryAll<T>(sql, params)[0] ?? null;
  }

  private run(sql: string, params: SqlValue[] = []): void {
    this.db.run(sql, params);
  }

  private persist(): Promise<void> {
    const job = this.persistChain.catch(() => undefined).then(async () => {
      await mkdir(dirname(this.dbPath), { recursive: true });
      await writeFile(this.dbPath, Buffer.from(this.db.export()));
    });
    this.persistChain = job;
    return job;
  }

  private markInterruptedRuns(): void {
    const now = new Date().toISOString();
    const error: ToolError = {
      code: 'RUN_INTERRUPTED',
      message: 'The plugin restarted while this run was active.',
    };
    this.run(
      `UPDATE runs
       SET status = 'interrupted', ended_at = ?, error_json = ?
       WHERE status = 'running'`,
      [now, JSON.stringify(error)],
    );
  }

  async createRun(input: CreateRunInput): Promise<RunRecord> {
    const id = `run-${Date.now()}-${randomUUID().slice(0, 8)}`;
    const startedAt = new Date().toISOString();
    this.run(
      `INSERT INTO runs
       (id, case_id, case_name, case_path, serial, status, started_at, total_steps, metadata_json)
       VALUES (?, ?, ?, ?, ?, 'running', ?, ?, ?)`,
      [
        id,
        input.caseId,
        input.caseName,
        input.casePath ?? null,
        input.serial ?? null,
        startedAt,
        input.totalSteps,
        input.metadata ? JSON.stringify(input.metadata) : null,
      ],
    );
    await this.persist();
    return {
      id,
      caseId: input.caseId,
      caseName: input.caseName,
      ...(input.casePath ? { casePath: input.casePath } : {}),
      ...(input.serial ? { serial: input.serial } : {}),
      status: 'running',
      startedAt,
      totalSteps: input.totalSteps,
      executedSteps: 0,
      passedSteps: 0,
      failedSteps: 0,
      ...(input.metadata ? { metadata: input.metadata } : {}),
    };
  }

  async addStepResult(input: StepResultInput): Promise<StepResultRecord> {
    const evidence = input.evidence ?? [];
    this.run(
      `INSERT INTO step_results
       (run_id, step_index, action, description, status, started_at, ended_at, duration_ms, message, details_json, evidence_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.runId,
        input.stepIndex,
        input.action,
        input.description ?? null,
        input.status,
        input.startedAt,
        input.endedAt,
        input.durationMs,
        input.message ?? null,
        input.details ? JSON.stringify(input.details) : null,
        evidence.length > 0 ? JSON.stringify(evidence) : null,
      ],
    );

    for (const entry of evidence) {
      this.run(
        `INSERT INTO evidence (run_id, step_index, kind, path, created_at, metadata_json)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          input.runId,
          input.stepIndex,
          entry.kind,
          entry.path,
          input.endedAt,
          entry.metadata ? JSON.stringify(entry.metadata) : null,
        ],
      );
    }

    this.run(
      `UPDATE runs
       SET executed_steps = executed_steps + 1,
           passed_steps = passed_steps + ?,
           failed_steps = failed_steps + ?
       WHERE id = ?`,
      [input.status === 'passed' ? 1 : 0, input.status === 'failed' ? 1 : 0, input.runId],
    );

    await this.persist();
    const row = this.queryOne<Row>(
      'SELECT * FROM step_results WHERE run_id = ? AND step_index = ? ORDER BY id DESC LIMIT 1',
      [input.runId, input.stepIndex],
    );
    const evidenceRows = this.queryAll<Row>('SELECT * FROM evidence WHERE run_id = ? ORDER BY id ASC', [input.runId]).map(rowToEvidence);
    return row ? rowToStep(row, evidenceRows) : {
      id: 0,
      runId: input.runId,
      stepIndex: input.stepIndex,
      action: input.action,
      status: input.status,
      startedAt: input.startedAt,
      endedAt: input.endedAt,
      durationMs: input.durationMs,
      evidence,
    };
  }

  async addEvidence(
    runId: string,
    stepIndex: number | null,
    kind: string,
    path: string,
    metadata?: Record<string, unknown>,
  ): Promise<EvidenceRecord> {
    const createdAt = new Date().toISOString();
    this.run(
      `INSERT INTO evidence (run_id, step_index, kind, path, created_at, metadata_json)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [runId, stepIndex, kind, path, createdAt, metadata ? JSON.stringify(metadata) : null],
    );
    await this.persist();
    const row = this.queryOne<Row>('SELECT * FROM evidence ORDER BY id DESC LIMIT 1');
    if (!row) throw new PluginError('RUN_STORE_WRITE_FAILED', 'Evidence record was not persisted.');
    return rowToEvidence(row);
  }

  async finishRun(input: FinishRunInput): Promise<void> {
    this.run(
      `UPDATE runs
       SET status = ?, ended_at = ?, error_json = ?
       WHERE id = ?`,
      [input.status, input.endedAt, input.error ? JSON.stringify(input.error) : null, input.runId],
    );
    await this.persist();
  }

  async getRun(runId: string): Promise<RunDetails | null> {
    const row = this.queryOne<Row>('SELECT * FROM runs WHERE id = ?', [runId]);
    if (!row) return null;
    const evidence = this.queryAll<Row>('SELECT * FROM evidence WHERE run_id = ? ORDER BY id ASC', [runId]).map(rowToEvidence);
    const steps = this.queryAll<Row>(
      'SELECT * FROM step_results WHERE run_id = ? ORDER BY step_index ASC, id ASC',
      [runId],
    ).map((stepRow) => rowToStep(stepRow, evidence));
    return { ...rowToRun(row), steps, evidence };
  }

  async listRuns(limit = 20): Promise<RunRecord[]> {
    const safeLimit = Math.max(1, Math.min(100, Math.trunc(limit)));
    const rows = this.queryAll<Row>('SELECT * FROM runs ORDER BY started_at DESC LIMIT ?', [safeLimit]);
    return rows.map(rowToRun);
  }
}

export function isRunStatus(value: string): value is RunStatus {
  return ['running', 'passed', 'failed', 'cancelled', 'interrupted'].includes(value);
}
