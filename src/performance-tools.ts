import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools';
import { isAbortError, toToolError } from './errors.js';
import type { CapturePerformanceInput, PerformanceService } from './performance.js';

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

export function createPerformanceTools(service: PerformanceService) {
  return [
    defineTool({
      name: 'phone_collect_performance',
      description: 'Collect an Android package performance snapshot from dumpsys: PSS/RSS/swap memory, CPU percentage, frame counts, jank rate and frame/GPU percentiles. Data is package-level, not mini-program-level attribution.',
      parameters: {
        packageName: { type: 'string', required: true, description: 'Android package name, for example com.tencent.mm or com.miui.calculator.' },
        serial: { type: 'string', description: 'Android device serial. Omit to use defaultDevice or the only connected device.' },
        runId: { type: 'string', description: 'Optional run id to link this sample.' },
        caseId: { type: 'string', description: 'Optional case id to link this sample.' },
        label: { type: 'string', description: 'Optional label describing the scenario, for example 首页加载后.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            sample: { type: 'json' },
          },
        },
        render: renderResult,
      },
      async execute(args, exec) {
        if (!args.packageName.trim()) throw new ToolArgsError(['packageName must not be empty.']);
        try {
          const sample = await service.capture({
            packageName: args.packageName,
            ...(args.serial ? { serial: args.serial } : {}),
            ...(args.runId ? { runId: args.runId } : {}),
            ...(args.caseId ? { caseId: args.caseId } : {}),
            ...(args.label ? { label: args.label } : {}),
            signal: exec.signal,
          } as CapturePerformanceInput);
          return { ok: true, sample: toJsonValue(sample) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_list_performance',
      description: 'List persisted Android package performance samples, newest first.',
      parameters: {
        packageName: { type: 'string', description: 'Optional package filter.' },
        serial: { type: 'string', description: 'Optional device serial filter.' },
        runId: { type: 'string', description: 'Optional run id filter.' },
        caseId: { type: 'string', description: 'Optional case id filter.' },
        limit: { type: 'integer', description: 'Maximum samples to return, 1..500. Defaults to 100.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            count: { type: 'number' },
            samples: { type: 'array', items: { type: 'json' } },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        if (args.limit !== undefined && (!Number.isInteger(args.limit) || args.limit < 1 || args.limit > 500)) {
          throw new ToolArgsError(['limit must be an integer between 1 and 500.']);
        }
        try {
          const samples = await service.list({
            ...(args.packageName ? { packageName: args.packageName } : {}),
            ...(args.serial ? { serial: args.serial } : {}),
            ...(args.runId ? { runId: args.runId } : {}),
            ...(args.caseId ? { caseId: args.caseId } : {}),
            ...(args.limit !== undefined ? { limit: args.limit } : {}),
          });
          return { ok: true, count: samples.length, samples: samples.map(toJsonValue) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),
  ];
}
