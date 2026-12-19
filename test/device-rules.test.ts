import { describe, expect, it } from 'vitest';
import { registerDeviceInputMethodPolicy } from '../src/index.js';
import { DEVICE_INPUT_METHOD_POLICY, DEVICE_INPUT_METHOD_POLICY_SECTION } from '../src/device-rules.js';

describe('device input-method policy', () => {
  it('registers a stable system-prompt section without touching the IME', () => {
    const sections: Array<Record<string, unknown>> = [];
    const disposers: Array<() => void> = [];
    const ctx = {
      inject: (dependencies: string[], callback: (child: unknown) => void) => {
        if (!dependencies.includes('systemPrompt')) return;
        callback({
          systemPrompt: {
            section(input: Record<string, unknown>) {
              sections.push(input);
              return () => undefined;
            },
          },
          effect: (callback: () => () => void) => {
            const dispose = callback();
            if (typeof dispose === 'function') disposers.push(dispose);
          },
        });
      },
    };

    registerDeviceInputMethodPolicy(ctx as never);

    expect(sections).toHaveLength(1);
    expect(sections[0]).toMatchObject({
      name: DEVICE_INPUT_METHOD_POLICY_SECTION,
      interpolate: false,
    });
    expect(String(sections[0].text)).toBe(DEVICE_INPUT_METHOD_POLICY);
    expect(String(sections[0].text)).toContain('Never install, enable, disable, switch, reset');
    expect(String(sections[0].text)).toContain('9-key (九键)');
    expect(String(sections[0].text)).toContain('full-pinyin (全拼)');
    expect(String(sections[0].text)).toContain('Do not switch to ADBKeyboard');
    expect(disposers).toHaveLength(1);
  });

  it('is a no-op when the host has no systemPrompt service', () => {
    expect(() => registerDeviceInputMethodPolicy({} as never)).not.toThrow();
  });
});
