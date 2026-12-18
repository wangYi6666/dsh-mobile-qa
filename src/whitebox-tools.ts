import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools';
import { isAbortError, toToolError } from './errors.js';
import type { WhiteboxService } from './whitebox.js';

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

export function createWhiteboxTools(service: WhiteboxService) {
  return [
    defineTool({
      name: 'phone_run_project_tests',
      description: 'Run an allowlisted script from a target project package.json (default "test") and persist the result. On success, imports coverage/coverage-summary.json when available. This executes local project code.',
      parameters: {
        projectRoot: { type: 'string', required: true, description: 'Absolute or current-working-directory-relative path to the target project.' },
        scriptName: { type: 'string', description: 'A script name defined in package.json. Defaults to "test".' },
        args: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional safe arguments appended after "--". Only letters, numbers and _./:=,@+-[] are accepted.',
        },
        coverage: { type: 'boolean', description: 'Import coverage-summary.json after a successful test run. Defaults to true.' },
        summaryFile: { type: 'string', description: 'Optional coverage summary path relative to projectRoot. Defaults to coverage/coverage-summary.json.' },
        projectName: { type: 'string', description: 'Optional project display name. Defaults to package.json name or directory name.' },
        timeoutMs: { type: 'integer', description: 'Command timeout in milliseconds, 1000..600000. Defaults to 120000.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            run: { type: 'json' },
            coverage: { type: 'json' },
            warnings: { type: 'array', items: { type: 'string' } },
          },
        },
        render: renderResult,
      },
      async execute(args, exec) {
        if (!args.projectRoot.trim()) throw new ToolArgsError(['projectRoot must not be empty.']);
        try {
          const result = await service.runTests({
            projectRoot: args.projectRoot,
            ...(args.scriptName ? { scriptName: args.scriptName } : {}),
            ...(args.args ? { args: args.args } : {}),
            ...(args.coverage !== undefined ? { coverage: args.coverage } : {}),
            ...(args.summaryFile ? { summaryFile: args.summaryFile } : {}),
            ...(args.projectName ? { projectName: args.projectName } : {}),
            ...(args.timeoutMs !== undefined ? { timeoutMs: args.timeoutMs } : {}),
            signal: exec.signal,
          });
          return {
            ok: true,
            run: toJsonValue(result.run),
            ...(result.coverage ? { coverage: toJsonValue(result.coverage) } : {}),
            warnings: result.warnings,
          };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_list_project_test_runs',
      description: 'List persisted white-box project test runs, newest first.',
      parameters: {
        projectName: { type: 'string', description: 'Optional project name filter.' },
        projectRoot: { type: 'string', description: 'Optional project root filter.' },
        limit: { type: 'integer', description: 'Maximum runs to return, 1..500. Defaults to 100.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            count: { type: 'number' },
            runs: { type: 'array', items: { type: 'json' } },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        if (args.limit !== undefined && (!Number.isInteger(args.limit) || args.limit < 1 || args.limit > 500)) {
          return { ok: false, error: { code: 'INVALID_LIMIT', message: 'limit must be an integer between 1 and 500.' } };
        }
        try {
          const runs = await service.listRuns({
            ...(args.projectName ? { projectName: args.projectName } : {}),
            ...(args.projectRoot ? { projectRoot: args.projectRoot } : {}),
            ...(args.limit !== undefined ? { limit: args.limit } : {}),
          });
          return { ok: true, count: runs.length, runs: runs.map(toJsonValue) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),
  ];
}
