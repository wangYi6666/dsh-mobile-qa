import { Buffer } from 'node:buffer';
import { describe, expect, it } from 'vitest';
import {
  parseCurrentAppFromActivityDump,
  parseCurrentAppFromWindowDump,
  parseDevicesOutput,
  parseMdnsServices,
  parsePngDimensions,
  parseWmDensity,
  parseWmSize,
} from '../src/adb.js';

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
