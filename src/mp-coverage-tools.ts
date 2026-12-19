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
  ];
}
