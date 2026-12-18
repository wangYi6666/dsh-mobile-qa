import os from 'node:os';
import path from 'node:path';
import { mkdtempSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  parseCpuInfoForPackage,
  parseGfxInfo,
  parseMemInfo,
  type PerformanceSnapshot,
} from '../src/adb.js';
import { PerformanceService } from '../src/performance.js';
import { RunStore } from '../src/store.js';

const memOutput = `
** MEMINFO in pid 30310 [com.miui.calculator] **
 App Summary
           TOTAL PSS:    45676            TOTAL RSS:   170280       TOTAL SWAP PSS:     8680
`;

const gfxOutput = `
Total frames rendered: 5611
Janky frames: 1592 (28.37%)
50th percentile: 17ms
90th percentile: 19ms
95th percentile: 20ms
99th percentile: 21ms
50th gpu percentile: 13ms
90th gpu percentile: 16ms
95th gpu percentile: 16ms
99th gpu percentile: 17ms
`;

const cpuOutput = `
  1.2% 30310/com.miui.calculator: 0.8% user + 0.3% kernel / faults: 173 minor
  2.0% 40000/com.miui.calculator:remote: 1.5% user + 0.5% kernel
  5.0% 999/com.tencent.mm: 2.0% user + 3.0% kernel
`;

describe('performance output parsing', () => {
  it('parses memory, gfx and cpu metrics', () => {
    expect(parseMemInfo(memOutput)).toEqual({ pssKb: 45676, rssKb: 170280, swapPssKb: 8680 });
    expect(parseGfxInfo(gfxOutput)).toMatchObject({
      totalFrames: 5611,
      jankyFrames: 1592,
      jankyPercent: 28.37,
      frameP50Ms: 17,
      frameP90Ms: 19,
      frameP95Ms: 20,
      frameP99Ms: 21,
      gpuP50Ms: 13,
      gpuP90Ms: 16,
      gpuP95Ms: 16,
      gpuP99Ms: 17,
    });
    expect(parseCpuInfoForPackage(cpuOutput, 'com.miui.calculator')).toBe(3.2);
    expect(parseCpuInfoForPackage(cpuOutput, 'com.example.none')).toBeUndefined();
  });
});

describe('PerformanceService', () => {
  it('captures a snapshot, persists it and lists it with filters', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-performance-'));
    const store = await RunStore.open(path.join(dir, 'runs.sqlite'));
    const snapshot: PerformanceSnapshot = {
      serial: 'device-1',
      packageName: 'com.miui.calculator',
      capturedAt: '2026-12-18T00:00:00.000Z',
      pssKb: 45676,
      rssKb: 170280,
      swapPssKb: 8680,
      cpuPercent: 3.2,
      totalFrames: 5611,
      jankyFrames: 1592,
      jankyPercent: 28.37,
      frameP50Ms: 17,
      frameP90Ms: 19,
      frameP95Ms: 20,
      frameP99Ms: 21,
      gpuP50Ms: 13,
      gpuP90Ms: 16,
      gpuP95Ms: 16,
      gpuP99Ms: 17,
    };
    const fakeAdb = {
      async collectPerformanceSnapshot() {
        return snapshot;
      },
    };
    const service = new PerformanceService(fakeAdb, { getStore: async () => store });

    const sample = await service.capture({ packageName: 'com.miui.calculator', label: '计算器操作后' });
    expect(sample).toMatchObject({
      id: 1,
      packageName: 'com.miui.calculator',
      label: '计算器操作后',
      pssKb: 45676,
      cpuPercent: 3.2,
      jankyPercent: 28.37,
    });

    const listed = await service.list({ packageName: 'com.miui.calculator', limit: 10 });
    expect(listed).toHaveLength(1);
    expect(listed[0]?.label).toBe('计算器操作后');
    expect(await service.list({ runId: 'missing' })).toHaveLength(0);
    await expect(service.capture({ packageName: 'not a package' })).rejects.toThrow(/Invalid Android package name/);
  });
});
