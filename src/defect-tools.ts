import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools';
import type { DefectService } from './defects.js';
import { isAbortError, toToolError } from './errors.js';

const STATUS_ENUM = ['candidate', 'confirmed', 'fixed', 'verified', 'closed', 'rejected', 'duplicate'] as const;
const SEVERITY_ENUM = ['P0', 'P1', 'P2', 'P3'] as const;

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

function validateStepIndex(value: number | undefined): void {
  if (value !== undefined && (!Number.isInteger(value) || value < 0)) {
    throw new ToolArgsError(['stepIndex must be a non-negative integer.']);
  }
}

export function createDefectTools(service: DefectService) {
  return [
    defineTool({
      name: 'phone_create_defect',
      description: 'Create a manual defect record with lifecycle status, severity, expected/actual results, steps and evidence. Duplicate fingerprints are detected unless allowDuplicate=true.',
      parameters: {
        title: { type: 'string', required: true, description: 'Defect title.' },
        description: { type: 'string', description: 'Optional defect description.' },
        severity: { type: 'string', enum: SEVERITY_ENUM, description: 'P0..P3, defaults to P2.' },
        status: { type: 'string', enum: STATUS_ENUM, description: 'Lifecycle status, defaults to candidate.' },
        caseId: { type: 'string', description: 'Linked test case id.' },
        caseName: { type: 'string', description: 'Linked test case name.' },
        runId: { type: 'string', description: 'Linked run id.' },
        stepIndex: { type: 'integer', description: 'Linked zero-based step index.' },
        serial: { type: 'string', description: 'Device serial.' },
        expected: { type: 'string', description: 'Expected result.' },
        actual: { type: 'string', description: 'Actual result.' },
        steps: { type: 'string', description: 'Reproduction steps.' },
        evidence: { type: 'array', items: { type: 'string' }, description: 'Evidence file paths.' },
        analysis: { type: 'string', description: 'Initial analysis.' },
        allowDuplicate: { type: 'boolean', description: 'Allow creation even if the fingerprint exists.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            defect: { type: 'json' },
            duplicate: { type: 'boolean' },
            message: { type: 'string' },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        if (!args.title.trim()) throw new ToolArgsError(['title must not be empty.']);
        validateStepIndex(args.stepIndex);
        try {
          const result = await service.create({
            title: args.title,
            ...(args.description !== undefined ? { description: args.description } : {}),
            ...(args.severity !== undefined ? { severity: args.severity } : {}),
            ...(args.status !== undefined ? { status: args.status } : {}),
            ...(args.caseId !== undefined ? { caseId: args.caseId } : {}),
            ...(args.caseName !== undefined ? { caseName: args.caseName } : {}),
            ...(args.runId !== undefined ? { runId: args.runId } : {}),
            ...(args.stepIndex !== undefined ? { stepIndex: args.stepIndex } : {}),
            ...(args.serial !== undefined ? { serial: args.serial } : {}),
            ...(args.expected !== undefined ? { expected: args.expected } : {}),
            ...(args.actual !== undefined ? { actual: args.actual } : {}),
            ...(args.steps !== undefined ? { steps: args.steps } : {}),
            ...(args.evidence !== undefined ? { evidence: args.evidence } : {}),
            ...(args.analysis !== undefined ? { analysis: args.analysis } : {}),
            ...(args.allowDuplicate !== undefined ? { allowDuplicate: args.allowDuplicate } : {}),
          });
          return {
            ok: true,
            defect: toJsonValue(result.defect),
            duplicate: result.duplicate,
            message: result.message,
          };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_create_defect_from_run',
      description: 'Create a defect from a failed step of a persisted test run. It links the run, case, expected/actual results, reproduction steps and failure evidence.',
      parameters: {
        runId: { type: 'string', required: true, description: 'Failed run id.' },
        stepIndex: { type: 'integer', description: 'Zero-based failed step index. Defaults to the first failed step.' },
        title: { type: 'string', description: 'Optional custom defect title.' },
        description: { type: 'string', description: 'Optional custom description.' },
        severity: { type: 'string', enum: SEVERITY_ENUM, description: 'Optional severity override.' },
        status: { type: 'string', enum: STATUS_ENUM, description: 'Initial lifecycle status. Defaults to candidate.' },
        allowDuplicate: { type: 'boolean', description: 'Allow creation even if the fingerprint exists.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            defect: { type: 'json' },
            duplicate: { type: 'boolean' },
            message: { type: 'string' },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        const runId = args.runId.trim();
        if (!runId) throw new ToolArgsError(['runId must not be empty.']);
        validateStepIndex(args.stepIndex);
        try {
          const result = await service.createFromRun({
            runId,
            ...(args.stepIndex !== undefined ? { stepIndex: args.stepIndex } : {}),
            ...(args.title !== undefined ? { title: args.title } : {}),
            ...(args.description !== undefined ? { description: args.description } : {}),
            ...(args.severity !== undefined ? { severity: args.severity } : {}),
            ...(args.status !== undefined ? { status: args.status } : {}),
            ...(args.allowDuplicate !== undefined ? { allowDuplicate: args.allowDuplicate } : {}),
          });
          return {
            ok: true,
            defect: toJsonValue(result.defect),
            duplicate: result.duplicate,
            message: result.message,
          };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_list_defects',
      description: 'List persisted defects, optionally filtered by status, severity or case id.',
      parameters: {
        status: { type: 'string', enum: STATUS_ENUM, description: 'Optional status filter.' },
        severity: { type: 'string', enum: SEVERITY_ENUM, description: 'Optional severity filter.' },
        caseId: { type: 'string', description: 'Optional case id filter.' },
        limit: { type: 'integer', description: 'Maximum defects to return, 1..500. Defaults to 100.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            count: { type: 'number' },
            defects: { type: 'array', items: { type: 'json' } },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        if (args.limit !== undefined && (!Number.isInteger(args.limit) || args.limit < 1 || args.limit > 500)) {
          throw new ToolArgsError(['limit must be an integer between 1 and 500.']);
        }
        try {
          const defects = await service.list({
            ...(args.status !== undefined ? { status: args.status } : {}),
            ...(args.severity !== undefined ? { severity: args.severity } : {}),
            ...(args.caseId !== undefined ? { caseId: args.caseId } : {}),
            ...(args.limit !== undefined ? { limit: args.limit } : {}),
          });
          return { ok: true, count: defects.length, defects: defects.map(toJsonValue) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_get_defect',
      description: 'Get a persisted defect by id.',
      parameters: {
        defectId: { type: 'string', required: true, description: 'Defect id, for example BUG-0001.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            defect: { type: 'json' },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        const defectId = args.defectId.trim();
        if (!defectId) throw new ToolArgsError(['defectId must not be empty.']);
        try {
          const defect = await service.get(defectId);
          if (!defect) {
            return {
              ok: false,
              error: { code: 'DEFECT_NOT_FOUND', message: `No defect with id "${defectId}" was found.` },
            };
          }
          return { ok: true, defect: toJsonValue(defect) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'phone_update_defect',
      description: 'Update a defect title, description, severity, lifecycle status, expected/actual results, steps, evidence or analysis.',
      parameters: {
        defectId: { type: 'string', required: true, description: 'Defect id, for example BUG-0001.' },
        title: { type: 'string', description: 'New title.' },
        description: { type: 'string', description: 'New description.' },
        severity: { type: 'string', enum: SEVERITY_ENUM, description: 'New severity.' },
        status: { type: 'string', enum: STATUS_ENUM, description: 'New lifecycle status.' },
        expected: { type: 'string', description: 'New expected result.' },
        actual: { type: 'string', description: 'New actual result.' },
        steps: { type: 'string', description: 'New reproduction steps.' },
        evidence: { type: 'array', items: { type: 'string' }, description: 'Replacement evidence paths.' },
        analysis: { type: 'string', description: 'New analysis.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            defect: { type: 'json' },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        const defectId = args.defectId.trim();
        if (!defectId) throw new ToolArgsError(['defectId must not be empty.']);
        try {
          const defect = await service.update({
            id: defectId,
            ...(args.title !== undefined ? { title: args.title } : {}),
            ...(args.description !== undefined ? { description: args.description } : {}),
            ...(args.severity !== undefined ? { severity: args.severity } : {}),
            ...(args.status !== undefined ? { status: args.status } : {}),
            ...(args.expected !== undefined ? { expected: args.expected } : {}),
            ...(args.actual !== undefined ? { actual: args.actual } : {}),
            ...(args.steps !== undefined ? { steps: args.steps } : {}),
            ...(args.evidence !== undefined ? { evidence: args.evidence } : {}),
            ...(args.analysis !== undefined ? { analysis: args.analysis } : {}),
          });
          return { ok: true, defect: toJsonValue(defect) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),
  ];
}
