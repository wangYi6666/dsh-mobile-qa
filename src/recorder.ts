import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { stringify } from 'yaml';
import {
  caseSummary,
  resolveCasePath,
  testCaseSchema,
  type CaseStep,
  type TestCase,
} from './cases.js';
import { PluginError, truncate } from './errors.js';

export interface StepRecorder {
  isRecording(): boolean;
  record(step: CaseStep): void;
}

export interface DraftStartInput {
  id?: string;
  name: string;
  description?: string;
  module?: string;
  requirementIds?: string[];
  priority?: TestCase['priority'];
  type?: TestCase['type'];
  tags?: string[];
  preconditions?: string[];
}

export interface DraftFinishInput {
  casePath?: string;
  overwrite?: boolean;
  allowNoAssertions?: boolean;
}

export interface DraftStatus {
  active: boolean;
  draftId?: string;
  caseId?: string;
  name?: string;
  stepCount?: number;
  assertionCount?: number;
  startedAt?: string;
}

export interface DraftFinishResult {
  casePath: string;
  case: Record<string, unknown>;
  warnings: string[];
}

interface ActiveDraft {
  draftId: string;
  caseId: string;
  name: string;
  description?: string;
  module?: string;
  requirementIds: string[];
  priority: TestCase['priority'];
  type: TestCase['type'];
  tags: string[];
  preconditions: string[];
  startedAt: string;
  steps: CaseStep[];
  stepLimitReached: boolean;
}

const MAX_DRAFT_STEPS = 500;

function assertionCount(steps: CaseStep[]): number {
  return steps.filter((step) => step.action === 'assertText' || step.action === 'assertApp').length;
}

export class CaseRecorder implements StepRecorder {
  private active: ActiveDraft | null = null;

  constructor(private readonly casesDir: string) {}

  isRecording(): boolean {
    return this.active !== null;
  }

  status(): DraftStatus {
    if (!this.active) return { active: false };
    return {
      active: true,
      draftId: this.active.draftId,
      caseId: this.active.caseId,
      name: this.active.name,
      stepCount: this.active.steps.length,
      assertionCount: assertionCount(this.active.steps),
      startedAt: this.active.startedAt,
    };
  }

  start(input: DraftStartInput): DraftStatus {
    if (this.active) {
      throw new PluginError(
        'DRAFT_ALREADY_ACTIVE',
        `A case draft is already active: ${this.active.draftId} (${this.active.caseId}). Finish or cancel it first.`,
      );
    }
    const name = input.name.trim();
    if (!name) throw new PluginError('DRAFT_NAME_REQUIRED', 'Draft name must not be empty.');

    const caseId = (input.id?.trim() || `TC-GEN-${Date.now()}`).trim();
    if (!/^[A-Za-z0-9._-]+$/.test(caseId)) {
      throw new PluginError('DRAFT_ID_INVALID', 'Case id may only contain letters, numbers, dot, underscore and hyphen.');
    }
    if (caseId.length > 120) throw new PluginError('DRAFT_ID_INVALID', 'Case id must be at most 120 characters.');

    this.active = {
      draftId: `draft-${randomUUID().slice(0, 8)}`,
      caseId,
      name,
      ...(input.description ? { description: input.description } : {}),
      ...(input.module ? { module: input.module } : {}),
      requirementIds: input.requirementIds ?? [],
      priority: input.priority ?? 'P2',
      type: input.type ?? 'functional',
      tags: input.tags ?? [],
      preconditions: input.preconditions ?? [],
      startedAt: new Date().toISOString(),
      steps: [],
      stepLimitReached: false,
    };
    return this.status();
  }

  record(step: CaseStep): void {
    if (!this.active) return;
    if (this.active.steps.length >= MAX_DRAFT_STEPS) {
      this.active.stepLimitReached = true;
      return;
    }
    this.active.steps.push(step);
  }

  cancel(): DraftStatus {
    if (!this.active) throw new PluginError('DRAFT_NOT_ACTIVE', 'No case draft is currently active.');
    this.active = null;
    return { active: false };
  }

  async finish(options: DraftFinishInput = {}): Promise<DraftFinishResult> {
    const draft = this.active;
    if (!draft) throw new PluginError('DRAFT_NOT_ACTIVE', 'No case draft is currently active.');
    if (draft.steps.length === 0) {
      throw new PluginError('DRAFT_EMPTY', 'The draft contains no recorded actions.');
    }

    const assertions = assertionCount(draft.steps);
    const warnings: string[] = [];
    if (assertions === 0) {
      if (!options.allowNoAssertions) {
        throw new PluginError(
          'DRAFT_NO_ASSERTIONS',
          'The draft has no assertions. Use phone_assert_text or phone_assert_app (or pass allowNoAssertions=true explicitly).',
        );
      }
      warnings.push('The draft has no assertions; the generated case may not verify expected results.');
    }
    if (draft.stepLimitReached) {
      warnings.push(`Recording reached the ${MAX_DRAFT_STEPS}-step limit; later actions were not recorded.`);
    }

    let validated: TestCase;
    try {
      validated = testCaseSchema.parse({
        id: draft.caseId,
        name: draft.name,
        ...(draft.description ? { description: draft.description } : {}),
        ...(draft.module ? { module: draft.module } : {}),
        requirementIds: draft.requirementIds,
        priority: draft.priority,
        type: draft.type,
        source: 'recorder',
        tags: draft.tags,
        variables: {},
        preconditions: draft.preconditions,
        steps: draft.steps,
      });
    } catch (error) {
      const issues = Array.isArray((error as { issues?: unknown[] }).issues)
        ? (error as { issues: Array<{ path: Array<string | number>; message: string }> }).issues
            .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
            .join('\n')
        : (error as Error).message;
      throw new PluginError('CASE_VALIDATION_FAILED', 'Recorded draft is not a valid test case.', truncate(issues, 4000));
    }

    const casePath = options.casePath?.trim()
      ? resolveCasePath(options.casePath, this.casesDir)
      : path.join(this.casesDir, `${draft.caseId}.yaml`);

    const header = [
      '# Generated by dsh-mobile-qa from a recorded exploration.',
      `# Draft: ${draft.draftId}`,
      '',
    ].join('\n');
    const content = header + stringify(validated, { lineWidth: 0 });

    try {
      await mkdir(path.dirname(casePath), { recursive: true });
      await writeFile(casePath, content, {
        encoding: 'utf8',
        flag: options.overwrite ? 'w' : 'wx',
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        throw new PluginError(
          'CASE_ALREADY_EXISTS',
          `Test case already exists at ${casePath}. Pass overwrite=true to replace it.`,
        );
      }
      throw new PluginError('CASE_WRITE_FAILED', `Failed to write generated test case: ${casePath}`, (error as Error).message);
    }

    this.active = null;
    return {
      casePath,
      case: caseSummary(validated) as unknown as Record<string, unknown>,
      warnings,
    };
  }
}


