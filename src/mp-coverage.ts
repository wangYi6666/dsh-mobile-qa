import { createRequire } from 'node:module';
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
}

export interface MpCoverageServiceDeps {
  runAction(input: { action: string; script?: string }): Promise<{ result?: unknown }>;
  getStore(): Promise<RunStore>;
  dataDir: string;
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
  const instrumentedRoot = path.resolve(paths.instrumentedRoot);
  const files: CoverageFileCoverage[] = [];
  for (const file of map.files()) {
    const fileSummary = map.fileCoverageFor(file).toSummary();
    const relative = path.relative(instrumentedRoot, file).replace(/\\/g, '/');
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

  async collect(input: MpCoverageCollectInput): Promise<MpCoverageCollectResult> {
    const sourcePath = path.resolve(input.sourcePath);
    const instrumentedPath = path.resolve(input.instrumentedPath);
    const outcome = await this.deps.runAction({
      action: 'evaluate',
      script: 'function(){ return globalThis.__coverage__ || null }',
    });
    const summary = summarizeMiniProgramCoverage(outcome.result, {
      instrumentedRoot: instrumentedPath,
      sourceRoot: sourcePath,
    });
    const projectName = input.projectName?.trim() || path.basename(sourcePath);
    const store = await this.deps.getStore();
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
    });
    return { snapshot, summary };
  }
}

export type { CoverageFileCoverage };
