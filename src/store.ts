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

export type DefectStatus = 'candidate' | 'confirmed' | 'fixed' | 'verified' | 'closed' | 'rejected' | 'duplicate';
export type DefectSeverity = 'P0' | 'P1' | 'P2' | 'P3';

export interface DefectRecord {
  id: string;
  title: string;
  description?: string;
  severity: DefectSeverity;
  status: DefectStatus;
  caseId?: string;
  caseName?: string;
  runId?: string;
  stepIndex?: number;
  serial?: string;
  expected?: string;
  actual?: string;
  steps?: string;
  evidence: string[];
  analysis?: string;
  source?: string;
  fingerprint: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateDefectInput {
  title: string;
  description?: string;
  severity: DefectSeverity;
  status: DefectStatus;
  caseId?: string;
  caseName?: string;
  runId?: string;
  stepIndex?: number;
  serial?: string;
  expected?: string;
  actual?: string;
  steps?: string;
  evidence?: string[];
  analysis?: string;
  source?: string;
  fingerprint: string;
}

export interface DefectFilter {
  status?: DefectStatus;
  severity?: DefectSeverity;
  caseId?: string;
  limit?: number;
}

export interface UpdateDefectInput {
  id: string;
  title?: string;
  description?: string;
  severity?: DefectSeverity;
  status?: DefectStatus;
  expected?: string;
  actual?: string;
  steps?: string;
  evidence?: string[];
  analysis?: string;
}

export interface ProjectTestRun {
  id: number;
  projectName: string;
  projectRoot: string;
  scriptName: string;
  args: string[];
  command: string;
  exitCode: number | null;
  durationMs: number;
  startedAt: string;
  stdoutTail: string;
  stderrTail: string;
  coverageSnapshotId?: number;
}

export interface CreateProjectTestRunInput {
  projectName: string;
  projectRoot: string;
  scriptName: string;
  args: string[];
  command: string;
  exitCode: number | null;
  durationMs: number;
  startedAt: string;
  stdoutTail: string;
  stderrTail: string;
  coverageSnapshotId?: number;
}

export interface ProjectTestRunFilter {
  projectName?: string;
  projectRoot?: string;
  limit?: number;
}

export interface CoverageMetric {
  total: number;
  covered: number;
  pct: number;
}

export interface CoverageFileCoverage {
  file: string;
  lines: CoverageMetric;
  statements: CoverageMetric;
  functions: CoverageMetric;
  branches: CoverageMetric;
}

export interface CoverageSnapshot {
  id: number;
  projectName: string;
  projectRoot: string;
  summaryPath: string;
  capturedAt: string;
  lines: CoverageMetric;
  statements: CoverageMetric;
  functions: CoverageMetric;
  branches: CoverageMetric;
  fileCount: number;
  details: CoverageFileCoverage[];
  rawCoveragePath?: string;
}

export interface CreateCoverageSnapshotInput {
  projectName: string;
  projectRoot: string;
  summaryPath: string;
  capturedAt: string;
  lines: CoverageMetric;
  statements: CoverageMetric;
  functions: CoverageMetric;
  branches: CoverageMetric;
  fileCount: number;
  details?: CoverageFileCoverage[];
  rawCoveragePath?: string;
}

export interface CoverageFilter {
  projectName?: string;
  limit?: number;
}

export interface RequirementRecord {
  id: string;
  title: string;
  description?: string;
  acceptanceCriteria: string[];
  sourcePath?: string;
  priority?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertRequirementInput {
  id: string;
  title: string;
  description?: string;
  acceptanceCriteria?: string[];
  sourcePath?: string;
  priority?: string;
}

export interface PerformanceSample {
  id: number;
  serial: string;
  packageName: string;
  capturedAt: string;
  runId?: string;
  caseId?: string;
  label?: string;
  pssKb?: number;
  rssKb?: number;
  swapPssKb?: number;
  cpuPercent?: number;
  totalFrames?: number;
  jankyFrames?: number;
  jankyPercent?: number;
  frameP50Ms?: number;
  frameP90Ms?: number;
  frameP95Ms?: number;
  frameP99Ms?: number;
  gpuP50Ms?: number;
  gpuP90Ms?: number;
  gpuP95Ms?: number;
  gpuP99Ms?: number;
  metadata?: Record<string, unknown>;
}

export interface CreatePerformanceSampleInput {
  serial: string;
  packageName: string;
  capturedAt: string;
  runId?: string;
  caseId?: string;
  label?: string;
  pssKb?: number;
  rssKb?: number;
  swapPssKb?: number;
  cpuPercent?: number;
  totalFrames?: number;
  jankyFrames?: number;
  jankyPercent?: number;
  frameP50Ms?: number;
  frameP90Ms?: number;
  frameP95Ms?: number;
  frameP99Ms?: number;
  gpuP50Ms?: number;
  gpuP90Ms?: number;
  gpuP95Ms?: number;
  gpuP99Ms?: number;
  metadata?: Record<string, unknown>;
}

export interface PerformanceSampleFilter {
  packageName?: string;
  serial?: string;
  runId?: string;
  caseId?: string;
  limit?: number;
}

export type CountableTable =
  | 'runs'
  | 'defects'
  | 'requirements'
  | 'performance_samples'
  | 'coverage_snapshots'
  | 'project_test_runs';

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

function optionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

function rowToProjectTestRun(row: Row): ProjectTestRun {
  return {
    id: requiredNumber(row.id),
    projectName: requiredString(row.project_name),
    projectRoot: requiredString(row.project_root),
    scriptName: requiredString(row.script_name),
    args: parseJsonValue<string[]>(row.args_json, []),
    command: requiredString(row.command),
    exitCode: typeof row.exit_code === 'number' ? row.exit_code : null,
    durationMs: requiredNumber(row.duration_ms),
    startedAt: requiredString(row.started_at),
    stdoutTail: optionalString(row.stdout_tail) ?? '',
    stderrTail: optionalString(row.stderr_tail) ?? '',
    ...(typeof row.coverage_snapshot_id === 'number' ? { coverageSnapshotId: row.coverage_snapshot_id } : {}),
  };
}

function coverageMetricFromRow(row: Row, prefix: string): CoverageMetric {
  return {
    total: requiredNumber(row[`${prefix}_total`]),
    covered: requiredNumber(row[`${prefix}_covered`]),
    pct: requiredNumber(row[`${prefix}_pct`]),
  };
}

function rowToCoverageSnapshot(row: Row): CoverageSnapshot {
  return {
    id: requiredNumber(row.id),
    projectName: requiredString(row.project_name),
    projectRoot: requiredString(row.project_root),
    summaryPath: requiredString(row.summary_path),
    capturedAt: requiredString(row.captured_at),
    lines: coverageMetricFromRow(row, 'lines'),
    statements: coverageMetricFromRow(row, 'statements'),
    functions: coverageMetricFromRow(row, 'functions'),
    branches: coverageMetricFromRow(row, 'branches'),
    fileCount: requiredNumber(row.file_count),
    details: parseJsonValue<CoverageFileCoverage[]>(row.details_json, []),
    ...(optionalString(row.raw_coverage_path) ? { rawCoveragePath: optionalString(row.raw_coverage_path) } : {}),
  };
}

function rowToRequirement(row: Row): RequirementRecord {
  return {
    id: requiredString(row.id),
    title: requiredString(row.title),
    ...(optionalString(row.description) ? { description: optionalString(row.description) } : {}),
    acceptanceCriteria: parseJsonValue<string[]>(row.acceptance_criteria_json, []),
    ...(optionalString(row.source_path) ? { sourcePath: optionalString(row.source_path) } : {}),
    ...(optionalString(row.priority) ? { priority: optionalString(row.priority) } : {}),
    createdAt: requiredString(row.created_at),
    updatedAt: requiredString(row.updated_at),
  };
}

function rowToPerformanceSample(row: Row): PerformanceSample {
  const metadata = parseJsonValue<Record<string, unknown> | undefined>(row.metadata_json, undefined);
  return {
    id: requiredNumber(row.id),
    serial: requiredString(row.serial),
    packageName: requiredString(row.package_name),
    capturedAt: requiredString(row.captured_at),
    ...(optionalString(row.run_id) ? { runId: optionalString(row.run_id) } : {}),
    ...(optionalString(row.case_id) ? { caseId: optionalString(row.case_id) } : {}),
    ...(optionalString(row.label) ? { label: optionalString(row.label) } : {}),
    ...(optionalNumber(row.pss_kb) !== undefined ? { pssKb: optionalNumber(row.pss_kb) } : {}),
    ...(optionalNumber(row.rss_kb) !== undefined ? { rssKb: optionalNumber(row.rss_kb) } : {}),
    ...(optionalNumber(row.swap_pss_kb) !== undefined ? { swapPssKb: optionalNumber(row.swap_pss_kb) } : {}),
    ...(optionalNumber(row.cpu_percent) !== undefined ? { cpuPercent: optionalNumber(row.cpu_percent) } : {}),
    ...(optionalNumber(row.total_frames) !== undefined ? { totalFrames: optionalNumber(row.total_frames) } : {}),
    ...(optionalNumber(row.janky_frames) !== undefined ? { jankyFrames: optionalNumber(row.janky_frames) } : {}),
    ...(optionalNumber(row.janky_percent) !== undefined ? { jankyPercent: optionalNumber(row.janky_percent) } : {}),
    ...(optionalNumber(row.frame_p50_ms) !== undefined ? { frameP50Ms: optionalNumber(row.frame_p50_ms) } : {}),
    ...(optionalNumber(row.frame_p90_ms) !== undefined ? { frameP90Ms: optionalNumber(row.frame_p90_ms) } : {}),
    ...(optionalNumber(row.frame_p95_ms) !== undefined ? { frameP95Ms: optionalNumber(row.frame_p95_ms) } : {}),
    ...(optionalNumber(row.frame_p99_ms) !== undefined ? { frameP99Ms: optionalNumber(row.frame_p99_ms) } : {}),
    ...(optionalNumber(row.gpu_p50_ms) !== undefined ? { gpuP50Ms: optionalNumber(row.gpu_p50_ms) } : {}),
    ...(optionalNumber(row.gpu_p90_ms) !== undefined ? { gpuP90Ms: optionalNumber(row.gpu_p90_ms) } : {}),
    ...(optionalNumber(row.gpu_p95_ms) !== undefined ? { gpuP95Ms: optionalNumber(row.gpu_p95_ms) } : {}),
    ...(optionalNumber(row.gpu_p99_ms) !== undefined ? { gpuP99Ms: optionalNumber(row.gpu_p99_ms) } : {}),
    ...(metadata ? { metadata } : {}),
  };
}

function rowToDefect(row: Row): DefectRecord {
  return {
    id: requiredString(row.id),
    title: requiredString(row.title),
    ...(optionalString(row.description) ? { description: optionalString(row.description) } : {}),
    severity: requiredString(row.severity) as DefectSeverity,
    status: requiredString(row.status) as DefectStatus,
    ...(optionalString(row.case_id) ? { caseId: optionalString(row.case_id) } : {}),
    ...(optionalString(row.case_name) ? { caseName: optionalString(row.case_name) } : {}),
    ...(optionalString(row.run_id) ? { runId: optionalString(row.run_id) } : {}),
    ...(row.step_index !== null && row.step_index !== undefined ? { stepIndex: requiredNumber(row.step_index) } : {}),
    ...(optionalString(row.serial) ? { serial: optionalString(row.serial) } : {}),
    ...(optionalString(row.expected) ? { expected: optionalString(row.expected) } : {}),
    ...(optionalString(row.actual) ? { actual: optionalString(row.actual) } : {}),
    ...(optionalString(row.steps) ? { steps: optionalString(row.steps) } : {}),
    evidence: parseJsonValue<string[]>(row.evidence_json, []),
    ...(optionalString(row.analysis) ? { analysis: optionalString(row.analysis) } : {}),
    ...(optionalString(row.source) ? { source: optionalString(row.source) } : {}),
    fingerprint: requiredString(row.fingerprint),
    createdAt: requiredString(row.created_at),
    updatedAt: requiredString(row.updated_at),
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

CREATE TABLE IF NOT EXISTS defects (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  severity TEXT NOT NULL,
  status TEXT NOT NULL,
  case_id TEXT,
  case_name TEXT,
  run_id TEXT,
  step_index INTEGER,
  serial TEXT,
  expected TEXT,
  actual TEXT,
  steps TEXT,
  evidence_json TEXT,
  analysis TEXT,
  source TEXT,
  fingerprint TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_defects_status ON defects(status);
CREATE INDEX IF NOT EXISTS idx_defects_fingerprint ON defects(fingerprint);

CREATE TABLE IF NOT EXISTS performance_samples (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  serial TEXT NOT NULL,
  package_name TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  run_id TEXT,
  case_id TEXT,
  label TEXT,
  pss_kb INTEGER,
  rss_kb INTEGER,
  swap_pss_kb INTEGER,
  cpu_percent REAL,
  total_frames INTEGER,
  janky_frames INTEGER,
  janky_percent REAL,
  frame_p50_ms REAL,
  frame_p90_ms REAL,
  frame_p95_ms REAL,
  frame_p99_ms REAL,
  gpu_p50_ms REAL,
  gpu_p90_ms REAL,
  gpu_p95_ms REAL,
  gpu_p99_ms REAL,
  metadata_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_performance_package ON performance_samples(package_name, captured_at DESC);

CREATE TABLE IF NOT EXISTS requirements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  acceptance_criteria_json TEXT,
  source_path TEXT,
  priority TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS coverage_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_name TEXT NOT NULL,
  project_root TEXT NOT NULL,
  summary_path TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  lines_total INTEGER NOT NULL,
  lines_covered INTEGER NOT NULL,
  lines_pct REAL NOT NULL,
  statements_total INTEGER NOT NULL,
  statements_covered INTEGER NOT NULL,
  statements_pct REAL NOT NULL,
  functions_total INTEGER NOT NULL,
  functions_covered INTEGER NOT NULL,
  functions_pct REAL NOT NULL,
  branches_total INTEGER NOT NULL,
  branches_covered INTEGER NOT NULL,
  branches_pct REAL NOT NULL,
  file_count INTEGER NOT NULL,
  details_json TEXT,
  raw_coverage_path TEXT
);
CREATE INDEX IF NOT EXISTS idx_coverage_project ON coverage_snapshots(project_name, captured_at DESC);

CREATE TABLE IF NOT EXISTS project_test_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_name TEXT NOT NULL,
  project_root TEXT NOT NULL,
  script_name TEXT NOT NULL,
  args_json TEXT NOT NULL,
  command TEXT NOT NULL,
  exit_code INTEGER,
  duration_ms INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  stdout_tail TEXT,
  stderr_tail TEXT,
  coverage_snapshot_id INTEGER
);
CREATE INDEX IF NOT EXISTS idx_project_test_runs_project ON project_test_runs(project_name, started_at DESC);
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
    const coverageColumns = this.queryAll<Row>('PRAGMA table_info(coverage_snapshots)');
    if (!coverageColumns.some((column) => column.name === 'details_json')) {
      this.run('ALTER TABLE coverage_snapshots ADD COLUMN details_json TEXT');
    }
    if (!coverageColumns.some((column) => column.name === 'raw_coverage_path')) {
      this.run('ALTER TABLE coverage_snapshots ADD COLUMN raw_coverage_path TEXT');
    }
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

  private nextDefectId(): string {
    const rows = this.queryAll<Row>('SELECT id FROM defects');
    let highest = 0;
    for (const row of rows) {
      const match = /^BUG-(\d+)$/.exec(requiredString(row.id));
      if (match?.[1]) highest = Math.max(highest, Number(match[1]));
    }
    return `BUG-${String(highest + 1).padStart(4, '0')}`;
  }

  async createDefect(input: CreateDefectInput): Promise<DefectRecord> {
    const id = this.nextDefectId();
    const now = new Date().toISOString();
    this.run(
      `INSERT INTO defects
       (id, title, description, severity, status, case_id, case_name, run_id, step_index, serial, expected, actual, steps, evidence_json, analysis, source, fingerprint, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.title,
        input.description ?? null,
        input.severity,
        input.status,
        input.caseId ?? null,
        input.caseName ?? null,
        input.runId ?? null,
        input.stepIndex ?? null,
        input.serial ?? null,
        input.expected ?? null,
        input.actual ?? null,
        input.steps ?? null,
        JSON.stringify(input.evidence ?? []),
        input.analysis ?? null,
        input.source ?? null,
        input.fingerprint,
        now,
        now,
      ],
    );
    await this.persist();
    const created = await this.getDefect(id);
    if (!created) throw new PluginError('DEFECT_WRITE_FAILED', 'Defect record was not persisted.');
    return created;
  }

  async getDefect(defectId: string): Promise<DefectRecord | null> {
    const row = this.queryOne<Row>('SELECT * FROM defects WHERE id = ?', [defectId]);
    return row ? rowToDefect(row) : null;
  }

  async findDefectByFingerprint(fingerprint: string): Promise<DefectRecord | null> {
    const row = this.queryOne<Row>('SELECT * FROM defects WHERE fingerprint = ? ORDER BY created_at ASC LIMIT 1', [fingerprint]);
    return row ? rowToDefect(row) : null;
  }

  async listDefects(filter: DefectFilter = {}): Promise<DefectRecord[]> {
    const where: string[] = [];
    const params: SqlValue[] = [];
    if (filter.status) {
      where.push('status = ?');
      params.push(filter.status);
    }
    if (filter.severity) {
      where.push('severity = ?');
      params.push(filter.severity);
    }
    if (filter.caseId) {
      where.push('case_id = ?');
      params.push(filter.caseId);
    }
    const limit = Math.max(1, Math.min(500, Math.trunc(filter.limit ?? 100)));
    params.push(limit);
    const rows = this.queryAll<Row>(
      `SELECT * FROM defects ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY updated_at DESC LIMIT ?`,
      params,
    );
    return rows.map(rowToDefect);
  }

  async updateDefect(input: UpdateDefectInput): Promise<DefectRecord> {
    const sets: string[] = [];
    const params: SqlValue[] = [];
    if (input.title !== undefined) {
      sets.push('title = ?');
      params.push(input.title);
    }
    if (input.description !== undefined) {
      sets.push('description = ?');
      params.push(input.description);
    }
    if (input.severity !== undefined) {
      sets.push('severity = ?');
      params.push(input.severity);
    }
    if (input.status !== undefined) {
      sets.push('status = ?');
      params.push(input.status);
    }
    if (input.expected !== undefined) {
      sets.push('expected = ?');
      params.push(input.expected);
    }
    if (input.actual !== undefined) {
      sets.push('actual = ?');
      params.push(input.actual);
    }
    if (input.steps !== undefined) {
      sets.push('steps = ?');
      params.push(input.steps);
    }
    if (input.evidence !== undefined) {
      sets.push('evidence_json = ?');
      params.push(JSON.stringify(input.evidence));
    }
    if (input.analysis !== undefined) {
      sets.push('analysis = ?');
      params.push(input.analysis);
    }
    if (sets.length === 0) {
      throw new PluginError('DEFECT_NO_CHANGES', 'No defect fields were provided to update.');
    }
    sets.push('updated_at = ?');
    params.push(new Date().toISOString());
    params.push(input.id);
    this.run(`UPDATE defects SET ${sets.join(', ')} WHERE id = ?`, params);
    await this.persist();
    const updated = await this.getDefect(input.id);
    if (!updated) throw new PluginError('DEFECT_NOT_FOUND', `Defect ${input.id} was not found.`);
    return updated;
  }

  async createPerformanceSample(input: CreatePerformanceSampleInput): Promise<PerformanceSample> {
    this.run(
      `INSERT INTO performance_samples
       (serial, package_name, captured_at, run_id, case_id, label, pss_kb, rss_kb, swap_pss_kb, cpu_percent,
        total_frames, janky_frames, janky_percent, frame_p50_ms, frame_p90_ms, frame_p95_ms, frame_p99_ms,
        gpu_p50_ms, gpu_p90_ms, gpu_p95_ms, gpu_p99_ms, metadata_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.serial,
        input.packageName,
        input.capturedAt,
        input.runId ?? null,
        input.caseId ?? null,
        input.label ?? null,
        input.pssKb ?? null,
        input.rssKb ?? null,
        input.swapPssKb ?? null,
        input.cpuPercent ?? null,
        input.totalFrames ?? null,
        input.jankyFrames ?? null,
        input.jankyPercent ?? null,
        input.frameP50Ms ?? null,
        input.frameP90Ms ?? null,
        input.frameP95Ms ?? null,
        input.frameP99Ms ?? null,
        input.gpuP50Ms ?? null,
        input.gpuP90Ms ?? null,
        input.gpuP95Ms ?? null,
        input.gpuP99Ms ?? null,
        input.metadata ? JSON.stringify(input.metadata) : null,
      ],
    );
    await this.persist();
    const idRow = this.queryOne<Row>('SELECT last_insert_rowid() AS id');
    const id = requiredNumber(idRow?.id);
    const row = this.queryOne<Row>('SELECT * FROM performance_samples WHERE id = ?', [id]);
    if (!row) throw new PluginError('PERFORMANCE_WRITE_FAILED', 'Performance sample was not persisted.');
    return rowToPerformanceSample(row);
  }

  async listPerformanceSamples(filter: PerformanceSampleFilter = {}): Promise<PerformanceSample[]> {
    const where: string[] = [];
    const params: SqlValue[] = [];
    if (filter.packageName) {
      where.push('package_name = ?');
      params.push(filter.packageName);
    }
    if (filter.serial) {
      where.push('serial = ?');
      params.push(filter.serial);
    }
    if (filter.runId) {
      where.push('run_id = ?');
      params.push(filter.runId);
    }
    if (filter.caseId) {
      where.push('case_id = ?');
      params.push(filter.caseId);
    }
    const limit = Math.max(1, Math.min(500, Math.trunc(filter.limit ?? 100)));
    params.push(limit);
    const rows = this.queryAll<Row>(
      `SELECT * FROM performance_samples ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY captured_at DESC LIMIT ?`,
      params,
    );
    return rows.map(rowToPerformanceSample);
  }

  async upsertRequirement(input: UpsertRequirementInput): Promise<RequirementRecord> {
    const existing = await this.getRequirement(input.id);
    const now = new Date().toISOString();
    const acceptance = JSON.stringify(input.acceptanceCriteria ?? []);
    if (existing) {
      this.run(
        `UPDATE requirements
         SET title = ?, description = ?, acceptance_criteria_json = ?, source_path = ?, priority = ?, updated_at = ?
         WHERE id = ?`,
        [
          input.title,
          input.description ?? null,
          acceptance,
          input.sourcePath ?? null,
          input.priority ?? null,
          now,
          input.id,
        ],
      );
    } else {
      this.run(
        `INSERT INTO requirements
         (id, title, description, acceptance_criteria_json, source_path, priority, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          input.id,
          input.title,
          input.description ?? null,
          acceptance,
          input.sourcePath ?? null,
          input.priority ?? null,
          now,
          now,
        ],
      );
    }
    await this.persist();
    const record = await this.getRequirement(input.id);
    if (!record) throw new PluginError('REQUIREMENT_WRITE_FAILED', 'Requirement record was not persisted.');
    return record;
  }

  async getRequirement(requirementId: string): Promise<RequirementRecord | null> {
    const row = this.queryOne<Row>('SELECT * FROM requirements WHERE id = ?', [requirementId]);
    return row ? rowToRequirement(row) : null;
  }

  async listRequirements(limit = 200): Promise<RequirementRecord[]> {
    const safeLimit = Math.max(1, Math.min(500, Math.trunc(limit)));
    const rows = this.queryAll<Row>('SELECT * FROM requirements ORDER BY id ASC LIMIT ?', [safeLimit]);
    return rows.map(rowToRequirement);
  }

  async createCoverageSnapshot(input: CreateCoverageSnapshotInput): Promise<CoverageSnapshot> {
    this.run(
      `INSERT INTO coverage_snapshots
       (project_name, project_root, summary_path, captured_at,
        lines_total, lines_covered, lines_pct, statements_total, statements_covered, statements_pct,
        functions_total, functions_covered, functions_pct, branches_total, branches_covered, branches_pct, file_count, details_json, raw_coverage_path)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.projectName,
        input.projectRoot,
        input.summaryPath,
        input.capturedAt,
        input.lines.total,
        input.lines.covered,
        input.lines.pct,
        input.statements.total,
        input.statements.covered,
        input.statements.pct,
        input.functions.total,
        input.functions.covered,
        input.functions.pct,
        input.branches.total,
        input.branches.covered,
        input.branches.pct,
        input.fileCount,
        JSON.stringify(input.details ?? []),
        input.rawCoveragePath ?? null,
      ],
    );
    await this.persist();
    const idRow = this.queryOne<Row>('SELECT last_insert_rowid() AS id');
    const id = requiredNumber(idRow?.id);
    const row = this.queryOne<Row>('SELECT * FROM coverage_snapshots WHERE id = ?', [id]);
    if (!row) throw new PluginError('COVERAGE_WRITE_FAILED', 'Coverage snapshot was not persisted.');
    return rowToCoverageSnapshot(row);
  }

  async listCoverageSnapshots(filter: CoverageFilter = {}): Promise<CoverageSnapshot[]> {
    const where: string[] = [];
    const params: SqlValue[] = [];
    if (filter.projectName) {
      where.push('project_name = ?');
      params.push(filter.projectName);
    }
    const limit = Math.max(1, Math.min(500, Math.trunc(filter.limit ?? 100)));
    params.push(limit);
    const rows = this.queryAll<Row>(
      `SELECT * FROM coverage_snapshots ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY captured_at DESC LIMIT ?`,
      params,
    );
    return rows.map(rowToCoverageSnapshot);
  }

  async createProjectTestRun(input: CreateProjectTestRunInput): Promise<ProjectTestRun> {
    this.run(
      `INSERT INTO project_test_runs
       (project_name, project_root, script_name, args_json, command, exit_code, duration_ms, started_at,
        stdout_tail, stderr_tail, coverage_snapshot_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.projectName,
        input.projectRoot,
        input.scriptName,
        JSON.stringify(input.args),
        input.command,
        input.exitCode,
        input.durationMs,
        input.startedAt,
        input.stdoutTail,
        input.stderrTail,
        input.coverageSnapshotId ?? null,
      ],
    );
    await this.persist();
    const idRow = this.queryOne<Row>('SELECT last_insert_rowid() AS id');
    const id = requiredNumber(idRow?.id);
    const row = this.queryOne<Row>('SELECT * FROM project_test_runs WHERE id = ?', [id]);
    if (!row) throw new PluginError('PROJECT_TEST_RUN_WRITE_FAILED', 'Project test run was not persisted.');
    return rowToProjectTestRun(row);
  }

  async countTable(table: CountableTable): Promise<number> {
    const row = this.queryOne<Row>(`SELECT COUNT(*) AS count FROM ${table}`);
    return requiredNumber(row?.count);
  }

  async listProjectTestRuns(filter: ProjectTestRunFilter = {}): Promise<ProjectTestRun[]> {
    const where: string[] = [];
    const params: SqlValue[] = [];
    if (filter.projectName) {
      where.push('project_name = ?');
      params.push(filter.projectName);
    }
    if (filter.projectRoot) {
      where.push('project_root = ?');
      params.push(filter.projectRoot);
    }
    const limit = Math.max(1, Math.min(500, Math.trunc(filter.limit ?? 100)));
    params.push(limit);
    const rows = this.queryAll<Row>(
      `SELECT * FROM project_test_runs ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY started_at DESC LIMIT ?`,
      params,
    );
    return rows.map(rowToProjectTestRun);
  }
}

export function isRunStatus(value: string): value is RunStatus {
  return ['running', 'passed', 'failed', 'cancelled', 'interrupted'].includes(value);
}
