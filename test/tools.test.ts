import os from 'node:os';
import path from 'node:path';
import { mkdtempSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { PhoneAdbApi } from '../src/adb.js';
import { apply } from '../src/index.js';
import { createPhoneTools } from '../src/tools.js';

function makeFakeAdb(overrides: Partial<PhoneAdbApi> = {}): PhoneAdbApi {
  const fake: PhoneAdbApi = {
    async listDevices() {
      return [];
    },
    async mdnsServices() {
      return [];
    },
    async resolveSerial(serial) {
      return serial ?? 'device-1';
    },
    async healthCheck() {
      return {
        ok: true,
        adbPath: 'adb',
        adbVersion: 'Version test',
        deviceCount: 0,
        devices: [],
        warnings: [],
      };
    },
    async connect(address) {
      return { ok: true, address, message: `connected to ${address}`, devices: [] };
    },
    async disconnect(address) {
      return { ok: true, address: address ?? 'device-1', message: 'disconnected' };
    },
    async getDeviceInfo(serial) {
      return {
        serial: serial ?? 'device-1',
        manufacturer: 'Xiaomi',
        model: 'Test Phone',
        brand: 'Xiaomi',
        device: 'test',
        androidVersion: '17',
        sdk: '37',
        buildId: 'TEST-BUILD',
        screen: { physical: '1120x2436', width: 1120, height: 2436 },
        density: null,
      };
    },
    async screenshot(serial) {
      return {
        serial: serial ?? 'device-1',
        path: '/tmp/screenshot.png',
        width: 1120,
        height: 2436,
        bytes: 1234,
        capturedAt: '2026-12-18T00:00:00.000Z',
      };
    },
    async dumpUi(serial) {
      const node = {
        index: 0,
        text: '加入购物车',
        description: '',
        resourceId: 'shop:cart',
        className: 'android.view.View',
        packageName: 'com.tencent.mm',
        clickable: true,
        enabled: true,
        bounds: null,
        center: null,
      };
      return {
        serial: serial ?? 'device-1',
        xmlPath: '/tmp/ui.xml',
        xmlBytes: 100,
        elementCount: 1,
        nodes: [node],
        elements: [node],
        truncated: false,
      };
    },
    async tap(serial, x, y) {
      return { serial: serial ?? 'device-1', x, y };
    },
    async tapText(serial, text) {
      return {
        ok: true,
        serial: serial ?? 'device-1',
        text,
        xmlPath: '/tmp/ui.xml',
        matchedCount: 1,
        tapped: {
          x: 10,
          y: 20,
          matchedBy: 'text',
          resourceId: 'shop:cart',
          className: 'android.view.View',
          bounds: { left: 0, top: 0, right: 30, bottom: 40 },
        },
      };
    },
    async swipe(serial, options) {
      return { serial: serial ?? 'device-1', ...options, durationMs: options.durationMs ?? 300 };
    },
    async inputText(serial, text) {
      return { serial: serial ?? 'device-1', text, mode: 'input-text', characters: text.length };
    },
    async keyEvent(serial, key) {
      return { serial: serial ?? 'device-1', key, keyCode: `KEYCODE_${key}` };
    },
    async startApp(serial, packageName) {
      return { serial: serial ?? 'device-1', packageName, activity: null, output: 'Events injected: 1' };
    },
    async currentApp(serial) {
      return {
        serial: serial ?? 'device-1',
        packageName: 'com.miui.calculator',
        activity: 'com.miui.calculator.Calculator',
        component: 'com.miui.calculator/com.miui.calculator.Calculator',
        raw: 'mResumedActivity',
      };
    },
    async collectLogcat(serial) {
      return { serial: serial ?? 'device-1', path: '/tmp/logcat.log', bytes: 42, lineCount: 1 };
    },
  };

  return { ...fake, ...overrides };
}

function toolByName(tools: ReturnType<typeof createPhoneTools>, name: string) {
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) throw new Error(`Missing tool: ${name}`);
  return tool;
}

function execContext() {
  return { signal: new AbortController().signal } as never;
}

describe('phone tool registration', () => {
  it('produces compiled DSH parameter and output schemas for every tool', () => {
    const tools = createPhoneTools(makeFakeAdb()) as unknown as Array<{
      name: string;
      parameters: { type?: string; properties?: Record<string, unknown> };
      output: { schema: { type?: string; required?: string[]; properties?: Record<string, unknown> } };
    }>;

    for (const tool of tools) {
      expect(tool.parameters.type, tool.name).toBe('object');
      expect(tool.parameters.properties, tool.name).toBeTruthy();
      expect(tool.output.schema.type, tool.name).toBe('object');
      expect(tool.output.schema.required, tool.name).toContain('ok');
      expect(tool.output.schema.properties, tool.name).toBeTruthy();
    }
  });

  it('registers all Phase 1 phone tools through the plugin apply()', () => {
    const tools: unknown[] = [];
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-test-'));
    const ctx = {
      tools: { register: (tool: unknown) => tools.push(tool) },
      effect: (register: () => () => void) => register(),
    };

    apply(ctx as never, {
      adbPath: 'adb',
      defaultDevice: '',
      dataDir,
      casesDir: '',
      deliverablesDir: '',
      requirementsDir: '',
      commandTimeoutMs: 1000,
      allowUnicodeViaAdbKeyboard: false,
      adbKeyboardPackage: 'com.android.adbkeyboard',
    });

    expect(tools).toHaveLength(65);
    for (const tool of tools) {
      expect((tool as { name: string }).name).toMatch(/^(phone_|ios_|devtools_|web_)/);
    }
  });
});

describe('phone tools', () => {
  it('returns structured device information and omits null density', async () => {
    const tools = createPhoneTools(makeFakeAdb());
    const result = await (toolByName(tools, 'phone_get_device_info') as { execute: Function }).execute({}, execContext()) as Record<string, unknown>;

    expect(result.ok).toBe(true);
    expect(result.model).toBe('Test Phone');
    expect(result).not.toHaveProperty('density');
    expect(result.serial).toBe('device-1');
  });

  it('returns a screenshot path and can render the result', async () => {
    const tools = createPhoneTools(makeFakeAdb());
    const tool = toolByName(tools, 'phone_screenshot') as {
      execute: Function;
      output: { render: Function };
    };
    const result = await tool.execute({}, execContext());

    expect(result).toMatchObject({ ok: true, path: '/tmp/screenshot.png', width: 1120, height: 2436 });
    const rendered = tool.output.render({}, result);
    expect(rendered[0].type).toBe('text');
    expect(rendered[0].text).toContain('/tmp/screenshot.png');
  });

  it('validates negative tap coordinates', async () => {
    const tools = createPhoneTools(makeFakeAdb());
    const tool = toolByName(tools, 'phone_tap') as { execute: Function };
    await expect(tool.execute({ x: -1, y: 0 }, execContext())).rejects.toThrow(/non-negative/);
  });

  it('compacts null bounds out of UI elements', async () => {
    const tools = createPhoneTools(makeFakeAdb());
    const result = await (toolByName(tools, 'phone_dump_ui') as { execute: Function }).execute({}, execContext()) as {
      elements: Array<Record<string, unknown>>;
    };

    expect(result.elements).toHaveLength(1);
    expect(result.elements[0]).not.toHaveProperty('bounds');
    expect(result.elements[0]).not.toHaveProperty('center');
  });

  it('calls the tapText operation and returns its matched count', async () => {
    const spy = vi.fn(async (serial: string | undefined, text: string) => ({
      ok: true,
      serial: serial ?? 'device-1',
      text,
      matchedCount: 2,
    }));
    const tools = createPhoneTools(makeFakeAdb({ tapText: spy as never }));
    const result = await (toolByName(tools, 'phone_tap_text') as { execute: Function }).execute(
      { text: '加入购物车', exact: true, index: 1 },
      execContext(),
    );

    expect(spy).toHaveBeenCalledWith(undefined, '加入购物车', { exact: true, index: 1 }, expect.anything());
    expect(result).toMatchObject({ ok: true, matchedCount: 2 });
  });
});
