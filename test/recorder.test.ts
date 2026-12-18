import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCaseYaml, type CaseStep } from '../src/cases.js';
import { CaseRecorder } from '../src/recorder.js';
import { createPhoneTools } from '../src/tools.js';

function tempCaseDir() {
  return mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-recorder-'));
}

function makeFakeAdbForRecording() {
  const node = {
    index: 0,
    text: '= 56',
    description: '',
    resourceId: 'test:result',
    className: 'android.widget.TextView',
    packageName: 'com.miui.calculator',
    clickable: false,
    enabled: true,
    bounds: { left: 0, top: 0, right: 100, bottom: 50 },
    center: { x: 50, y: 25 },
  };
  return {
    async resolveSerial(serial?: string) {
      return serial ?? 'fake-1';
    },
    async tapText(serial: string | undefined, text: string) {
      return {
        ok: true,
        serial: serial ?? 'fake-1',
        text,
        xmlPath: 'D:/evidence/ui.xml',
        matchedCount: 1,
        tapped: { x: 10, y: 20, matchedBy: 'text', resourceId: 'test:id', className: 'android.widget.TextView', bounds: node.bounds },
      };
    },
    async dumpUi(serial?: string) {
      return {
        serial: serial ?? 'fake-1',
        xmlPath: 'D:/evidence/assert.xml',
        xmlBytes: 10,
        elementCount: 1,
        nodes: [node],
        elements: [node],
        truncated: false,
      };
    },
  };
}

function execContext() {
  return { signal: new AbortController().signal } as never;
}

function toolByName(tools: ReturnType<typeof createPhoneTools>, name: string) {
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) throw new Error(`Missing tool ${name}`);
  return tool;
}

describe('CaseRecorder', () => {
  it('records actions, requires assertions, and writes a valid YAML case', async () => {
    const casesDir = tempCaseDir();
    const recorder = new CaseRecorder(casesDir);
    const start = recorder.start({ id: 'TC-GEN-001', name: 'generated case', tags: ['generated'] });
    expect(start).toMatchObject({ active: true, caseId: 'TC-GEN-001' });

    const startStep: CaseStep = {
      action: 'startApp',
      packageName: 'com.miui.calculator',
      retry: 0,
      retryDelayMs: 250,
    };
    const tapStep: CaseStep = {
      action: 'tapText',
      text: '7',
      exact: true,
      retry: 0,
      retryDelayMs: 250,
    };
    recorder.record(startStep);
    recorder.record(tapStep);

    await expect(recorder.finish()).rejects.toThrow(/no assertions/i);
    expect(recorder.status()).toMatchObject({ active: true, stepCount: 2, assertionCount: 0 });

    recorder.record({
      action: 'assertText',
      text: '= 56',
      exact: true,
      timeoutMs: 5000,
      pollMs: 300,
      retry: 0,
      retryDelayMs: 250,
    });

    const result = await recorder.finish();
    expect(result.casePath).toContain('TC-GEN-001.yaml');
    expect(result.warnings).toEqual([]);
    expect(recorder.status().active).toBe(false);

    const parsed = parseCaseYaml(readFileSync(result.casePath, 'utf8'));
    expect(parsed.id).toBe('TC-GEN-001');
    expect(parsed.source).toBe('recorder');
    expect(parsed.tags).toEqual(['generated']);
    expect(parsed.steps).toHaveLength(3);
  });

  it('refuses to overwrite without explicit permission and supports cancel', async () => {
    const casesDir = tempCaseDir();
    const recorder = new CaseRecorder(casesDir);
    recorder.start({ id: 'TC-GEN-002', name: 'first' });
    recorder.record({ action: 'sleep', ms: 1, retry: 0, retryDelayMs: 250 });
    const first = await recorder.finish({ allowNoAssertions: true });
    expect(first.warnings[0]).toMatch(/no assertions/i);

    recorder.start({ id: 'TC-GEN-002', name: 'second' });
    recorder.record({ action: 'sleep', ms: 1, retry: 0, retryDelayMs: 250 });
    await expect(recorder.finish({ allowNoAssertions: true })).rejects.toThrow(/already exists/i);

    expect(recorder.cancel()).toEqual({ active: false });
    expect(recorder.status()).toEqual({ active: false });
    await expect(recorder.finish()).rejects.toThrow(/no case draft/i);
  });
});

describe('recording through phone tools', () => {
  it('auto-records successful actions and assertions into the active draft', async () => {
    const casesDir = tempCaseDir();
    const recorder = new CaseRecorder(casesDir);
    const tools = createPhoneTools(makeFakeAdbForRecording() as never, recorder);

    recorder.start({ id: 'TC-GEN-003', name: 'tool-recorded case' });
    await (toolByName(tools, 'phone_tap_text') as { execute: Function }).execute(
      { text: '7', exact: true },
      execContext(),
    );
    await (toolByName(tools, 'phone_assert_text') as { execute: Function }).execute(
      { text: '= 56', exact: true, timeoutMs: 500, pollMs: 50 },
      execContext(),
    );

    const status = recorder.status();
    expect(status).toMatchObject({ active: true, stepCount: 2, assertionCount: 1 });

    const result = await recorder.finish();
    const parsed = parseCaseYaml(readFileSync(result.casePath, 'utf8'));
    expect(parsed.steps.map((step) => step.action)).toEqual(['tapText', 'assertText']);
    expect(parsed.steps[0]).toMatchObject({ text: '7', exact: true });
    expect(parsed.steps[1]).toMatchObject({ text: '= 56', exact: true });
  });
});
