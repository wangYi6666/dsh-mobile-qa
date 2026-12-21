import os from 'node:os';
import path from 'node:path';
import { mkdtempSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCaseYaml } from '../src/cases.js';
import { TestRunner } from '../src/runner.js';
import { RunStore } from '../src/store.js';
import { resolveWebBrowserPath, runWebCaseStep, summarizeJsCoverage, type JsCoverageEntry, type WebActionInput, type WebServiceApi } from '../src/web.js';

describe('web testing helpers', () => {
  it('resolves Chrome/Edge executables per platform', () => {
    const win = resolveWebBrowserPath(undefined, { ProgramFiles: 'C:\\Program Files' }, 'win32', (candidate) => candidate.endsWith('msedge.exe'));
    expect(win).toContain('msedge.exe');
    expect(resolveWebBrowserPath('D:\\Chrome\\chrome.exe', {}, 'win32', () => false)).toBe('D:\\Chrome\\chrome.exe');
    expect(resolveWebBrowserPath(undefined, { WEB_BROWSER_PATH: 'E:\\env\\chrome.exe' }, 'win32', () => false)).toBe('E:\\env\\chrome.exe');
    expect(resolveWebBrowserPath(undefined, {}, 'linux', () => false)).toBe('');
  });

  it('summarizes V8 JS coverage into lines/functions/blocks', () => {
    const source = 'function a(x) {\n  if (x) {\n    return 1;\n  }\n  return 0;\n}\na(true);\n';
    const entries: JsCoverageEntry[] = [
      {
        url: 'https://example.test/app.js',
        source,
        functions: [
          { functionName: '', isBlockCoverage: true, ranges: [{ startOffset: 0, endOffset: source.length, count: 1 }] },
          { functionName: 'a', isBlockCoverage: true, ranges: [
            { startOffset: 0, endOffset: 62, count: 1 },
            { startOffset: 43, endOffset: 54, count: 0 },
          ] },
        ],
      },
      { url: 'chrome-extension://abc/inject.js', source: 'console.log(1);', functions: [] },
      { url: '', source: 'anonymous()', functions: [] },
    ];
    const summary = summarizeJsCoverage(entries);
    expect(summary.fileCount).toBe(1);
    const file = summary.files[0];
    expect(file?.file).toBe('https://example.test/app.js');
    expect(file?.lines.total).toBe(7);
    expect(file?.lines.covered).toBeGreaterThan(0);
    expect(file?.lines.covered).toBeLessThan(7);
    expect(file?.functions.total).toBe(1);
    expect(file?.functions.covered).toBe(1);
    expect(file?.branches.total).toBe(1);
    expect(file?.branches.covered).toBe(0);
    expect(summary.lines.pct).toBeLessThan(100);
  });

  it('runs web-only YAML cases with serial web and page snapshots', async () => {
    const state = { url: 'https://www.gracedesktop.com/zh/' };
    const web: WebServiceApi = {
      async launch(input) {
        if (input.url) state.url = input.url;
        return { url: state.url, title: 'Grace · Windows 底部快捷栏' };
      },
      async goto(url) {
        state.url = url;
        return { url, title: 'Grace' };
      },
      async close() {},
      async runAction(input) {
        if (input.action === 'title') return { action: 'title', result: 'Grace · Windows 底部快捷栏' };
        if (input.action === 'url') return { action: 'url', result: state.url };
        if (input.action === 'text') return { action: 'text', result: 'Windows 底部快捷栏，常用软件一眼点到' };
        if (input.action === 'screenshot') return { action: 'screenshot', result: { path: 'D:/evidence/web.png' }, evidence: 'D:/evidence/web.png' };
        return { action: input.action, result: null };
      },
      getDataDir() {
        return 'D:/evidence';
      },
    };
    const testCase = parseCaseYaml(`
id: TC-WEB-001
name: web smoke
steps:
  - action: web
    command: launch
    url: https://www.gracedesktop.com/zh/
  - action: web
    command: assertTitle
    value: Grace
  - action: web
    command: assertText
    text: Windows 底部快捷栏
  - action: web
    command: screenshot
`);
    const store = await RunStore.open(path.join(mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-web-')), 'state', 'runs.sqlite'));
    const runner = new TestRunner({} as never, store, undefined, undefined, web);
    const result = await runner.runCase(testCase);
    expect(result.status).toBe('passed');
    expect(result.serial).toBe('web');
    expect(result.steps.length).toBe(4);
    expect(result.steps[1]?.details?.assertion).toBe(true);
    expect(result.steps[1]?.details?.command).toBe('assertTitle');
    expect((result.steps[1]?.details?.pageSnapshot as { url?: string } | undefined)?.url).toBe(state.url);
    expect(result.evidence.some((entry) => entry.kind === 'web-screenshot')).toBe(true);
  });

  it('parses and forwards pointer/keyboard primitive fields', async () => {
    const calls: WebActionInput[] = [];
    const web: WebServiceApi = {
      async launch() {
        return { url: 'about:blank', title: '' };
      },
      async goto(url) {
        return { url, title: '' };
      },
      async close() {},
      async runAction(input) {
        calls.push(input);
        return { action: input.action, result: { ok: true } };
      },
    };
    const testCase = parseCaseYaml(`
id: TC-WEB-INPUT-001
name: web input primitives
steps:
  - action: web
    command: keyDown
    value: Control
  - action: web
    command: wheel
    dx: 0
    dy: -300
    modifiers: [Control]
  - action: web
    command: keyUp
    value: Control
  - action: web
    command: keyDown
    value: Space
  - action: web
    command: drag
    x: 300
    y: 300
    x2: 500
    y2: 420
    steps: 12
    button: left
    holdKey: Space
  - action: web
    command: keyUp
    value: Space
`);
    expect(testCase.steps).toHaveLength(6);
    for (const step of testCase.steps) {
      if (step.action !== 'web') throw new Error('expected web step');
      await runWebCaseStep(web, step);
    }
    expect(calls[0]).toMatchObject({ action: 'keyDown', value: 'Control' });
    expect(calls[1]).toMatchObject({ action: 'wheel', dx: 0, dy: -300, modifiers: ['Control'] });
    expect(calls[4]).toMatchObject({
      action: 'drag', x: 300, y: 300, x2: 500, y2: 420, steps: 12, button: 'left', holdKey: 'Space',
    });
  });
});
