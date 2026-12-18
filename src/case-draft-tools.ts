import { defineTool } from '@deepseek-ai/dsh-tools';
import type { CaseDraftService } from './case-drafts.js';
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

export function createCaseDraftTools(service: CaseDraftService) {
  return [
    defineTool({
      name: 'phone_generate_case_drafts',
      description: 'Generate editable YAML test case skeletons for uncovered requirements. Drafts contain placeholder steps/assertions and must be completed by AI or a tester before execution.',
      parameters: {
        requirementIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional requirement ids to target. Omit to target imported requirements that have no linked non-draft test case.',
        },
        overwrite: {
          type: 'boolean',
          description: 'Overwrite existing generated draft files for the same requirement id. Non-draft cases are never overwritten. Defaults to false.',
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            created: { type: 'array', items: { type: 'json' } },
            skipped: { type: 'array', items: { type: 'json' } },
            warnings: { type: 'array', items: { type: 'string' } },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        try {
          const result = await service.generate({
            ...(args.requirementIds !== undefined ? { requirementIds: args.requirementIds } : {}),
            ...(args.overwrite !== undefined ? { overwrite: args.overwrite } : {}),
          });
          return {
            ok: true,
            created: result.created.map(toJsonValue),
            skipped: result.skipped.map(toJsonValue),
            warnings: result.warnings,
          };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),
  ];
}
