import {
  caseExpectedResults,
  formatCaseSteps,
  loadCaseFile,
  type TestCase,
} from './cases.js';
import { PluginError } from './errors.js';
import type {
  CreateDefectInput,
  DefectFilter,
  DefectRecord,
  DefectSeverity,
  DefectStatus,
  RunDetails,
  RunStore,
  UpdateDefectInput,
} from './store.js';

export const DEFECT_STATUSES: DefectStatus[] = [
  'candidate',
  'confirmed',
  'fixed',
  'verified',
  'closed',
  'rejected',
  'duplicate',
];
export const DEFECT_SEVERITIES: DefectSeverity[] = ['P0', 'P1', 'P2', 'P3'];

export interface DefectRunApi {
  getStore(): Promise<RunStore>;
  getRun(runId: string): Promise<RunDetails | null>;
}

export interface CreateDefectRequest {
  title: string;
  description?: string;
  severity?: DefectSeverity;
  status?: DefectStatus;
  caseId?: string;
  caseName?: string;
  runId?: string;
  stepIndex?: number;
  serial?: string;
  expected?: string;
  actual?: string;
  steps?: string;
  evidence?: string[];
  analysis?: string;
  source?: string;
  allowDuplicate?: boolean;
}

export interface CreateDefectFromRunRequest {
  runId: string;
  stepIndex?: number;
  title?: string;
  description?: string;
  severity?: DefectSeverity;
  status?: DefectStatus;
  allowDuplicate?: boolean;
}

export interface CreateDefectResult {
  defect: DefectRecord;
  duplicate: boolean;
  message: string;
}

export interface ListDefectsFilter {
  status?: DefectStatus;
  severity?: DefectSeverity;
  caseId?: string;
  limit?: number;
}

function normalizeFingerprintPart(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, ' ').slice(0, 500);
}

function severityFrom(value: string | undefined): DefectSeverity {
  if (value && (DEFECT_SEVERITIES as string[]).includes(value)) return value as DefectSeverity;
  return 'P2';
}

function validateStatus(status: string | undefined): DefectStatus {
  if (!status) return 'candidate';
  if (!(DEFECT_STATUSES as string[]).includes(status)) {
    throw new PluginError('DEFECT_STATUS_INVALID', `Unsupported defect status: ${status}.`);
  }
  return status as DefectStatus;
}

function validateSeverity(severity: string | undefined): DefectSeverity {
  if (!severity) return 'P2';
  if (!(DEFECT_SEVERITIES as string[]).includes(severity)) {
    throw new PluginError('DEFECT_SEVERITY_INVALID', `Unsupported defect severity: ${severity}.`);
  }
  return severity as DefectSeverity;
}

export class DefectService {
  constructor(private readonly runApi: DefectRunApi) {}

  private async createWithDuplicateCheck(
    input: CreateDefectInput,
    allowDuplicate: boolean,
  ): Promise<CreateDefectResult> {
    const store = await this.runApi.getStore();
    if (!allowDuplicate) {
      const existing = await store.findDefectByFingerprint(input.fingerprint);
      if (existing) {
        return {
          defect: existing,
          duplicate: true,
          message: `A defect with the same fingerprint already exists: ${existing.id}.`,
        };
      }
    }
    const defect = await store.createDefect(input);
    return {
      defect,
      duplicate: false,
      message: `Defect created: ${defect.id}.`,
    };
  }

  async create(input: CreateDefectRequest): Promise<CreateDefectResult> {
    const title = input.title.trim();
    if (!title) throw new PluginError('DEFECT_TITLE_REQUIRED', 'Defect title must not be empty.');
    const severity = validateSeverity(input.severity);
    const status = validateStatus(input.status);
    const fingerprint =
      `manual|${input.caseId ?? ''}|${input.stepIndex ?? ''}|${normalizeFingerprintPart(title)}`;
    return await this.createWithDuplicateCheck(
      {
        title,
        ...(input.description ? { description: input.description } : {}),
        severity,
        status,
        ...(input.caseId ? { caseId: input.caseId } : {}),
        ...(input.caseName ? { caseName: input.caseName } : {}),
        ...(input.runId ? { runId: input.runId } : {}),
        ...(input.stepIndex !== undefined ? { stepIndex: input.stepIndex } : {}),
        ...(input.serial ? { serial: input.serial } : {}),
        ...(input.expected ? { expected: input.expected } : {}),
        ...(input.actual ? { actual: input.actual } : {}),
        ...(input.steps ? { steps: input.steps } : {}),
        evidence: input.evidence ?? [],
        ...(input.analysis ? { analysis: input.analysis } : {}),
        source: input.source ?? 'manual',
        fingerprint,
      },
      input.allowDuplicate ?? false,
    );
  }

  async createFromRun(input: CreateDefectFromRunRequest): Promise<CreateDefectResult> {
    const run = await this.runApi.getRun(input.runId);
    if (!run) throw new PluginError('RUN_NOT_FOUND', `No test run with id "${input.runId}" was found.`);

    const failedSteps = run.steps.filter((step) => step.status === 'failed');
    if (failedSteps.length === 0) {
      throw new PluginError('RUN_HAS_NO_FAILED_STEP', `Run ${run.id} has no failed step to convert to a defect.`);
    }
    let failedStep = failedSteps[0];
    if (input.stepIndex !== undefined) {
      const found = failedSteps.find((step) => step.stepIndex === input.stepIndex);
      if (!found) {
        throw new PluginError(
          'FAILED_STEP_NOT_FOUND',
          `Run ${run.id} has no failed step at index ${input.stepIndex}.`,
        );
      }
      failedStep = found;
    }
    if (!failedStep) throw new PluginError('RUN_HAS_NO_FAILED_STEP', `Run ${run.id} has no failed step.`);

    let testCase: TestCase | undefined;
    if (run.casePath) {
      try {
        testCase = await loadCaseFile(run.casePath);
      } catch {
        testCase = undefined;
      }
    }

    const severity = input.severity
      ? validateSeverity(input.severity)
      : severityFrom(
          testCase?.priority ??
            (typeof run.metadata?.priority === 'string' ? run.metadata.priority : undefined),
        );
    const status = validateStatus(input.status);
    const expected = testCase ? caseExpectedResults(testCase) : '';
    const steps = testCase
      ? formatCaseSteps(testCase.steps.slice(0, failedStep.stepIndex + 1))
      : `${failedStep.stepIndex + 1}. ${failedStep.description ?? failedStep.action}`;
    const evidence = [
      ...failedStep.evidence.map((entry) => entry.path),
      ...run.evidence
        .filter((entry) => entry.kind.startsWith('failure-'))
        .map((entry) => entry.path),
    ];
    const fingerprint =
      `run|${run.caseId}|${failedStep.stepIndex}|${failedStep.action}|${normalizeFingerprintPart(failedStep.message ?? '')}`;
    const title = input.title?.trim() || `${run.caseName} 在「${failedStep.description ?? failedStep.action}」步骤失败`;

    return await this.createWithDuplicateCheck(
      {
        title,
        ...(input.description
          ? { description: input.description }
          : { description: `由运行 ${run.id} 的失败步骤自动生成。` }),
        severity,
        status,
        caseId: run.caseId,
        caseName: run.caseName,
        runId: run.id,
        stepIndex: failedStep.stepIndex,
        ...(run.serial ? { serial: run.serial } : {}),
        ...(expected ? { expected } : {}),
        actual: failedStep.message ?? '步骤失败，未提供错误信息',
        steps,
        evidence: [...new Set(evidence)],
        analysis: '由自动化失败步骤生成，需人工复现确认根因和严重等级。',
        source: 'run',
        fingerprint,
      },
      input.allowDuplicate ?? false,
    );
  }

  async list(filter: ListDefectsFilter = {}): Promise<DefectRecord[]> {
    const store = await this.runApi.getStore();
    return await store.listDefects(filter as DefectFilter);
  }

  async get(defectId: string): Promise<DefectRecord | null> {
    const store = await this.runApi.getStore();
    return await store.getDefect(defectId);
  }

  async update(input: UpdateDefectInput): Promise<DefectRecord> {
    if (input.severity !== undefined) validateSeverity(input.severity);
    if (input.status !== undefined) validateStatus(input.status);
    const store = await this.runApi.getStore();
    return await store.updateDefect(input);
  }
}
