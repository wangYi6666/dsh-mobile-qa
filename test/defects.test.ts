import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DefectService } from '../src/defects.js';
import { RunStore } from '../src/store.js';

const failingCase = `
id: TC-FAIL
name: 登录失败示例
module: 登录
priority: P1
type: functional
requirementIds: [REQ-LOGIN]
steps:
  - action: startApp
    packageName: com.example.app
  - action: tapText
    text: 登录
    exact: true
  - action: assertText
    text: 登录成功
    exact: true
`;

async function makeFailingRun(baseDir: string) {
  const casePath = path.join(baseDir, 'failing.yaml');
  writeFileSync(casePath, failingCase);
  const store = await RunStore.open(path.join(baseDir, 'runs.sqlite'));
  const run = await store.createRun({
    caseId: 'TC-FAIL',
    caseName: '登录失败示例',
    casePath,
    serial: 'device-1',
    totalSteps: 3,
    metadata: { priority: 'P1', type: 'functional' },
  });
  await store.addStepResult({
    runId: run.id,
    stepIndex: 0,
    action: 'startApp',
    status: 'passed',
    startedAt: '2026-12-18T00:00:00.000Z',
    endedAt: '2026-12-18T00:00:01.000Z',
    durationMs: 1000,
  });
  await store.addStepResult({
    runId: run.id,
    stepIndex: 2,
    action: 'assertText',
    status: 'failed',
    startedAt: '2026-12-18T00:00:01.000Z',
    endedAt: '2026-12-18T00:00:02.000Z',
    durationMs: 1000,
    message: 'Text "登录成功" was not found.',
    evidence: [{ kind: 'failure-screenshot', path: 'D:/evidence/failure.png' }],
  });
  await store.finishRun({
    runId: run.id,
    status: 'failed',
    endedAt: '2026-12-18T00:00:03.000Z',
    error: { code: 'TEXT_NOT_FOUND', message: 'Text "登录成功" was not found.' },
  });
  return { store, run };
}

function makeService(store: RunStore): DefectService {
  return new DefectService({
    getStore: async () => store,
    getRun: async (runId) => await store.getRun(runId),
  });
}

describe('DefectService', () => {
  it('creates a defect from a failed run step and deduplicates it', async () => {
    const baseDir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-defect-'));
    const { store, run } = await makeFailingRun(baseDir);
    const service = makeService(store);

    const first = await service.createFromRun({ runId: run.id });
    expect(first.duplicate).toBe(false);
    expect(first.defect).toMatchObject({
      id: 'BUG-0001',
      severity: 'P1',
      status: 'candidate',
      caseId: 'TC-FAIL',
      runId: run.id,
      stepIndex: 2,
      source: 'run',
    });
    expect(first.defect.expected).toContain('页面出现文本');
    expect(first.defect.steps).toContain('启动应用 com.example.app');
    expect(first.defect.evidence).toContain('D:/evidence/failure.png');

    const second = await service.createFromRun({ runId: run.id });
    expect(second.duplicate).toBe(true);
    expect(second.defect.id).toBe(first.defect.id);
  });

  it('supports manual defects, fingerprint dedupe, listing, filtering and lifecycle updates', async () => {
    const baseDir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-defect-'));
    const { store } = await makeFailingRun(baseDir);
    const service = makeService(store);

    const manual = await service.create({
      title: '手动缺陷',
      caseId: 'TC-MANUAL',
      severity: 'P2',
      actual: '按钮无响应',
    });
    expect(manual.duplicate).toBe(false);
    expect(manual.defect.id).toBe('BUG-0001');
    expect(manual.defect.source).toBe('manual');

    const duplicate = await service.create({ title: '手动缺陷', caseId: 'TC-MANUAL', severity: 'P2' });
    expect(duplicate.duplicate).toBe(true);
    expect(duplicate.defect.id).toBe(manual.defect.id);

    const forced = await service.create({
      title: '手动缺陷',
      caseId: 'TC-MANUAL',
      severity: 'P2',
      allowDuplicate: true,
    });
    expect(forced.duplicate).toBe(false);
    expect(forced.defect.id).toBe('BUG-0002');

    const listed = await service.list({ caseId: 'TC-MANUAL', limit: 10 });
    expect(listed).toHaveLength(2);
    expect(await service.list({ status: 'confirmed' })).toHaveLength(0);

    const updated = await service.update({ id: manual.defect.id, status: 'confirmed', severity: 'P1' });
    expect(updated.status).toBe('confirmed');
    expect(updated.severity).toBe('P1');
    expect(updated.updatedAt >= manual.defect.updatedAt).toBe(true);

    const fetched = await service.get(manual.defect.id);
    expect(fetched?.status).toBe('confirmed');
    expect(await service.get('BUG-9999')).toBeNull();
    await expect(service.update({ id: manual.defect.id, status: 'not-a-status' as never })).rejects.toThrow(/Unsupported defect status/);
  });
});
