import { Buffer } from 'node:buffer';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync } from 'node:fs';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import {
  AdbClient,
  computeScreenshotHashes,
  hammingDistanceHex,
  parseCurrentAppFromActivityDump,
  parseCurrentAppFromWindowDump,
  parseDevicesOutput,
  parseMdnsServices,
  parsePngDimensions,
  parseWmDensity,
  parseWmSize,
} from '../src/adb.js';
import { resolveConfig } from '../src/config.js';

function makePatternPng(offset: number): Buffer {
  const png = new PNG({ width: 64, height: 64 });
  for (let y = 0; y < png.height; y += 1) {
    for (let x = 0; x < png.width; x += 1) {
      const index = (y * png.width + x) * 4;
      const shade = (x * 3 + y * 2 + offset) % 255;
      png.data[index] = shade;
      png.data[index + 1] = (shade * 2) % 255;
      png.data[index + 2] = (shade * 3) % 255;
      png.data[index + 3] = 255;
    }
  }
  return PNG.sync.write(png);
}

describe('ADB wireless pairing', () => {
  it('parses successful and failed adb pair output', async () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-adb-pair-'));
    const client = new AdbClient(resolveConfig({ dataDir, adbPath: 'adb' }));
    const mutable = client as unknown as {
      run: (args: string[]) => Promise<{ stdout: Buffer; stderr: Buffer; exitCode: number }>;
    };
    mutable.run = async (args) => {
      if (args[0] !== 'pair') throw new Error(`unexpected args: ${args.join(' ')}`);
      return {
        stdout: Buffer.from('Successfully paired to 192.168.1.20:37123 [guid=adb-device]'),
        stderr: Buffer.alloc(0),
        exitCode: 0,
      };
    };
    const success = await client.pairDevice('192.168.1.20:37123', '123456');
    expect(success).toMatchObject({ ok: true, address: '192.168.1.20:37123' });

    mutable.run = async () => ({
      stdout: Buffer.alloc(0),
      stderr: Buffer.from('Failed: Wrong password or connection was dropped.'),
      exitCode: 1,
    });
    const failure = await client.pairDevice('192.168.1.20:37123', '000000');
    expect(failure).toMatchObject({
      ok: false,
      address: '192.168.1.20:37123',
      error: { code: 'ADB_PAIR_FAILED' },
    });
  });
});

describe('screen fingerprint cache helpers', () => {
  it('produces stable hashes for the same image and detects a changed image', () => {
    const first = computeScreenshotHashes(makePatternPng(0), { left: 16, top: 16, right: 40, bottom: 40 });
    const same = computeScreenshotHashes(makePatternPng(0), { left: 16, top: 16, right: 40, bottom: 40 });
    const different = computeScreenshotHashes(makePatternPng(37), { left: 16, top: 16, right: 40, bottom: 40 });
    expect(first.regionHash).toBeTypeOf('string');
    expect(first.width).toBe(64);
    expect(first.height).toBe(64);
    expect(hammingDistanceHex(first.screenHash, same.screenHash)).toBe(0);
    expect(hammingDistanceHex(first.screenHash, different.screenHash)).toBeGreaterThan(0);
    expect(hammingDistanceHex('00', 'ff')).toBe(8);
    expect(hammingDistanceHex('00', '0000')).toBe(256);
  });
});

describe('ADB output parsing', () => {
  it('parses connected, offline and wireless device rows', () => {
    const output = [
      'List of devices attached',
      '192.168.10.202:39041 device product:venice model:M261DB device:venice transport_id:2',
      'R58M123456A unauthorized usb:1-2 transport_id:3',
      'emulator-5554 offline transport_id:4',
      '',
    ].join('\n');

    const devices = parseDevicesOutput(output);

    expect(devices).toHaveLength(3);
    expect(devices[0]).toMatchObject({
      serial: '192.168.10.202:39041',
      state: 'device',
      connection: 'wifi',
      product: 'venice',
      model: 'M261DB',
      transportId: '2',
    });
    expect(devices[1]).toMatchObject({
      serial: 'R58M123456A',
      state: 'unauthorized',
      connection: 'usb',
    });
    expect(devices[2]).toMatchObject({
      serial: 'emulator-5554',
      state: 'offline',
      connection: 'emulator',
    });
  });

  it('ignores daemon and empty lines', () => {
    const output = [
      '* daemon not running; starting now at tcp:5037',
      '* daemon started successfully',
      'List of devices attached',
      '',
    ].join('\n');
    expect(parseDevicesOutput(output)).toEqual([]);
  });

  it('parses effective screen dimensions with and without override', () => {
    expect(parseWmSize('Physical size: 1440x3200\nOverride size: 1080x2400')).toEqual({
      physical: '1440x3200',
      override: '1080x2400',
      width: 1080,
      height: 2400,
    });

    expect(parseWmSize('Physical size: 1120x2436')).toEqual({
      physical: '1120x2436',
      width: 1120,
      height: 2436,
    });
  });

  it('parses density and PNG dimensions', () => {
    expect(parseWmDensity('Physical density: 560\nOverride density: 420')).toBe(420);
    expect(parseWmDensity('Physical density: 560')).toBe(560);
    expect(parseWmDensity('garbage')).toBeNull();

    const png = Buffer.alloc(24);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0);
    png.writeUInt32BE(1120, 16);
    png.writeUInt32BE(2436, 20);

    expect(parsePngDimensions(png)).toEqual({ width: 1120, height: 2436 });
    expect(parsePngDimensions(Buffer.from('not-png'))).toBeNull();
  });

  it('parses current app from activity or window dumpsys output', () => {
    const activityDump = [
      'ActivityRecord{abc u0 com.example.app/.MainActivity t12}',
      'mResumedActivity: ActivityRecord{def u0 com.miui.calculator/com.miui.calculator.Calculator t42}',
    ].join('\n');

    expect(parseCurrentAppFromActivityDump(activityDump)).toMatchObject({
      packageName: 'com.miui.calculator',
      activity: 'com.miui.calculator.Calculator',
      component: 'com.miui.calculator/com.miui.calculator.Calculator',
    });

    const windowDump =
      'mCurrentFocus=Window{123 u0 com.tencent.mm/.ui.LauncherUI com.tencent.mm/com.tencent.mm.ui.LauncherUI}';
    expect(parseCurrentAppFromWindowDump(windowDump)).toMatchObject({
      packageName: 'com.tencent.mm',
      activity: '.ui.LauncherUI',
    });
  });

  it('parses ADB mDNS services', () => {
    const services = parseMdnsServices([
      'List of discovered mdns services',
      'adb-123\t_adb-tls-connect._tcp\t192.168.10.202:39041',
      'adb-456\t_adb-tls-pairing._tcp\t192.168.10.202:42489',
      'invalid line',
    ].join('\n'));

    expect(services).toEqual([
      { name: 'adb-123', service: '_adb-tls-connect._tcp', address: '192.168.10.202:39041' },
      { name: 'adb-456', service: '_adb-tls-pairing._tcp', address: '192.168.10.202:42489' },
    ]);
  });
});
