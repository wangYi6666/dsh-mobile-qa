import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type * as IstanbulCoverage from 'istanbul-lib-coverage';
import { createInstrumenter } from 'istanbul-lib-instrument';
import { PluginError } from './errors.js';
import type { CoverageMetric, CoverageSnapshot, CoverageFileCoverage, RunStore } from './store.js';

const SKIP_DIRECTORIES = new Set(['node_modules', '.git', '.codebuddy', 'miniprogram_npm']);

// istanbul-lib-coverage is CommonJS with a module.exports object literal, so named ESM imports
// are not available at runtime; load it through require to keep types.
const require = createRequire(import.meta.url);
const { createCoverageMap } = require('istanbul-lib-coverage') as typeof IstanbulCoverage;

export interface MpInstrumentInput {
  projectPath: string;
  outputPath?: string;
}

export interface MpInstrumentResult {
  sourcePath: string;
  instrumentedPath: string;
  fileCount: number;
  instrumentedFiles: string[];
  skippedFiles: Array<{ file: string; reason: string }>;
}

export interface MpCoverageSummary {
  lines: CoverageMetric;
  statements: CoverageMetric;
  functions: CoverageMetric;
  branches: CoverageMetric;
  fileCount: number;
  files: CoverageFileCoverage[];
}

export interface MpCoverageCollectInput {
  sourcePath: string;
  instrumentedPath: string;
  projectName?: string;
}

export interface MpCoverageCollectResult {
  snapshot: CoverageSnapshot;
  summary: MpCoverageSummary;
  reportPath: string;
}

export interface MpCoverageServiceDeps {
  runAction(input: { action: string; script?: string }): Promise<{ result?: unknown }>;
  getStore(): Promise<RunStore>;
  dataDir: string;
}

export interface CoverageThresholds {
  lines?: number;
  statements?: number;
  functions?: number;
  branches?: number;
}

export interface CoverageGateCheck {
  metric: 'lines' | 'statements' | 'functions' | 'branches';
  actual: number;
  min: number;
  passed: boolean;
}

export interface CoverageGateResult {
  passed: boolean;
  checks: CoverageGateCheck[];
}

export interface MpCoverageMergeInput {
  snapshotIds: number[];
  projectName?: string;
  thresholds?: CoverageThresholds;
}

export interface MpCoverageMergeResult {
  snapshot: CoverageSnapshot;
  summary: MpCoverageSummary;
  gate?: CoverageGateResult;
}

export function evaluateCoverageThresholds(
  summary: Pick<MpCoverageSummary, 'lines' | 'statements' | 'functions' | 'branches'>,
  thresholds: CoverageThresholds,
): CoverageGateResult {
  const metrics: Array<['lines' | 'statements' | 'functions' | 'branches', number | undefined]> = [
    ['lines', thresholds.lines],
    ['statements', thresholds.statements],
    ['functions', thresholds.functions],
    ['branches', thresholds.branches],
  ];
  const checks: CoverageGateCheck[] = [];
  for (const [metric, min] of metrics) {
    if (min === undefined) continue;
    const actual = summary[metric].pct;
    checks.push({ metric, actual, min, passed: actual >= min });
  }
  return { passed: checks.every((check) => check.passed), checks };
}

/** Rewrite absolute instrumented-copy paths in raw coverage to project-relative paths. */
export function normalizeRawCoverage(rawCoverage: unknown, instrumentedRoot: string): Record<string, unknown> {
  if (!rawCoverage || typeof rawCoverage !== 'object' || Array.isArray(rawCoverage)) return {};
  const root = path.resolve(instrumentedRoot);
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rawCoverage as Record<string, unknown>)) {
    const relative = path.relative(root, key).replace(/\\/g, '/');
    const name = relative.startsWith('..') ? key.replace(/\\/g, '/') : relative;
    out[name] = value && typeof value === 'object' && !Array.isArray(value)
      ? { ...(value as Record<string, unknown>), path: name }
      : value;
  }
  return out;
}

function alignCoveragePaths(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    out[key] = value && typeof value === 'object' && !Array.isArray(value)
      ? { ...(value as Record<string, unknown>), path: key }
      : value;
  }
  return out;
}

async function collectJsFiles(root: string, rel = ''): Promise<string[]> {
  const out: string[] = [];
  const entries = await readdir(path.join(root, rel), { withFileTypes: true });
  for (const entry of entries) {
    const childRel = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (SKIP_DIRECTORIES.has(entry.name)) continue;
      out.push(...await collectJsFiles(root, childRel));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      out.push(childRel);
    }
  }
  return out.sort();
}

function toMetrics(summary: { covered: number; total: number; pct: number }): CoverageMetric {
  return { covered: summary.covered, total: summary.total, pct: summary.pct };
}

export async function instrumentMiniProgramProject(
  input: MpInstrumentInput,
  dataDir: string,
): Promise<MpInstrumentResult> {
  const sourcePath = path.resolve(input.projectPath.trim());
  const configPath = path.join(sourcePath, 'project.config.json');
  try {
    await readFile(configPath, 'utf8');
  } catch {
    throw new PluginError(
      'MP_COVERAGE_PROJECT_INVALID',
      `No project.config.json found in ${sourcePath}. Open the mini program source directory.`,
    );
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outputPath = input.outputPath?.trim()
    ? path.resolve(input.outputPath)
    : path.join(dataDir, 'mp-instrumented', `${path.basename(sourcePath)}-${stamp}`);
  await mkdir(outputPath, { recursive: true });
  await cp(sourcePath, outputPath, {
    recursive: true,
    filter: (src) => !SKIP_DIRECTORIES.has(path.basename(src)) || src === sourcePath,
  });

  const instrumenter = createInstrumenter({
    coverageVariable: '__coverage__',
    coverageGlobalScope: 'globalThis',
    coverageGlobalScopeFunc: false,
    preserveComments: true,
    compact: false,
  });
  const files = await collectJsFiles(outputPath);
  const instrumentedFiles: string[] = [];
  const skippedFiles: Array<{ file: string; reason: string }> = [];
  for (const rel of files) {
    const abs = path.join(outputPath, rel);
    const code = await readFile(abs, 'utf8');
    try {
      const instrumented = instrumenter.instrumentSync(code, abs);
      await writeFile(abs, instrumented, 'utf8');
      instrumentedFiles.push(rel);
    } catch (error) {
      skippedFiles.push({ file: rel, reason: (error as Error).message.slice(0, 300) });
    }
  }
  return {
    sourcePath,
    instrumentedPath: outputPath,
    fileCount: instrumentedFiles.length,
    instrumentedFiles,
    skippedFiles,
  };
}

export function summarizeMiniProgramCoverage(
  rawCoverage: unknown,
  paths: { instrumentedRoot: string; sourceRoot: string },
): MpCoverageSummary {
  if (!rawCoverage || typeof rawCoverage !== 'object' || Array.isArray(rawCoverage)) {
    throw new PluginError(
      'MP_COVERAGE_EMPTY',
      'No mini program coverage data was collected. Make sure the project was opened from the instrumented copy.',
    );
  }
  const map = createCoverageMap(rawCoverage as Record<string, never>);
  const total = map.getCoverageSummary();
  const instrumentedRoot = paths.instrumentedRoot ? path.resolve(paths.instrumentedRoot) : '';
  const files: CoverageFileCoverage[] = [];
  for (const file of map.files()) {
    const fileSummary = map.fileCoverageFor(file).toSummary();
    const relative = instrumentedRoot ? path.relative(instrumentedRoot, file).replace(/\\/g, '/') : file.replace(/\\/g, '/');
    files.push({
      file: relative.startsWith('..') ? file : relative,
      lines: toMetrics(fileSummary.lines),
      statements: toMetrics(fileSummary.statements),
      functions: toMetrics(fileSummary.functions),
      branches: toMetrics(fileSummary.branches),
    });
  }
  files.sort((a, b) => a.file.localeCompare(b.file));
  return {
    lines: toMetrics(total.lines),
    statements: toMetrics(total.statements),
    functions: toMetrics(total.functions),
    branches: toMetrics(total.branches),
    fileCount: files.length,
    files,
  };
}

export class MiniProgramCoverageService {
  constructor(private readonly deps: MpCoverageServiceDeps) {}

  async prepare(input: MpInstrumentInput): Promise<MpInstrumentResult> {
    return await instrumentMiniProgramProject(input, this.deps.dataDir);
  }

  private async writeRawCoverage(raw: Record<string, unknown>, prefix: string): Promise<string> {
    const dir = path.join(this.deps.dataDir, 'coverage', 'raw');
    await mkdir(dir, { recursive: true });
    const filePath = path.join(dir, `${prefix}-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}.json`);
    await writeFile(filePath, JSON.stringify(raw), 'utf8');
    return filePath;
  }

  async collect(input: MpCoverageCollectInput): Promise<MpCoverageCollectResult> {
    const sourcePath = path.resolve(input.sourcePath);
    const instrumentedPath = path.resolve(input.instrumentedPath);
    const outcome = await this.deps.runAction({
      action: 'evaluate',
      script: 'function(){ return globalThis.__coverage__ || null }',
    });
    const raw = normalizeRawCoverage(outcome.result, instrumentedPath);
    const summary = summarizeMiniProgramCoverage(raw, {
      instrumentedRoot: '',
      sourceRoot: sourcePath,
    });
    const projectName = input.projectName?.trim() || path.basename(sourcePath);
    const store = await this.deps.getStore();
    const rawCoveragePath = await this.writeRawCoverage(raw, 'raw');
    const snapshot = await store.createCoverageSnapshot({
      projectName,
      projectRoot: sourcePath,
      summaryPath: `devtools://__coverage__ (${instrumentedPath})`,
      capturedAt: new Date().toISOString(),
      lines: summary.lines,
      statements: summary.statements,
      functions: summary.functions,
      branches: summary.branches,
      fileCount: summary.fileCount,
      details: summary.files,
      rawCoveragePath,
    });
    const reportDir = path.join(this.deps.dataDir, 'evidence', new Date().toISOString().slice(0, 10), 'devtools');
    await mkdir(reportDir, { recursive: true });
    const reportPath = path.join(
      reportDir,
      `coverage-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}.json`,
    );
    await writeFile(
      reportPath,
      JSON.stringify(
        {
          snapshotId: snapshot.id,
          projectName,
          projectRoot: sourcePath,
          capturedAt: snapshot.capturedAt,
          lines: summary.lines,
          statements: summary.statements,
          functions: summary.functions,
          branches: summary.branches,
          fileCount: summary.fileCount,
          files: summary.files,
        },
        null,
        2,
      ),
      'utf8',
    );
    return { snapshot, summary, reportPath };
  }

  async merge(input: MpCoverageMergeInput): Promise<MpCoverageMergeResult> {
    const ids = [...new Set(input.snapshotIds)].filter((id) => Number.isInteger(id));
    if (ids.length === 0) {
      throw new PluginError('COVERAGE_MERGE_EMPTY', 'At least one coverage snapshot id is required.');
    }
    const store = await this.deps.getStore();
    const snapshots = await store.listCoverageSnapshots({ limit: 500 });
    const byId = new Map(snapshots.map((snapshot) => [snapshot.id, snapshot]));
    const maps: Array<ReturnType<typeof createCoverageMap>> = [];
    for (const id of ids) {
      const snapshot = byId.get(id);
      if (!snapshot) {
        throw new PluginError('COVERAGE_SNAPSHOT_NOT_FOUND', `Coverage snapshot ${id} was not found.`);
      }
      if (!snapshot.rawCoveragePath) {
        throw new PluginError(
          'COVERAGE_RAW_MISSING',
          `Coverage snapshot ${id} has no raw coverage data; only mini program instrumentation snapshots can be merged.`,
        );
      }
      let raw: unknown;
      try {
        raw = JSON.parse(await readFile(snapshot.rawCoveragePath, 'utf8'));
      } catch (error) {
        throw new PluginError(
          'COVERAGE_RAW_READ_FAILED',
          `Could not read raw coverage for snapshot ${id}.`,
          (error as Error).message,
        );
      }
      const aligned = alignCoveragePaths(
        raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {},
      );
      maps.push(createCoverageMap(aligned as Record<string, never>));
    }
    const merged = maps[0] as ReturnType<typeof createCoverageMap>;
    for (let index = 1; index < maps.length; index += 1) merged.merge(maps[index] as ReturnType<typeof createCoverageMap>);
    const mergedData = merged.toJSON() as Record<string, unknown>;
    const summary = summarizeMiniProgramCoverage(mergedData, { instrumentedRoot: '', sourceRoot: '' });
    const rawCoveragePath = await this.writeRawCoverage(mergedData, 'merged');
    const first = byId.get(ids[0] ?? -1);
    const snapshot = await store.createCoverageSnapshot({
      projectName: input.projectName?.trim() || first?.projectName || 'merged-coverage',
      projectRoot: first?.projectRoot ?? '',
      summaryPath: `merged(${ids.join(',')})`,
      capturedAt: new Date().toISOString(),
      lines: summary.lines,
      statements: summary.statements,
      functions: summary.functions,
      branches: summary.branches,
      fileCount: summary.fileCount,
      details: summary.files,
      rawCoveragePath,
    });
    const gate = input.thresholds ? evaluateCoverageThresholds(summary, input.thresholds) : undefined;
    return { snapshot, summary, ...(gate ? { gate } : {}) };
  }
}

export type { CoverageFileCoverage };
