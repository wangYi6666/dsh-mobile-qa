import os from 'node:os';
import path from 'node:path';
import { mkdtempSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RunStore } from '../src/store.js';

function tempStorePath() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-store-'));
  return path.join(dir, 'state', 'runs.sqlite');
}

describe('RunStore', () => {
  it('persists runs, steps, evidence and can reopen the database', async () => {
    const dbPath = tempStorePath();
    const store = await RunStore.open(dbPath);

    const run = await store.createRun({
      caseId: 'TC-1',
      caseName: 'demo case',
      casePath: 'cases/demo.yaml',
      serial: 'device-1',
      totalSteps: 2,
      metadata: { priority: 'P2' },
    });
    expect(run.status).toBe('running');

    const step = await store.addStepResult({
      runId: run.id,
      stepIndex: 0,
      action: 'tapText',
      description: 'Tap 7',
      status: 'passed',
      startedAt: '2026-12-18T00:00:00.000Z',
      endedAt: '2026-12-18T00:00:01.000Z',
      durationMs: 1000,
      message: 'Tapped',
      details: { matchedCount: 1 },
      evidence: [{ kind: 'ui', path: 'D:/data/ui.xml' }],
    });
    expect(step.evidence).toHaveLength(1);
    expect(step.evidence[0]?.kind).toBe('ui');

    await store.addStepResult({
      runId: run.id,
      stepIndex: 1,
      action: 'assertText',
      status: 'failed',
      startedAt: '2026-12-18T00:00:01.000Z',
      endedAt: '2026-12-18T00:00:02.000Z',
      durationMs: 1000,
      message: 'not found',
      details: { error: { code: 'TEXT_NOT_FOUND', message: 'missing' } },
      evidence: [{ kind: 'failure-screenshot', path: 'D:/data/fail.png' }],
    });

    await store.addEvidence(run.id, null, 'final-screenshot', 'D:/data/final.png');
    await store.finishRun({
      runId: run.id,
      status: 'failed',
      endedAt: '2026-12-18T00:00:03.000Z',
      error: { code: 'TEXT_NOT_FOUND', message: 'missing' },
    });

    const details = await store.getRun(run.id);
    expect(details).not.toBeNull();
    expect(details?.status).toBe('failed');
    expect(details?.executedSteps).toBe(2);
    expect(details?.passedSteps).toBe(1);
    expect(details?.failedSteps).toBe(1);
    expect(details?.steps).toHaveLength(2);
    expect(details?.steps[0]?.details).toEqual({ matchedCount: 1 });
    expect(details?.steps[1]?.status).toBe('failed');
    expect(details?.evidence).toHaveLength(3);
    expect(details?.error?.code).toBe('TEXT_NOT_FOUND');

    const listed = await store.listRuns(10);
    expect(listed).toHaveLength(1);
    expect(listed[0]?.id).toBe(run.id);

    const reopened = await RunStore.open(dbPath);
    const reopenedDetails = await reopened.getRun(run.id);
    expect(reopenedDetails?.caseId).toBe('TC-1');
    expect(reopenedDetails?.steps).toHaveLength(2);
    expect(reopenedDetails?.evidence).toHaveLength(3);
  });

  it('marks previously running runs as interrupted on reopen', async () => {
    const dbPath = tempStorePath();
    const store = await RunStore.open(dbPath);
    const run = await store.createRun({
      caseId: 'TC-2',
      caseName: 'interrupted case',
      totalSteps: 1,
    });

    const reopened = await RunStore.open(dbPath);
    const details = await reopened.getRun(run.id);
    expect(details?.status).toBe('interrupted');
    expect(details?.error?.code).toBe('RUN_INTERRUPTED');
  });

  it('limits the list length', async () => {
    const store = await RunStore.open(tempStorePath());
    for (let index = 0; index < 5; index += 1) {
      await store.createRun({ caseId: `TC-${index}`, caseName: `case ${index}`, totalSteps: 1 });
    }
    const runs = await store.listRuns(2);
    expect(runs).toHaveLength(2);
  });
});
