import os from 'node:os';
import path from 'node:path';
import { mkdtempSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PhoneAdbApi } from '../src/adb.js';
import { parseCaseYaml } from '../src/cases.js';
import { TestRunner } from '../src/runner.js';
import { RunStore } from '../src/store.js';

function tempStorePath() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-runner-'));
  return path.join(dir, 'state', 'runs.sqlite');
}

function nodeFor(text: string) {
  return {
    index: 0,
    text,
    description: '',
    resourceId: 'test:text',
    className: 'android.widget.TextView',
    packageName: 'com.miui.calculator',
    clickable: false,
    enabled: true,
    bounds: { left: 0, top: 0, right: 100, bottom: 50 },
    center: { x: 50, y: 25 },
  };
}

function makeFakeAdb(overrides: Record<string, unknown> = {}): PhoneAdbApi {
  let display = '0';
  let tapAttempts = 0;

  const fake = {
    async listDevices() {
      return [];
    },
    async mdnsServices() {
      return [];
    },
    async resolveSerial(serial?: string) {
      return serial ?? 'fake-1';
    },
    async healthCheck() {
      return { ok: true, adbPath: 'fake', deviceCount: 0, devices: [], warnings: [] };
    },
    async connect(address: string) {
      return { ok: true, address, message: 'connected', devices: [] };
    },
    async disconnect(address?: string) {
      return { ok: true, address: address ?? 'fake-1', message: 'disconnected' };
    },
    async getDeviceInfo() {
      throw new Error('not implemented in runner test');
    },
    async screenshot(serial?: string) {
      return { serial: serial ?? 'fake-1', path: 'D:/evidence/shot.png', width: 1120, height: 2436, bytes: 10, capturedAt: new Date().toISOString() };
    },
    async dumpUi(serial?: string) {
      const node = nodeFor(display);
      return {
        serial: serial ?? 'fake-1',
        xmlPath: 'D:/evidence/ui.xml',
        xmlBytes: 10,
        elementCount: 1,
        nodes: [node],
        elements: [node],
        truncated: false,
      };
    },
    async tap(serial: string | undefined, x: number, y: number) {
      return { serial: serial ?? 'fake-1', x, y };
    },
    async tapText(serial: string | undefined, text: string) {
      tapAttempts += 1;
      if (text === '不存在') {
        return {
          ok: false,
          serial: serial ?? 'fake-1',
          text,
          matchedCount: 0,
          error: { code: 'TEXT_NOT_FOUND', message: `No element "${text}"` },
        };
      }
      if (text === '7') display = '7';
      if (text === '8') display = `${display}8`;
      if (text === '乘') display = `${display}×`;
      if (text === '等于') display = '= 56';
      if (text === '清除') display = '0';
      return {
        ok: true,
        serial: serial ?? 'fake-1',
        text,
        xmlPath: 'D:/evidence/ui.xml',
        matchedCount: 1,
        tapped: {
          x: 10,
          y: 20,
          matchedBy: 'text',
          resourceId: 'test:id',
          className: 'android.widget.TextView',
          bounds: { left: 0, top: 0, right: 100, bottom: 50 },
        },
      };
    },
    async swipe(serial: string | undefined, options: { x1: number; y1: number; x2: number; y2: number; durationMs?: number }) {
      return { serial: serial ?? 'fake-1', ...options, durationMs: options.durationMs ?? 300 };
    },
    async inputText(serial: string | undefined, text: string) {
      return { serial: serial ?? 'fake-1', text, mode: 'input-text' as const, characters: text.length };
    },
    async keyEvent(serial: string | undefined, key: string) {
      return { serial: serial ?? 'fake-1', key, keyCode: `KEYCODE_${key}` };
    },
    async startApp(serial: string | undefined, packageName: string) {
      display = '0';
      return { serial: serial ?? 'fake-1', packageName, activity: null, output: 'Events injected: 1' };
    },
    async currentApp(serial?: string) {
      return { serial: serial ?? 'fake-1', packageName: 'com.miui.calculator', activity: '.Calculator', component: 'com.miui.calculator/.Calculator', raw: 'fake' };
    },
    async collectLogcat(serial?: string) {
      return { serial: serial ?? 'fake-1', path: 'D:/evidence/logcat.log', bytes: 10, lineCount: 1 };
    },
    __display: () => display,
    __tapAttempts: () => tapAttempts,
    ...overrides,
  };

  return fake as unknown as PhoneAdbApi;
}

const calculatorCase = parseCaseYaml(`
id: TC-CALC-001
name: 计算 7 乘 8
priority: P2
type: smoke
steps:
  - action: startApp
    packageName: com.miui.calculator
  - action: tapText
    text: "7"
    exact: true
  - action: tapText
    text: "乘"
    exact: true
  - action: tapText
    text: "8"
    exact: true
  - action: tapText
    text: "等于"
    exact: true
  - action: assertText
    text: "= 56"
    exact: true
    timeoutMs: 1000
    pollMs: 50
`);

describe('TestRunner', () => {
  it('executes a passing case and persists steps and evidence', async () => {
    const store = await RunStore.open(tempStorePath());
    const runner = new TestRunner(makeFakeAdb(), store);

    const result = await runner.runCase(calculatorCase, { serial: 'fake-1', casePath: 'cases/calc.yaml' });

    expect(result.status).toBe('passed');
    expect(result.executedSteps).toBe(6);
    expect(result.passedSteps).toBe(6);
    expect(result.failedSteps).toBe(0);
    expect(result.steps).toHaveLength(6);
    expect(result.steps[5]).toMatchObject({ action: 'assertText', status: 'passed' });
    expect(result.evidence.some((entry) => entry.kind === 'final-screenshot')).toBe(true);
  });

  it('retries a failed tapText step before continuing', async () => {
    let attempts = 0;
    const fake = makeFakeAdb({
      async tapText(serial: string | undefined, text: string) {
        attempts += 1;
        if (text === '7' && attempts === 1) {
          return {
            ok: false,
            serial: serial ?? 'fake-1',
            text,
            matchedCount: 0,
            error: { code: 'TEXT_NOT_FOUND', message: 'first attempt missed' },
          };
        }
        return {
          ok: true,
          serial: serial ?? 'fake-1',
          text,
          xmlPath: 'D:/evidence/ui.xml',
          matchedCount: 1,
          tapped: { x: 1, y: 2, matchedBy: 'text', resourceId: 'x', className: 'x', bounds: { left: 0, top: 0, right: 1, bottom: 1 } },
        };
      },
    });
    const caseWithRetry = parseCaseYaml(`
id: TC-RETRY-001
name: retry case
steps:
  - action: tapText
    text: "7"
    exact: true
    retry: 1
    retryDelayMs: 1
  - action: assertText
    text: "= 56"
    exact: true
    timeoutMs: 1000
    pollMs: 50
`);
    const store = await RunStore.open(tempStorePath());
    const runner = new TestRunner(fake, store);
    const result = await runner.runCase(caseWithRetry, { serial: 'fake-1' });

    // The first assertion is expected to fail on this fake because tapText does not set display.
    expect(result.status).toBe('failed');
    expect(result.steps[0]?.status).toBe('passed');
    expect(result.steps[0]?.evidence[0]?.kind).toBe('ui');
    expect(attempts).toBeGreaterThanOrEqual(2);
  });

  it('captures failure evidence and records the failed step', async () => {
    const caseWithMissingText = parseCaseYaml(`
id: TC-FAIL-001
name: missing text
steps:
  - action: tapText
    text: "不存在"
    exact: true
`);
    const store = await RunStore.open(tempStorePath());
    const runner = new TestRunner(makeFakeAdb(), store);
    const result = await runner.runCase(caseWithMissingText, { serial: 'fake-1' });

    expect(result.status).toBe('failed');
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0]?.status).toBe('failed');
    expect(result.steps[0]?.message).toContain('No element');
    expect(result.evidence.map((entry) => entry.kind)).toEqual(
      expect.arrayContaining(['failure-screenshot', 'failure-ui', 'failure-logcat']),
    );
    expect(result.error?.code).toBe('TEXT_NOT_FOUND');
  });

  it('cancels a background run', async () => {
    const sleepCase = parseCaseYaml(`
id: TC-SLEEP-001
name: long sleep
steps:
  - action: sleep
    ms: 30000
`);
    const store = await RunStore.open(tempStorePath());
    const runner = new TestRunner(makeFakeAdb(), store);
    const run = await runner.startCase(sleepCase, { serial: 'fake-1' });

    const cancellation = await runner.cancelRun(run.id);
    expect(cancellation.ok).toBe(true);

    let details = await store.getRun(run.id);
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (details && details.status !== 'running') break;
      await new Promise((resolve) => setTimeout(resolve, 50));
      details = await store.getRun(run.id);
    }

    expect(details?.status).toBe('cancelled');
    expect(details?.error?.code).toBe('RUN_CANCELLED');
  });

  it('rejects a second run on a busy device', async () => {
    const sleepCase = parseCaseYaml(`
id: TC-BUSY-001
name: busy
steps:
  - action: sleep
    ms: 1000
`);
    const store = await RunStore.open(tempStorePath());
    const runner = new TestRunner(makeFakeAdb(), store);
    await runner.startCase(sleepCase, { serial: 'fake-busy' });
    await expect(runner.startCase(sleepCase, { serial: 'fake-busy' })).rejects.toThrow(/active test run/i);
    // Prevent leaked active run from the test.
    const runs = await store.listRuns(1);
    if (runs[0]) await runner.cancelRun(runs[0].id);
  });
});
