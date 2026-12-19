import os from 'node:os';
import path from 'node:path';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CoverageService, parseCoverageSummary } from '../src/coverage.js';
import { RunStore } from '../src/store.js';

const metric = (total: number, covered: number) => ({
  total,
  covered,
  skipped: total - covered,
  pct: Number(((covered / total) * 100).toFixed(2)),
});

const summary = {
  total: {
    lines: metric(100, 80),
    statements: metric(120, 90),
    functions: metric(20, 15),
    branches: metric(40, 20),
  },
  'miniprogram/pages/index.js': {
    lines: metric(50, 40),
    statements: metric(60, 45),
    functions: metric(10, 8),
    branches: metric(20, 10),
  },
  'miniprogram/utils/calc.js': {
    lines: metric(50, 40),
    statements: metric(60, 45),
    functions: metric(10, 7),
    branches: metric(20, 10),
  },
};

describe('coverage parsing', () => {
  it('reads total metrics and file count from coverage-summary.json', () => {
    const parsed = parseCoverageSummary(JSON.stringify(summary));
    expect(parsed).toEqual({
      lines: { total: 100, covered: 80, skipped: 20, pct: 80 },
      statements: { total: 120, covered: 90, skipped: 30, pct: 75 },
      functions: { total: 20, covered: 15, skipped: 5, pct: 75 },
      branches: { total: 40, covered: 20, skipped: 20, pct: 50 },
      fileCount: 2,
      details: [
        {
          file: 'miniprogram/pages/index.js',
          lines: { total: 50, covered: 40, pct: 80 },
          statements: { total: 60, covered: 45, pct: 75 },
          functions: { total: 10, covered: 8, pct: 80 },
          branches: { total: 20, covered: 10, pct: 50 },
        },
        {
          file: 'miniprogram/utils/calc.js',
          lines: { total: 50, covered: 40, pct: 80 },
          statements: { total: 60, covered: 45, pct: 75 },
          functions: { total: 10, covered: 7, pct: 70 },
          branches: { total: 20, covered: 10, pct: 50 },
        },
      ],
    });
  });

  it('rejects malformed coverage data', () => {
    expect(() => parseCoverageSummary('{}')).toThrow(/Coverage summary must contain/);
    expect(() => parseCoverageSummary('not json')).toThrow(/not valid JSON/);
  });
});

describe('CoverageService', () => {
  it('imports coverage, derives the project name and lists snapshots', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-coverage-'));
    const projectRoot = path.join(dir, 'mini-program');
    mkdirSync(path.join(projectRoot, 'coverage'), { recursive: true });
    writeFileSync(path.join(projectRoot, 'package.json'), JSON.stringify({ name: 'demo-mini-program' }));
    writeFileSync(path.join(projectRoot, 'coverage', 'coverage-summary.json'), JSON.stringify(summary));

    const store = await RunStore.open(path.join(dir, 'runs.sqlite'));
    const service = new CoverageService({ getStore: async () => store });
    const snapshot = await service.importSummary({ projectRoot });
    expect(snapshot).toMatchObject({
      projectName: 'demo-mini-program',
      projectRoot,
      fileCount: 2,
      lines: { pct: 80 },
      branches: { pct: 50 },
    });
    expect(snapshot.summaryPath).toContain(path.join('coverage', 'coverage-summary.json'));

    const listed = await service.list({ projectName: 'demo-mini-program', limit: 10 });
    expect(listed).toHaveLength(1);
    expect(await service.list({ projectName: 'other' })).toHaveLength(0);
    await expect(service.importSummary({ projectRoot: path.join(dir, 'missing') })).rejects.toThrow(
      /Coverage summary not found/,
    );
  });
});
