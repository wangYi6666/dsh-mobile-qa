import os from 'node:os';
import path from 'node:path';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DashboardService } from '../src/dashboard.js';
import { apply } from '../src/index.js';
import { RunStore } from '../src/store.js';

describe('DashboardService', () => {
  it('summarizes stored runs, defects, requirements and other artifacts', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-dashboard-'));
    const casesDir = path.join(dir, 'cases');
    const deliverablesDir = path.join(dir, 'deliverables');
    mkdirSync(path.join(casesDir, 'sub'), { recursive: true });
    mkdirSync(path.join(deliverablesDir, 'demo-delivery'), { recursive: true });
    writeFileSync(path.join(casesDir, 'sub', 'case.yaml'), 'id: TC-1\nname: demo\nsteps:\n  - action: screenshot\n');
    const store = await RunStore.open(path.join(dir, 'runs.sqlite'));

    const run = await store.createRun({ caseId: 'TC-1', caseName: 'demo', totalSteps: 2, serial: 'device-1' });
    await store.finishRun({ runId: run.id, status: 'passed', endedAt: new Date().toISOString() });
    await store.createDefect({ title: '演示缺陷', severity: 'P2', status: 'candidate', fingerprint: 'demo-fingerprint' });
    await store.upsertRequirement({ id: 'REQ-1', title: '演示需求' });
    await store.createPerformanceSample({
      serial: 'device-1',
      packageName: 'com.example.app',
      capturedAt: new Date().toISOString(),
      pssKb: 100,
    });
    await store.createCoverageSnapshot({
      projectName: 'demo',
      projectRoot: dir,
      summaryPath: path.join(dir, 'coverage-summary.json'),
      capturedAt: new Date().toISOString(),
      lines: { total: 10, covered: 8, pct: 80 },
      statements: { total: 10, covered: 8, pct: 80 },
      functions: { total: 2, covered: 1, pct: 50 },
      branches: { total: 4, covered: 2, pct: 50 },
      fileCount: 1,
    });
    await store.createProjectTestRun({
      projectName: 'demo',
      projectRoot: dir,
      scriptName: 'test',
      args: [],
      command: 'npm run test',
      exitCode: 0,
      durationMs: 10,
      startedAt: new Date().toISOString(),
      stdoutTail: '',
      stderrTail: '',
    });

    const service = new DashboardService(
      { getStore: async () => store },
      { dataDir: dir, casesDir, deliverablesDir, requirementsDir: path.join(dir, 'requirements') },
      {
        async listDevices() {
          return [{ serial: 'device-1', state: 'device', connection: 'wifi', model: 'M261DB', product: 'venice' }];
        },
        async mdnsServices() {
          return [{ name: 'adb-device', service: '_adb-tls-connect._tcp', address: '192.168.1.20:5555' }];
        },
      },
    );
    const summary = await service.summary();

    expect(summary.counts).toEqual({
      cases: 1,
      runs: 1,
      defects: 1,
      requirements: 1,
      performanceSamples: 1,
      coverageSnapshots: 1,
      projectTestRuns: 1,
    });
    expect(summary.recentRuns[0]).toMatchObject({
      caseId: 'TC-1',
      caseName: 'demo',
      status: 'passed',
      serial: 'device-1',
      totalSteps: 2,
    });
    expect(summary.recentDefects[0]).toMatchObject({
      title: '演示缺陷',
      severity: 'P2',
      status: 'candidate',
    });
    expect(summary.latestDeliverables[0]?.name).toBe('demo-delivery');
    expect(summary.devices).toEqual([{
      serial: 'device-1',
      state: 'device',
      connection: 'wifi',
      model: 'M261DB',
      product: 'venice',
    }]);
    expect(summary.discoveredServices).toEqual([{
      name: 'adb-device',
      service: '_adb-tls-connect._tcp',
      address: '192.168.1.20:5555',
    }]);
    expect(summary.deviceWarnings).toEqual([]);
    expect(summary.plugin.name).toBe('dsh-plugin-ai-phone-qa');
  });

  it('registers summary, device-action and task-action routes and validates input', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-dashboard-route-'));
    const routes: Array<{
      kind: string;
      path: string;
      handler: (request: any, response: any) => void | Promise<void>;
    }> = [];
    const tools: unknown[] = [];
    const disposers: Array<() => void> = [];
    const ctx = {
      tools: { register: (tool: unknown) => tools.push(tool) },
      effect: (callback: () => () => void) => {
        const dispose = callback();
        if (typeof dispose === 'function') disposers.push(dispose);
      },
      inject: (dependencies: string[], callback: (child: {
        webServer: {
          register: (value: (typeof routes)[number]) => () => void;
        };
        effect: (effect: () => () => void) => void;
      }) => void) => {
        if (dependencies.includes('webServer')) {
          callback({
            webServer: {
              register: (value) => {
                routes.push(value);
                return () => undefined;
              },
            },
            effect: (effect) => {
              const dispose = effect();
              if (typeof dispose === 'function') disposers.push(dispose);
            },
          });
        }
      },
    };
    apply(ctx as never, {
      adbPath: 'adb',
      defaultDevice: '',
      dataDir: dir,
      casesDir: path.join(dir, 'cases'),
      deliverablesDir: path.join(dir, 'deliverables'),
      requirementsDir: path.join(dir, 'requirements'),
      commandTimeoutMs: 1000,
      allowUnicodeViaAdbKeyboard: false,
      adbKeyboardPackage: 'com.android.adbkeyboard',
      tapTextCache: true,
      tapTextCacheTtlMs: 1800000,
    });
    for (const dispose of disposers) dispose();

    const summaryRoute = routes.find((value) => value.path === '/ai-phone-qa/summary');
    const actionRoute = routes.find((value) => value.path === '/ai-phone-qa/device-action');
    const taskRoute = routes.find((value) => value.path === '/ai-phone-qa/task-action');
    expect(summaryRoute).toMatchObject({ kind: 'exact', path: '/ai-phone-qa/summary' });
    expect(actionRoute).toMatchObject({ kind: 'exact', path: '/ai-phone-qa/device-action' });
    expect(taskRoute).toMatchObject({ kind: 'exact', path: '/ai-phone-qa/task-action' });

    let status = 0;
    let responseHeaders: Record<string, string> = {};
    let body = '';
    await summaryRoute?.handler({}, {
      writeHead: (value: number, headers: Record<string, string>) => {
        status = value;
        responseHeaders = headers ?? {};
      },
      end: (value: string) => {
        body = value ?? '';
      },
    });
    expect(status).toBe(200);
    expect(responseHeaders['content-type']).toContain('application/json');
    const payload = JSON.parse(body) as { counts: { cases: number }; plugin: { name: string } };
    expect(payload.counts.cases).toBe(0);
    expect(payload.plugin.name).toBe('dsh-plugin-ai-phone-qa');

    let actionStatus = 0;
    let actionBody = '';
    const request = {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      async *[Symbol.asyncIterator]() {
        yield Buffer.from(JSON.stringify({
          type: 'pair',
          address: '192.168.1.20:37123',
          code: '123',
        }));
      },
    };
    await actionRoute?.handler(request, {
      writeHead: (value: number) => {
        actionStatus = value;
      },
      end: (value: string) => {
        actionBody = value ?? '';
      },
    });
    expect(actionStatus).toBe(400);
    expect(JSON.parse(actionBody)).toMatchObject({
      ok: false,
      error: { code: 'DEVICE_ACTION_INVALID_CODE' },
    });
    expect(actionBody).not.toContain('"code":"123"');

    let taskStatus = 0;
    let taskBody = '';
    const taskRequest = {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      async *[Symbol.asyncIterator]() {
        yield Buffer.from(JSON.stringify({ type: 'cancel', runId: '   ' }));
      },
    };
    await taskRoute?.handler(taskRequest, {
      writeHead: (value: number) => {
        taskStatus = value;
      },
      end: (value: string) => {
        taskBody = value ?? '';
      },
    });
    expect(taskStatus).toBe(400);
    expect(JSON.parse(taskBody)).toMatchObject({
      ok: false,
      error: { code: 'TASK_ACTION_INVALID_RUN_ID' },
    });
    expect(tools.length).toBe(49);
  });
});
