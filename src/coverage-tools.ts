import { defineTool } from '@deepseek-ai/dsh-tools';
import type { CoverageService } from './coverage.js';
import { isAbortError, toToolError } from './errors.js';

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
  return JSON.parse(JSON.stringify(value)) as JsonCompatible;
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

export function createCoverageTools(service: CoverageService) {
  return [
    defineTool({
      name: 'phone_import_coverage',
      description: 'Import an existing Istanbul/Jest/Vitest coverage-summary.json into SQLite. It does not execute project tests.',
      parameters: {
        projectRoot: { type: 'string', required: true, description: 'Absolute or current-working-directory-relative path to the target project.' },
        summaryFile: { type: 'string', description: 'Optional summary path relative to projectRoot. Defaults to coverage/coverage-summary.json.' },
        projectName: { type: 'string', description: 'Optional display name. Defaults to package.json name or directory name.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            snapshot: { type: 'json' },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        try {
          const snapshot = await service.importSummary({
            projectRoot: args.projectRoot,
            ...(args.summaryFile ? { summaryFile: args.summaryFile } : {}),
            ...(args.projectName ? { projectName: args.projectName } : {}),
          });
          return { ok: true, snapshot: toJsonValue(snapshot) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_list_coverage',
      description: 'List imported coverage snapshots, newest first.',
      parameters: {
        projectName: { type: 'string', description: 'Optional project name filter.' },
        limit: { type: 'integer', description: 'Maximum snapshots to return, 1..500. Defaults to 100.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            count: { type: 'number' },
            snapshots: { type: 'array', items: { type: 'json' } },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        if (args.limit !== undefined && (!Number.isInteger(args.limit) || args.limit < 1 || args.limit > 500)) {
          return { ok: false, error: { code: 'INVALID_LIMIT', message: 'limit must be an integer between 1 and 500.' } };
        }
        try {
          const snapshots = await service.list({
            ...(args.projectName ? { projectName: args.projectName } : {}),
            ...(args.limit !== undefined ? { limit: args.limit } : {}),
          });
          return { ok: true, count: snapshots.length, snapshots: snapshots.map(toJsonValue) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),
  ];
}
