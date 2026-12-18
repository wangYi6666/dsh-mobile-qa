import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools';
import { isAbortError, toToolError } from './errors.js';
import type { RequirementService } from './requirements.js';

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

export function createRequirementTools(service: RequirementService) {
  return [
    defineTool({
      name: 'phone_import_requirements',
      description: 'Import requirements from a YAML, JSON, Markdown or text file into the local requirement registry. Markdown headings such as "## REQ-001 登录" are recognized.',
      parameters: {
        filePath: { type: 'string', required: true, description: 'Absolute path or path relative to requirementsDir.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            filePath: { type: 'string' },
            imported: { type: 'number' },
            created: { type: 'number' },
            updated: { type: 'number' },
            requirements: { type: 'array', items: { type: 'json' } },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        if (!args.filePath.trim()) throw new ToolArgsError(['filePath must not be empty.']);
        try {
          const result = await service.importFile(args.filePath);
          return {
            ok: true,
            filePath: result.filePath,
            imported: result.imported,
            created: result.created,
            updated: result.updated,
            requirements: result.requirements.map(toJsonValue),
          };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_list_requirements',
      description: 'List imported requirements sorted by requirement id.',
      parameters: {
        limit: { type: 'integer', description: 'Maximum requirements to return, 1..500. Defaults to 200.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            count: { type: 'number' },
            requirements: { type: 'array', items: { type: 'json' } },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        if (args.limit !== undefined && (!Number.isInteger(args.limit) || args.limit < 1 || args.limit > 500)) {
          throw new ToolArgsError(['limit must be an integer between 1 and 500.']);
        }
        try {
          const requirements = await service.list(args.limit);
          return { ok: true, count: requirements.length, requirements: requirements.map(toJsonValue) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_get_requirement',
      description: 'Get one requirement and its acceptance criteria by id.',
      parameters: {
        requirementId: { type: 'string', required: true, description: 'Requirement id, for example REQ-LOGIN-001.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            requirement: { type: 'json' },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        const requirementId = args.requirementId.trim();
        if (!requirementId) throw new ToolArgsError(['requirementId must not be empty.']);
        try {
          const requirement = await service.get(requirementId);
          if (!requirement) {
            return {
              ok: false,
              error: { code: 'REQUIREMENT_NOT_FOUND', message: `No requirement with id "${requirementId}" was found.` },
            };
          }
          return { ok: true, requirement: toJsonValue(requirement) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),
  ];
}
