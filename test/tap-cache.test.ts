import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AdbClient } from '../src/adb.js';
import { resolveConfig } from '../src/config.js';

function writeCache(dataDir: string): void {
  const key = JSON.stringify(['device-1', '目标', false, 0]);
  writeFileSync(
    path.join(dataDir, 'operation-cache.json'),
    JSON.stringify([{
      key,
      serial: 'device-1',
      text: '目标',
      exact: false,
      index: 0,
      packageName: 'com.example.app',
      activity: '.MainActivity',
      target: {
        x: 100,
        y: 200,
        matchedBy: 'text',
        resourceId: 'com.example.app:id/go',
        className: 'android.widget.Button',
        bounds: { left: 80, top: 180, right: 120, bottom: 220 },
      },
      screenWidth: 100,
      screenHeight: 200,
      screenHash: '00',
      regionHash: '00',
      capturedAt: new Date().toISOString(),
    }]),
  );
}

describe('tapText visual cache', () => {
  it('uses a cached coordinate without dumping the UI when the page fingerprint matches', async () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-tap-cache-'));
    writeCache(dataDir);
    const client = new AdbClient(resolveConfig({
      dataDir,
      defaultDevice: 'device-1',
      tapTextCache: true,
    }));
    const mutable = client as unknown as {
      captureScreenHashes: () => Promise<{ width: number; height: number; screenHash: string; regionHash: string }>;
      dumpUi: () => Promise<never>;
    };
    mutable.captureScreenHashes = async () => ({
      width: 100,
      height: 200,
      screenHash: '00',
      regionHash: '00',
    });
    mutable.dumpUi = async () => {
      throw new Error('dumpUi must not be called on a visual cache hit');
    };
    client.currentApp = async () => ({
      serial: 'device-1',
      packageName: 'com.example.app',
      activity: '.MainActivity',
      component: 'com.example.app/.MainActivity',
      raw: '',
    });
    const tapped: Array<{ x: number; y: number }> = [];
    client.tap = async (_serial, x, y) => {
      tapped.push({ x, y });
      return { serial: 'device-1', x, y };
    };

    const result = await client.tapText(undefined, '目标');
    expect(result).toMatchObject({
      ok: true,
      matchedCount: 1,
      cache: { hit: true, score: 0 },
      tapped: { x: 100, y: 200, matchedBy: 'text' },
    });
    expect(tapped).toEqual([{ x: 100, y: 200 }]);
  });

  it('heals a missing text label by reusing a cached resource id from the current UI dump', async () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-tap-heal-'));
    writeCache(dataDir);
    const client = new AdbClient(resolveConfig({ dataDir, defaultDevice: 'device-1', tapTextCache: true }));
    client.currentApp = async () => ({
      serial: 'device-1',
      packageName: 'com.other.app',
      activity: '.OtherActivity',
      component: 'com.other.app/.OtherActivity',
      raw: '',
    });
    client.dumpUi = async () => ({
      serial: 'device-1',
      xmlPath: '/tmp/ui.xml',
      xmlBytes: 100,
      elementCount: 2,
      nodes: [
        {
          index: 0,
          text: '',
          description: '',
          resourceId: 'com.example.app:id/go',
          className: 'android.widget.Button',
          packageName: 'com.example.app',
          clickable: true,
          enabled: true,
          bounds: { left: 80, top: 180, right: 120, bottom: 220 },
          center: { x: 100, y: 200 },
        },
        {
          index: 1,
          text: '其他按钮',
          description: '',
          resourceId: 'com.example.app:id/other',
          className: 'android.widget.Button',
          packageName: 'com.example.app',
          clickable: true,
          enabled: true,
          bounds: { left: 200, top: 180, right: 260, bottom: 220 },
          center: { x: 230, y: 200 },
        },
      ],
      elements: [],
      truncated: false,
    });
    const tapped: Array<{ x: number; y: number }> = [];
    client.tap = async (_serial, x, y) => {
      tapped.push({ x, y });
      return { serial: 'device-1', x, y };
    };

    const result = await client.tapText(undefined, '目标');
    expect(result).toMatchObject({
      ok: true,
      matchedCount: 0,
      tapped: { x: 100, y: 200 },
      selfHeal: {
        strategy: 'cached-resource-id',
        resourceId: 'com.example.app:id/go',
        className: 'android.widget.Button',
      },
    });
    expect(tapped).toEqual([{ x: 100, y: 200 }]);
  });

  it('does not use the cache when the foreground activity differs', async () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-tap-cache-miss-'));
    writeCache(dataDir);
    const client = new AdbClient(resolveConfig({ dataDir, defaultDevice: 'device-1', tapTextCache: true }));
    const mutable = client as unknown as { dumpUi: () => Promise<never> };
    mutable.dumpUi = async () => {
      throw new Error('dumpUi called after cache rejection');
    };
    client.currentApp = async () => ({
      serial: 'device-1',
      packageName: 'com.other.app',
      activity: '.OtherActivity',
      component: 'com.other.app/.OtherActivity',
      raw: '',
    });

    await expect(client.tapText(undefined, '目标')).rejects.toThrow('dumpUi called after cache rejection');
  });
});
