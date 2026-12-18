import path from 'node:path';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

describe('client settings section', () => {
  it('registers a settings section without loading host services', () => {
    const source = readFileSync(path.resolve(process.cwd(), 'client.js'), 'utf8');
    let entry: { id: string; factory: (require: (id: string) => unknown) => any } | undefined;
    runInNewContext(source, {
      window: {
        __ModuleLoader__: {
          load(value: typeof entry) {
            entry = value;
          },
        },
      },
    });

    expect(entry?.id).toBe('dsh-plugin-ai-phone-qa');
    expect(source).toContain('/ai-phone-qa/summary');
    expect(source).toContain('device-action');
    expect(source).toContain('task-action');
    expect(source).toContain("button('断开'");
    const module = entry!.factory((id: string) => {
      if (id === 'react') {
        return {
          createElement(type: unknown, props: unknown, ...children: unknown[]) {
            return { type, props, children };
          },
        };
      }
      throw new Error(`Unexpected client module: ${id}`);
    });
    expect(typeof module.apply).toBe('function');
    expect(module.inject).toContain('slots');

    let injected: string | undefined;
    let registration: { options: Record<string, unknown>; component: () => unknown } | undefined;
    module.apply({
      slots: {
        inject(name: string, factory: () => unknown) {
          injected = name;
          factory();
        },
        register(options: Record<string, unknown>, component: () => unknown) {
          registration = { options, component };
          return () => undefined;
        },
      },
    });

    expect(injected).toBe('settings.section');
    expect(registration?.options).toMatchObject({
      name: 'settings.section',
      id: 'ai-phone-qa',
      order: 60,
    });
    expect(registration?.options.label).toBeTypeOf('function');
    expect(JSON.stringify(registration?.component())).toContain('AI 真机测试');
    expect(JSON.stringify(registration?.component())).toContain('phone_generate_deliverables');
  });
});
