import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools';
import { isAbortError, toToolError } from './errors.js';
import type { MultiDeviceRunService } from './multi-device.js';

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

export function createMultiDeviceTools(service: MultiDeviceRunService) {
  return [
    defineTool({
      name: 'phone_run_case_multi',
      description: 'Run one YAML test case on multiple Android device serials concurrently. The same case file is used on every device; per-device runs and errors are returned.',
      parameters: {
        casePath: { type: 'string', required: true, description: 'Absolute path or path relative to casesDir.' },
        serials: {
          type: 'array',
          items: { type: 'string' },
          required: true,
          description: 'Android device serials, up to 8 unique devices.',
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            casePath: { type: 'string' },
            passed: { type: 'number' },
            failed: { type: 'number' },
            allPassed: { type: 'boolean' },
            results: { type: 'array', items: { type: 'json' } },
          },
        },
        render: renderResult,
      },
      async execute(args, exec) {
        if (!args.casePath.trim()) throw new ToolArgsError(['casePath must not be empty.']);
        if (!Array.isArray(args.serials)) throw new ToolArgsError(['serials must be an array.']);
        try {
          const output = await service.runCase(args.casePath, args.serials, { signal: exec.signal });
          return {
            ok: true,
            casePath: output.casePath,
            passed: output.passed,
            failed: output.failed,
            allPassed: output.allPassed,
            results: output.results.map(toJsonValue),
          };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),
  ];
}
