import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools';
import { isAbortError, toToolError } from './errors.js';
import type { MiniProgramCoverageService } from './mp-coverage.js';

const errorSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    code: { type: 'string', required: true },
    message: { type: 'string', required: true },
    details: { type: 'string' },
  },
} as const;

const baseOutput = {
  ok: { type: 'boolean', required: true },
  error: errorSchema,
} as const;

type RenderBlock = { type: 'text'; text: string };
type JsonCompatible = string | number | boolean | null | JsonCompatible[] | { [key: string]: JsonCompatible };

function toJsonValue<T>(value: T): JsonCompatible {
  return JSON.parse(JSON.stringify(value ?? null)) as JsonCompatible;
}

function renderResult(_args: unknown, value: unknown): RenderBlock[] {
  const object = value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  if (object && object.ok === false) {
    const error = object.error && typeof object.error === 'object' ? (object.error as Record<string, unknown>) : null;
    const code = typeof error?.code === 'string' ? error.code : 'ERROR';
    const message = typeof error?.message === 'string' ? error.message : 'The operation failed.';
    return [{ type: 'text', text: `${code}: ${message}${object.error ? `\n${JSON.stringify(object.error, null, 2)}` : ''}` }];
  }
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }];
}

export function createMpCoverageTools(service: MiniProgramCoverageService) {
  return [
    defineTool({
      name: 'devtools_coverage_prepare',
      description: 'Create an instrumented copy of a mini program source project for line/branch coverage (Istanbul instrumentation ready for WeChat DevTools). The original source is not modified. Launch the returned instrumentedPath with devtools_launch, run your case/actions, then call devtools_coverage_collect.',
      parameters: {
        projectPath: { type: 'string', required: true, description: 'Path of the mini program source project (directory containing project.config.json).' },
        outputPath: { type: 'string', description: 'Optional output directory for the instrumented copy. Defaults to <dataDir>/mp-instrumented/<name>-<timestamp>.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            project: { type: 'json' },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        if (!args.projectPath?.trim()) throw new ToolArgsError(['projectPath must not be empty.']);
        try {
          const result = await service.prepare({
            projectPath: args.projectPath,
            ...(args.outputPath ? { outputPath: args.outputPath } : {}),
          });
          return { ok: true, project: toJsonValue(result) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'devtools_coverage_collect',
      description: 'Collect line/statement/function/branch coverage from the connected instrumented mini program runtime (globalThis.__coverage__) and persist it as a coverage snapshot, with per-file details.',
      parameters: {
        sourcePath: { type: 'string', required: true, description: 'Original mini program source project path (used as project root).' },
        instrumentedPath: { type: 'string', required: true, description: 'Instrumented copy path returned by devtools_coverage_prepare.' },
        projectName: { type: 'string', description: 'Optional display name. Defaults to the source directory name.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            snapshot: { type: 'json' },
            summary: { type: 'json' },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        if (!args.sourcePath?.trim()) throw new ToolArgsError(['sourcePath must not be empty.']);
        if (!args.instrumentedPath?.trim()) throw new ToolArgsError(['instrumentedPath must not be empty.']);
        try {
          const result = await service.collect({
            sourcePath: args.sourcePath,
            instrumentedPath: args.instrumentedPath,
            ...(args.projectName ? { projectName: args.projectName } : {}),
          });
          return {
            ok: true,
            snapshot: toJsonValue(result.snapshot),
            summary: toJsonValue(result.summary),
          };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'devtools_coverage_merge',
      description: 'Merge raw coverage from multiple mini program coverage snapshots into a new snapshot with per-file details, and optionally evaluate minimum coverage thresholds (line/statement/function/branch percentage).',
      parameters: {
        snapshotIds: { type: 'array', items: { type: 'integer' }, description: 'Coverage snapshot ids to merge (at least one).' },
        projectName: { type: 'string', description: 'Optional project name for the merged snapshot. Defaults to the first snapshot project.' },
        minLines: { type: 'number', description: 'Optional minimum line coverage percentage (0-100).' },
        minStatements: { type: 'number', description: 'Optional minimum statement coverage percentage (0-100).' },
        minFunctions: { type: 'number', description: 'Optional minimum function coverage percentage (0-100).' },
        minBranches: { type: 'number', description: 'Optional minimum branch coverage percentage (0-100).' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            snapshot: { type: 'json' },
            summary: { type: 'json' },
            gate: { type: 'json' },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        const rawIds = Array.isArray(args.snapshotIds) ? args.snapshotIds : [];
        const snapshotIds = rawIds.filter((id): id is number => typeof id === 'number' && Number.isInteger(id));
        if (snapshotIds.length === 0) {
          throw new ToolArgsError(['snapshotIds must contain at least one integer coverage snapshot id.']);
        }
        const thresholds: { lines?: number; statements?: number; functions?: number; branches?: number } = {
          ...(typeof args.minLines === 'number' ? { lines: args.minLines } : {}),
          ...(typeof args.minStatements === 'number' ? { statements: args.minStatements } : {}),
          ...(typeof args.minFunctions === 'number' ? { functions: args.minFunctions } : {}),
          ...(typeof args.minBranches === 'number' ? { branches: args.minBranches } : {}),
        };
        try {
          const result = await service.merge({
            snapshotIds,
            ...(args.projectName ? { projectName: args.projectName } : {}),
            ...(Object.keys(thresholds).length > 0 ? { thresholds } : {}),
          });
          return {
            ok: true,
            snapshot: toJsonValue(result.snapshot),
            summary: toJsonValue(result.summary),
            ...(result.gate ? { gate: toJsonValue(result.gate) } : {}),
          };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),
  ];
}
