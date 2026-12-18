import { describe, expect, it } from 'vitest';
import { MultiDeviceRunService } from '../src/multi-device.js';
import type { RunDetails } from '../src/store.js';

function fakeRun(serial: string, status: 'passed' | 'failed'): RunDetails {
  return {
    id: `run-${serial}`,
    caseId: 'TC-MULTI',
    caseName: 'multi scan',
    serial,
    status,
    startedAt: new Date().toISOString(),
    totalSteps: 1,
    executedSteps: 1,
    passedSteps: status === 'passed' ? 1 : 0,
    failedSteps: status === 'passed' ? 0 : 1,
    steps: [],
    evidence: [],
  } as unknown as RunDetails;
}

describe('MultiDeviceRunService', () => {
  it('runs one case on unique devices and isolates per-device errors', async () => {
    const calls: string[] = [];
    const service = new MultiDeviceRunService({
      async validateCase() {
        return { casePath: '/cases/multi.yaml' };
      },
      async runCase(casePath, options) {
        const serial = options.serial ?? '';
        calls.push(`${serial}:${casePath}`);
        if (serial === 'device-busy') throw new Error('Device busy');
        return fakeRun(serial, serial === 'device-ok' ? 'passed' : 'failed');
      },
    });

    const result = await service.runCase('multi.yaml', ['device-ok', 'device-busy', 'device-ok', 'device-fail']);
    expect(calls).toEqual([
      'device-ok:/cases/multi.yaml',
      'device-busy:/cases/multi.yaml',
      'device-fail:/cases/multi.yaml',
    ]);
    expect(result).toMatchObject({
      casePath: '/cases/multi.yaml',
      serials: ['device-ok', 'device-busy', 'device-fail'],
      passed: 1,
      failed: 2,
      allPassed: false,
    });
    expect(result.results[0]).toMatchObject({ serial: 'device-ok', testPassed: true, status: 'passed' });
    expect(result.results[1]).toMatchObject({ serial: 'device-busy', testPassed: false });
    expect(result.results[1]?.error?.message).toContain('Device busy');
  });

  it('validates target and case input before running', async () => {
    const service = new MultiDeviceRunService({
      async validateCase() {
        return { casePath: '/cases/multi.yaml' };
      },
      async runCase() {
        return fakeRun('device-ok', 'passed');
      },
    });
    await expect(service.runCase(' ', ['device-ok'])).rejects.toThrow(/casePath/);
    await expect(service.runCase('multi.yaml', ['   '])).rejects.toThrow(/at least one/);
    await expect(service.runCase('multi.yaml', Array.from({ length: 9 }, (_, index) => `device-${index}`)))
      .rejects.toThrow(/At most 8/);
  });
});
