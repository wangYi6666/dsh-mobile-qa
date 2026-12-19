import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { PluginError } from './errors.js';
import type {
  CoverageFileCoverage,
  CoverageFilter,
  CoverageMetric,
  CoverageSnapshot,
  RunStore,
} from './store.js';

const metricSchema = z.object({
  total: z.number(),
  covered: z.number(),
  skipped: z.number().optional(),
  pct: z.number(),
});

const summarySchema = z
  .object({
    total: z.object({
      lines: metricSchema,
      statements: metricSchema,
      functions: metricSchema,
      branches: metricSchema,
    }),
  })
  .passthrough();

export interface CoverageRunApi {
  getStore(): Promise<RunStore>;
}

export interface ImportCoverageInput {
  projectRoot: string;
  summaryFile?: string;
  projectName?: string;
}

export interface ParsedCoverageSummary {
  lines: CoverageMetric;
  statements: CoverageMetric;
  functions: CoverageMetric;
  branches: CoverageMetric;
  fileCount: number;
  details: CoverageFileCoverage[];
}

export function parseCoverageSummary(content: string): ParsedCoverageSummary {
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch (error) {
    throw new PluginError('COVERAGE_PARSE_FAILED', 'Coverage summary is not valid JSON.', (error as Error).message);
  }
  const parsed = summarySchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('\n');
    throw new PluginError(
      'COVERAGE_VALIDATION_FAILED',
      'Coverage summary must contain total.lines/statements/functions/branches metrics.',
      issues,
    );
  }
  const total = parsed.data.total;
  const details: CoverageFileCoverage[] = [];
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (key === 'total' || !value || typeof value !== 'object') continue;
    const entry = value as Record<string, unknown>;
    const readMetric = (name: string): CoverageMetric | null => {
      const metric = entry[name];
      if (!metric || typeof metric !== 'object') return null;
      const record = metric as Record<string, unknown>;
      if (typeof record.total !== 'number' || typeof record.covered !== 'number' || typeof record.pct !== 'number') {
        return null;
      }
      return { total: record.total, covered: record.covered, pct: record.pct };
    };
    const lines = readMetric('lines');
    const statements = readMetric('statements');
    const functions = readMetric('functions');
    const branches = readMetric('branches');
    if (!lines || !statements || !functions || !branches) continue;
    details.push({ file: key, lines, statements, functions, branches });
  }
  details.sort((left, right) => left.file.localeCompare(right.file));
  const fileCount = Object.keys(raw as Record<string, unknown>).filter((key) => key !== 'total').length;
  return {
    lines: total.lines,
    statements: total.statements,
    functions: total.functions,
    branches: total.branches,
    fileCount,
    details,
  };
}

export async function deriveProjectName(projectRoot: string): Promise<string> {
  try {
    const packageText = await readFile(path.join(projectRoot, 'package.json'), 'utf8');
    const packageJson = JSON.parse(packageText) as { name?: unknown };
    if (typeof packageJson.name === 'string' && packageJson.name.trim()) {
      return packageJson.name.trim();
    }
  } catch {
    // Fall back to the directory name when package.json is absent or invalid.
  }
  return path.basename(projectRoot) || projectRoot;
}

export class CoverageService {
  constructor(private readonly runApi: CoverageRunApi) {}

  async importSummary(input: ImportCoverageInput): Promise<CoverageSnapshot> {
    const projectRootInput = input.projectRoot.trim();
    if (!projectRootInput) {
      throw new PluginError('COVERAGE_PROJECT_REQUIRED', 'projectRoot must not be empty.');
    }
    const projectRoot = path.resolve(projectRootInput);
    const summaryFile = input.summaryFile?.trim() || 'coverage/coverage-summary.json';
    const summaryPath = path.isAbsolute(summaryFile) ? summaryFile : path.join(projectRoot, summaryFile);
    let content: string;
    try {
      content = await readFile(summaryPath, 'utf8');
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      throw new PluginError(
        code === 'ENOENT' ? 'COVERAGE_FILE_NOT_FOUND' : 'COVERAGE_FILE_READ_FAILED',
        code === 'ENOENT'
          ? `Coverage summary not found: ${summaryPath}. Generate it with a Jest/Vitest json-summary coverage reporter first.`
          : `Failed to read coverage summary: ${summaryPath}`,
        (error as Error).message,
      );
    }

    const parsed = parseCoverageSummary(content);
    let projectName = input.projectName?.trim();
    if (!projectName) {
      projectName = await deriveProjectName(projectRoot);
    }
    const store = await this.runApi.getStore();
    return await store.createCoverageSnapshot({
      projectName,
      projectRoot,
      summaryPath,
      capturedAt: new Date().toISOString(),
      ...parsed,
    });
  }

  async list(filter: CoverageFilter = {}): Promise<CoverageSnapshot[]> {
    const store = await this.runApi.getStore();
    return await store.listCoverageSnapshots(filter);
  }
}
