import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools';
import { isAbortError, toToolError } from './errors.js';
import type { CancelRunResult } from './runner.js';
import type { RunDetails, RunRecord } from './store.js';

export interface RunToolApi {
  validateCase(casePath: string): Promise<Record<string, unknown>>;
  runCase(casePath: string, options: { serial?: string; signal?: AbortSignal }): Promise<RunDetails>;
  startCase(casePath: string, options: { serial?: string }): Promise<RunRecord>;
  getRun(runId: string): Promise<RunDetails | null>;
  listRuns(limit?: number): Promise<RunRecord[]>;
  cancelRun(runId: string): Promise<CancelRunResult>;
}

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

const serialParameter = {
  type: 'string',
  description: 'Android device serial. Omit to use defaultDevice or the only connected device.',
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

export function createRunTools(service: RunToolApi) {
  return [
    defineTool({
      name: 'phone_validate_case',
      description: 'Load and validate a YAML test case file. Returns the parsed summary and resolved case path.',
      parameters: {
        casePath: { type: 'string', required: true, description: 'Absolute path or path relative to casesDir.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            casePath: { type: 'string' },
            case: { type: 'json' },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        const casePath = args.casePath.trim();
        if (!casePath) throw new ToolArgsError(['casePath must not be empty.']);
        try {
          const result = await service.validateCase(casePath);
          const resolvedPath = typeof result.casePath === 'string' ? result.casePath : casePath;
          return { ok: true, casePath: resolvedPath, case: toJsonValue(result) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_run_case',
      description: 'Execute a YAML test case on a real Android device and wait for completion, returning the run record with steps and evidence.',
      parameters: {
        casePath: { type: 'string', required: true, description: 'Absolute path or path relative to casesDir.' },
        serial: serialParameter,
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            run: { type: 'json' },
            status: { type: 'string' },
            testPassed: { type: 'boolean' },
          },
        },
        render: renderResult,
      },
      timeoutMs: 120000,
      async execute(args, exec) {
        const casePath = args.casePath.trim();
        if (!casePath) throw new ToolArgsError(['casePath must not be empty.']);
        try {
          const run = await service.runCase(casePath, { serial: args.serial, signal: exec.signal });
          return { ok: true, run: toJsonValue(run), status: run.status, testPassed: run.status === 'passed' };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_start_run',
      description: 'Start a YAML test case on a real Android device in the background and return a runId immediately.',
      parameters: {
        casePath: { type: 'string', required: true, description: 'Absolute path or path relative to casesDir.' },
        serial: serialParameter,
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            runId: { type: 'string' },
            run: { type: 'json' },
            status: { type: 'string' },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        const casePath = args.casePath.trim();
        if (!casePath) throw new ToolArgsError(['casePath must not be empty.']);
        try {
          const run = await service.startCase(casePath, { serial: args.serial });
          return { ok: true, runId: run.id, run: toJsonValue(run), status: run.status };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_get_run_status',
      description: 'Get the current persisted status, steps and evidence for a test run.',
      parameters: {
        runId: { type: 'string', required: true, description: 'Run id returned by phone_run_case or phone_start_run.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            run: { type: 'json' },
            status: { type: 'string' },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        const runId = args.runId.trim();
        if (!runId) throw new ToolArgsError(['runId must not be empty.']);
        try {
          const run = await service.getRun(runId);
          if (!run) {
            return {
              ok: false,
              error: { code: 'RUN_NOT_FOUND', message: `No test run with id "${runId}" was found.` },
            };
          }
          return { ok: true, run: toJsonValue(run), status: run.status };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_list_runs',
      description: 'List recent persisted test runs, newest first.',
      parameters: {
        limit: { type: 'integer', description: 'Maximum number of runs to return, between 1 and 100. Defaults to 20.' },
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
        const limit = args.limit ?? 20;
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
          throw new ToolArgsError(['limit must be an integer between 1 and 100.']);
        }
        try {
          const runs = await service.listRuns(limit);
          return { ok: true, count: runs.length, runs: runs.map(toJsonValue) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_cancel_run',
      description: 'Request cancellation of an active background test run. The run stops at the next safe point.',
      parameters: {
        runId: { type: 'string', required: true, description: 'Active run id.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            runId: { type: 'string' },
            active: { type: 'boolean' },
            message: { type: 'string' },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        const runId = args.runId.trim();
        if (!runId) throw new ToolArgsError(['runId must not be empty.']);
        try {
          return await service.cancelRun(runId);
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),
  ];
}
