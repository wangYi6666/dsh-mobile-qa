import os from 'node:os';
import path from 'node:path';
import { mkdtempSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AdbClient, type TapTextFallback } from '../src/adb.js';
import { resolveConfig } from '../src/config.js';
import { createOcrTapFallback, type OcrResult } from '../src/ocr.js';

const ocrResult: OcrResult = {
  engine: 'windows-ocr',
  language: 'zh-Hans-CN',
  text: '7 × 8 = 56',
  lines: [{
    text: '7 × 8 = 56',
    words: [
      { text: '7', x: 821, y: 397, width: 25, height: 42 },
      { text: '×', x: 854, y: 406, width: 25, height: 24 },
      { text: '8', x: 888, y: 396, width: 28, height: 44 },
      { text: '=', x: 925, y: 410, width: 25, height: 16 },
      { text: '56', x: 976, y: 397, width: 61, height: 43 },
    ],
  }],
};

describe('OCR tap fallback', () => {
  it('creates a fallback match from OCR word bounds', async () => {
    const fallback = createOcrTapFallback(
      {
        async screenshot() {
          return {
            serial: 'device-1',
            path: '/tmp/screen.png',
            width: 1080,
            height: 2400,
            bytes: 1,
            capturedAt: new Date().toISOString(),
          };
        },
      },
      { recognize: async () => ocrResult } as never,
    );
    const match = await fallback('device-1', '56', { exact: false, index: 0 });
    expect(match).toMatchObject({
      x: 1007,
      y: 419,
      matchedCount: 1,
      lineText: '7 × 8 = 56',
      ocrEngine: 'windows-ocr',
      ocrLanguage: 'zh-Hans-CN',
      bounds: { left: 976, top: 397, right: 1037, bottom: 440 },
    });
  });

  it('uses OCR when the UI hierarchy cannot be dumped', async () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-ocr-fallback-'));
    const client = new AdbClient(resolveConfig({
      dataDir,
      defaultDevice: 'device-1',
      tapTextCache: false,
    }));
    const fallback: TapTextFallback = async () => ({
      x: 100,
      y: 200,
      bounds: { left: 80, top: 180, right: 120, bottom: 220 },
      matchedCount: 2,
      lineText: '目标',
      screenshotPath: '/tmp/screen.png',
      ocrEngine: 'windows-ocr',
      ocrLanguage: 'zh-Hans-CN',
    });
    client.setOcrFallback(fallback);
    client.dumpUi = async () => {
      throw new Error('uiautomator unavailable');
    };
    const tapped: Array<{ x: number; y: number }> = [];
    client.tap = async (_serial, x, y) => {
      tapped.push({ x, y });
      return { serial: 'device-1', x, y };
    };

    const result = await client.tapText(undefined, '目标');
    expect(result).toMatchObject({
      ok: true,
      matchedCount: 2,
      tapped: { x: 100, y: 200, resourceId: 'ocr', className: 'ocr' },
      fallback: {
        strategy: 'ocr',
        lineText: '目标',
        matchedCount: 2,
        engine: 'windows-ocr',
        language: 'zh-Hans-CN',
      },
    });
    expect(tapped).toEqual([{ x: 100, y: 200 }]);
  });

  it('preserves the original error when OCR has no match', async () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-ocr-miss-'));
    const client = new AdbClient(resolveConfig({
      dataDir,
      defaultDevice: 'device-1',
      tapTextCache: false,
    }));
    client.setOcrFallback(async () => undefined);
    client.dumpUi = async () => {
      throw new Error('uiautomator unavailable');
    };
    await expect(client.tapText(undefined, '目标')).rejects.toThrow(/uiautomator unavailable/);
  });
});
