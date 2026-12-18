import os from 'node:os';
import path from 'node:path';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CaseDraftService } from '../src/case-drafts.js';
import { parseCaseYaml } from '../src/cases.js';
import { RunStore } from '../src/store.js';

const existingCase = `
id: TC-EXISTING
name: 已有关联用例
requirementIds: [REQ-1]
steps:
  - action: screenshot
`;

describe('CaseDraftService', () => {
  it('creates drafts only for uncovered requirements and is idempotent', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-drafts-'));
    const casesDir = path.join(dir, 'cases');
    const store = await RunStore.open(path.join(dir, 'runs.sqlite'));
    await store.upsertRequirement({ id: 'REQ-1', title: '已覆盖需求', priority: 'P1' });
    await store.upsertRequirement({ id: 'REQ-2', title: '未覆盖需求', acceptanceCriteria: ['首页显示正确'] });
    mkdirSync(casesDir, { recursive: true });
    writeFileSync(path.join(casesDir, 'existing.yaml'), existingCase);

    const service = new CaseDraftService(
      { getStore: async () => store },
      { casesDir },
    );
    const first = await service.generate();
    expect(first.created).toHaveLength(1);
    expect(first.created[0]?.requirementId).toBe('REQ-2');
    expect(first.created[0]?.casePath).toContain('TC-REQ-2.yaml');

    const generated = parseCaseYaml(readFileSync(first.created[0]?.casePath as string, 'utf8'));
    expect(generated).toMatchObject({
      id: 'TC-REQ-2',
      requirementIds: ['REQ-2'],
      source: 'requirement-draft',
      tags: ['draft', 'from-requirement'],
    });
    expect(generated.steps.map((step) => step.action)).toEqual(['screenshot', 'assertText']);
    expect(generated.steps[1]).toMatchObject({ text: '待补充预期结果' });

    const second = await service.generate();
    expect(second.created).toHaveLength(0);
    expect(second.skipped).toHaveLength(1);
    expect(second.skipped[0]?.requirementId).toBe('REQ-2');

    const targeted = await service.generate({ requirementIds: ['REQ-1', 'REQ-MISSING'] });
    expect(targeted.created).toHaveLength(1);
    expect(targeted.created[0]?.requirementId).toBe('REQ-1');
    expect(targeted.warnings.some((warning) => warning.includes('REQ-MISSING'))).toBe(true);

    await expect(service.generate({ requirementIds: ['REQ-1'] })).resolves.toMatchObject({ created: [] });
  });

  it('fails when no requirements have been imported', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-drafts-empty-'));
    const store = await RunStore.open(path.join(dir, 'runs.sqlite'));
    const service = new CaseDraftService({ getStore: async () => store }, { casesDir: path.join(dir, 'cases') });
    await expect(service.generate()).rejects.toThrow(/Import requirements/);
  });
});
