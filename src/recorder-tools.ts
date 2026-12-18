import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools';
import { isAbortError, toToolError } from './errors.js';
import type {
  DraftFinishInput,
  DraftFinishResult,
  DraftStartInput,
  DraftStatus,
} from './recorder.js';

export interface CaseRecorderApi {
  start(input: DraftStartInput): DraftStatus;
  status(): DraftStatus;
  finish(options?: DraftFinishInput): Promise<DraftFinishResult>;
  cancel(): DraftStatus;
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

const draftOutput = {
  ...baseOutput,
  draftId: { type: 'string' },
  caseId: { type: 'string' },
  name: { type: 'string' },
  stepCount: { type: 'number' },
  assertionCount: { type: 'number' },
  startedAt: { type: 'string' },
  active: { type: 'boolean' },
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

export function createRecorderTools(recorder: CaseRecorderApi) {
  return [
    defineTool({
      name: 'phone_case_draft_start',
      description: 'Start recording an exploratory phone session as a YAML test case. While the draft is active, successful phone actions (startApp, tap, tapText, swipe, inputText, keyEvent, wait, assertText, assertApp) are appended automatically.',
      parameters: {
        id: { type: 'string', description: 'Case id. Generated when omitted.' },
        name: { type: 'string', required: true, description: 'Human-readable case name.' },
        description: { type: 'string', description: 'Optional case description.' },
        module: { type: 'string', description: 'Optional module name for reports.' },
        requirementIds: { type: 'array', items: { type: 'string' }, description: 'Optional linked requirement ids.' },
        priority: { type: 'string', enum: ['P0', 'P1', 'P2', 'P3'], description: 'Case priority, defaults to P2.' },
        type: {
          type: 'string',
          enum: ['functional', 'smoke', 'regression', 'ui', 'boundary', 'negative', 'performance'],
          description: 'Case type, defaults to functional.',
        },
        tags: { type: 'array', items: { type: 'string' }, description: 'Optional tags.' },
        preconditions: { type: 'array', items: { type: 'string' }, description: 'Optional preconditions.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: draftOutput,
        },
        render: renderResult,
      },
      async execute(args) {
        if (!args.name.trim()) throw new ToolArgsError(['name must not be empty.']);
        if (args.id !== undefined && !/^[A-Za-z0-9._-]+$/.test(args.id.trim())) {
          throw new ToolArgsError(['id may only contain letters, numbers, dot, underscore and hyphen.']);
        }
        try {
          const status = recorder.start({
            ...(args.id ? { id: args.id } : {}),
            name: args.name,
            ...(args.description ? { description: args.description } : {}),
            ...(args.module ? { module: args.module } : {}),
            ...(args.requirementIds ? { requirementIds: args.requirementIds } : {}),
            priority: args.priority as DraftStartInput['priority'],
            type: args.type as DraftStartInput['type'],
            ...(args.tags ? { tags: args.tags } : {}),
            ...(args.preconditions ? { preconditions: args.preconditions } : {}),
          });
          return { ok: true, ...status };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_case_draft_status',
      description: 'Show whether a case recording draft is active and how many steps/assertions it contains.',
      parameters: {},
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: draftOutput,
        },
        render: renderResult,
      },
      async execute() {
        try {
          return { ok: true, ...recorder.status() };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_case_draft_finish',
      description: 'Validate the recorded draft and write it as a YAML test case under casesDir. Requires at least one assertion unless allowNoAssertions=true.',
      parameters: {
        casePath: { type: 'string', description: 'Optional path relative to casesDir or absolute path. Defaults to <caseId>.yaml.' },
        overwrite: { type: 'boolean', description: 'Overwrite an existing YAML file. Defaults to false.' },
        allowNoAssertions: { type: 'boolean', description: 'Allow saving a draft with no assertText/assertApp steps. Defaults to false.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            casePath: { type: 'string' },
            case: { type: 'json' },
            warnings: { type: 'array', items: { type: 'string' } },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        try {
          const result = await recorder.finish({
            ...(args.casePath ? { casePath: args.casePath } : {}),
            ...(args.overwrite !== undefined ? { overwrite: args.overwrite } : {}),
            ...(args.allowNoAssertions !== undefined ? { allowNoAssertions: args.allowNoAssertions } : {}),
          });
          return {
            ok: true,
            casePath: result.casePath,
            case: toJsonValue(result.case),
            warnings: result.warnings,
          };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_case_draft_cancel',
      description: 'Discard the active case recording draft without writing a file.',
      parameters: {},
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            active: { type: 'boolean' },
          },
        },
        render: renderResult,
      },
      async execute() {
        try {
          recorder.cancel();
          return { ok: true, active: false };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),
  ];
}
