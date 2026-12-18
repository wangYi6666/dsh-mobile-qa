import os from 'node:os';
import path from 'node:path';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CoverageService } from '../src/coverage.js';
import { RunStore } from '../src/store.js';
import { WhiteboxService } from '../src/whitebox.js';

function makeProject(dir: string): string {
  const projectRoot = path.join(dir, 'whitebox-project');
  mkdirSync(projectRoot, { recursive: true });
  writeFileSync(
    path.join(projectRoot, 'package.json'),
    JSON.stringify({
      name: 'whitebox-demo',
      scripts: { test: 'node test.js' },
    }),
  );
  writeFileSync(
    path.join(projectRoot, 'test.js'),
    [
      "const fs = require('node:fs');",
      "fs.mkdirSync('coverage', { recursive: true });",
      "fs.writeFileSync('coverage/coverage-summary.json', JSON.stringify({",
      '  total: {',
      '    lines: { total: 10, covered: 8, pct: 80 },',
      '    statements: { total: 10, covered: 8, pct: 80 },',
      '    functions: { total: 2, covered: 1, pct: 50 },',
      '    branches: { total: 4, covered: 2, pct: 50 },',
      '  },',
      '}));',
      "console.log('whitebox test ok');",
    ].join('\n'),
  );
  return projectRoot;
}

describe('WhiteboxService', () => {
  it('runs an allowlisted package script, imports coverage and persists the run', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-whitebox-'));
    const projectRoot = makeProject(dir);
    const store = await RunStore.open(path.join(dir, 'runs.sqlite'));
    const coverage = new CoverageService({ getStore: async () => store });
    const service = new WhiteboxService({ getStore: async () => store }, coverage);

    const result = await service.runTests({
      projectRoot,
      args: ['--coverage'],
      coverage: true,
    });
    expect(result.run).toMatchObject({
      projectName: 'whitebox-demo',
      projectRoot,
      scriptName: 'test',
      args: ['--coverage'],
      exitCode: 0,
    });
    expect(result.run.command).toContain('run test');
    expect(result.run.command).toContain('--coverage');
    expect(result.run.stdoutTail).toContain('whitebox test ok');
    expect(result.run.coverageSnapshotId).toBe(result.coverage?.id);
    expect(result.coverage).toMatchObject({
      projectName: 'whitebox-demo',
      lines: { pct: 80 },
      branches: { pct: 50 },
    });

    const runs = await service.listRuns({ projectName: 'whitebox-demo' });
    expect(runs).toHaveLength(1);
    expect(runs[0]?.id).toBe(result.run.id);
  });

  it('rejects undefined scripts and unsafe arguments before execution', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-whitebox-invalid-'));
    const projectRoot = makeProject(dir);
    const store = await RunStore.open(path.join(dir, 'runs.sqlite'));
    const coverage = new CoverageService({ getStore: async () => store });
    const service = new WhiteboxService({ getStore: async () => store }, coverage);

    await expect(service.runTests({ projectRoot, scriptName: 'missing' })).rejects.toThrow(
      /not defined in package.json/,
    );
    await expect(service.runTests({ projectRoot, args: ['--x;rm'] })).rejects.toThrow(
      /Unsafe or unsupported test argument/,
    );
    expect((await store.listProjectTestRuns()).length).toBe(0);
  });
});
