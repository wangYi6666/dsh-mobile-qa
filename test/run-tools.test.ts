import { describe, expect, it } from 'vitest';
import type { RunDetails, RunRecord } from '../src/store.js';
import { createRunTools, type RunToolApi } from '../src/run-tools.js';

const runRecord: RunRecord = {
  id: 'run-1',
  caseId: 'TC-1',
  caseName: 'demo',
  status: 'running',
  startedAt: '2026-12-18T00:00:00.000Z',
  totalSteps: 1,
  executedSteps: 0,
  passedSteps: 0,
  failedSteps: 0,
};

const runDetails: RunDetails = {
  ...runRecord,
  status: 'passed',
  endedAt: '2026-12-18T00:00:01.000Z',
  executedSteps: 1,
  passedSteps: 1,
  steps: [],
  evidence: [],
};

function makeFakeService(overrides: Partial<RunToolApi> = {}): RunToolApi {
  return {
    async validateCase(casePath) {
      return { casePath, id: 'TC-1', name: 'demo', stepCount: 1 };
    },
    async runCase() {
      return runDetails;
    },
    async startCase() {
      return runRecord;
    },
    async getRun(runId) {
      return runId === 'run-1' ? runDetails : null;
    },
    async listRuns() {
      return [runDetails];
    },
    async cancelRun(runId) {
      return { ok: true, runId, active: true, message: 'Cancellation requested.' };
    },
    ...overrides,
  };
}

function toolByName(tools: ReturnType<typeof createRunTools>, name: string) {
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) throw new Error(`Missing tool ${name}`);
  return tool;
}

function execContext() {
  return { signal: new AbortController().signal } as never;
}

describe('run tools', () => {
  it('validates a YAML case and returns its summary', async () => {
    const tools = createRunTools(makeFakeService());
    const result = await (toolByName(tools, 'phone_validate_case') as { execute: Function }).execute(
      { casePath: 'cases/demo.yaml' },
      execContext(),
    );

    expect(result).toMatchObject({ ok: true, casePath: 'cases/demo.yaml' });
    expect(result.case).toMatchObject({ id: 'TC-1', stepCount: 1 });
  });

  it('runs a case and reports the test result', async () => {
    const tools = createRunTools(makeFakeService());
    const result = await (toolByName(tools, 'phone_run_case') as { execute: Function }).execute(
      { casePath: 'cases/demo.yaml' },
      execContext(),
    );

    expect(result).toMatchObject({ ok: true, status: 'passed', testPassed: true });
    expect(result.run).toMatchObject({ id: 'run-1', status: 'passed' });
  });

  it('reports a missing run', async () => {
    const tools = createRunTools(makeFakeService());
    const result = await (toolByName(tools, 'phone_get_run_status') as { execute: Function }).execute(
      { runId: 'missing' },
      execContext(),
    );

    expect(result).toMatchObject({ ok: false });
    expect(result.error.code).toBe('RUN_NOT_FOUND');
  });

  it('validates list limits and requests cancellation', async () => {
    const tools = createRunTools(makeFakeService());
    const listTool = toolByName(tools, 'phone_list_runs') as { execute: Function };
    await expect(listTool.execute({ limit: 0 }, execContext())).rejects.toThrow(/limit/);

    const result = await (toolByName(tools, 'phone_cancel_run') as { execute: Function }).execute(
      { runId: 'run-1' },
      execContext(),
    );
    expect(result).toMatchObject({ ok: true, active: true });
  });
});
