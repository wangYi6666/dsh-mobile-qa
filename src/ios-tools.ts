import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools';
import { isAbortError, toToolError } from './errors.js';
import type { IosWdaClient } from './ios-wda.js';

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

export function createIosTools(service: IosWdaClient) {
  return [
    defineTool({
      name: 'ios_wda_status',
      description: 'Read the WebDriverAgent /status endpoint for an iOS device or simulator. WDA must be running and its HTTP port reachable from this host.',
      parameters: {},
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            status: { type: 'json' },
          },
        },
        render: renderResult,
      },
      async execute(_args, exec) {
        try {
          return { ok: true, status: toJsonValue(await service.status(exec.signal)) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'ios_wda_screenshot',
      description: 'Capture a screenshot through the active WebDriverAgent session and save it under dataDir/evidence/ios.',
      parameters: {},
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            screenshot: { type: 'json' },
          },
        },
        render: renderResult,
      },
      async execute(_args, exec) {
        try {
          return { ok: true, screenshot: toJsonValue(await service.screenshot(exec.signal)) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'ios_wda_tap_text',
      description: 'Find an iOS accessibility element by label/name/value via WebDriverAgent predicate search and click it. Supports exact matching and zero-based index.',
      parameters: {
        text: { type: 'string', required: true, description: 'Accessibility label, name or value to find.' },
        exact: { type: 'boolean', description: 'Require label/name/value equality. Defaults to false.' },
        index: { type: 'integer', description: 'Which matching element to tap, zero-based. Defaults to 0.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            matchedCount: { type: 'number' },
            index: { type: 'number' },
            sessionId: { type: 'string' },
            label: { type: 'string' },
          },
        },
        render: renderResult,
      },
      async execute(args, exec) {
        if (!args.text.trim()) throw new ToolArgsError(['text must not be empty.']);
        if (args.index !== undefined && (!Number.isInteger(args.index) || args.index < 0)) {
          throw new ToolArgsError(['index must be a non-negative integer.']);
        }
        try {
          const result = await service.tapText(args.text, {
            ...(args.exact !== undefined ? { exact: args.exact } : {}),
            ...(args.index !== undefined ? { index: args.index } : {}),
          }, exec.signal);
          return {
            ok: true,
            matchedCount: result.matchedCount,
            index: result.index,
            sessionId: result.sessionId,
            ...(result.label ? { label: result.label } : {}),
          };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),
  ];
}
