import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools';
import type { GenerateDeliverablesInput, GenerateDeliverablesResult } from './deliverables.js';
import { isAbortError, toToolError } from './errors.js';

export interface DeliverableToolApi {
  generate(input: GenerateDeliverablesInput): Promise<GenerateDeliverablesResult>;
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

export function createDeliverableTools(service: DeliverableToolApi) {
  return [
    defineTool({
      name: 'phone_generate_deliverables',
      description: 'Generate a client delivery package from YAML test cases and persisted runs: test plan, test cases, execution records, defect candidates, summary report, requirement matrix, automation cases, evidence and a ZIP archive.',
      parameters: {
        projectName: { type: 'string', description: 'Project display name for the delivery package. Defaults to AI 真机测试项目.' },
        version: { type: 'string', description: 'Project/test version for the package. Defaults to v1.0.' },
        runIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Specific run ids to include. Omit to use the latest runs selected by limit.',
        },
        limit: { type: 'integer', description: 'When runIds is omitted, include the latest N runs (1..100). Defaults to 10.' },
        includeEvidence: { type: 'boolean', description: 'Copy evidence files into the package. Defaults to true.' },
        outputName: { type: 'string', description: 'Optional output directory/zip base name. A timestamp is appended if it already exists.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            packageDir: { type: 'string' },
            zipPath: { type: 'string' },
            files: { type: 'array', items: { type: 'string' } },
            summary: { type: 'json' },
            warnings: { type: 'array', items: { type: 'string' } },
          },
        },
        render: renderResult,
      },
      timeoutMs: 120000,
      async execute(args) {
        if (args.limit !== undefined && (!Number.isInteger(args.limit) || args.limit < 1 || args.limit > 100)) {
          throw new ToolArgsError(['limit must be an integer between 1 and 100.']);
        }
        try {
          const result = await service.generate({
            ...(args.projectName !== undefined ? { projectName: args.projectName } : {}),
            ...(args.version !== undefined ? { version: args.version } : {}),
            ...(args.runIds !== undefined ? { runIds: args.runIds } : {}),
            ...(args.limit !== undefined ? { limit: args.limit } : {}),
            ...(args.includeEvidence !== undefined ? { includeEvidence: args.includeEvidence } : {}),
            ...(args.outputName !== undefined ? { outputName: args.outputName } : {}),
          });
          return {
            ok: true,
            packageDir: result.packageDir,
            zipPath: result.zipPath,
            files: result.files,
            summary: toJsonValue(result.summary),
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
