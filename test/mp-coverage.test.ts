import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { evaluateCoverageThresholds, instrumentMiniProgramProject, normalizeRawCoverage, summarizeMiniProgramCoverage } from '../src/mp-coverage.js';

describe('mini program source instrumentation', () => {
  it('instruments a copy, leaves the source untouched, and summarizes line/branch coverage', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-mp-cov-'));
    const source = path.join(dir, 'source');
    mkdirSync(path.join(source, 'pages', 'index'), { recursive: true });
    writeFileSync(path.join(source, 'project.config.json'), JSON.stringify({ appid: 'wx123', projectname: 'demo' }));
    const originalCode = [
      'function calc(n) {',
      '  if (n > 0) {',
      '    return n * 2;',
      '  }',
      '  return 0;',
      '}',
      'module.exports = { calc };',
      '',
    ].join('\n');
    writeFileSync(path.join(source, 'pages', 'index', 'index.js'), originalCode);
    writeFileSync(path.join(source, 'README.txt'), 'not code');

    const prepared = await instrumentMiniProgramProject({ projectPath: source }, path.join(dir, 'data'));
    expect(prepared.fileCount).toBe(1);
    expect(prepared.instrumentedPath).not.toBe(source);
    expect(prepared.instrumentedFiles).toEqual(['pages/index/index.js']);
    expect(readFileSync(path.join(source, 'pages', 'index', 'index.js'), 'utf8')).toBe(originalCode);
    const instrumented = readFileSync(
      path.join(prepared.instrumentedPath, 'pages', 'index', 'index.js'),
      'utf8',
    );
    expect(instrumented).toContain('__coverage__');

    const context = vm.createContext({ module: { exports: {} }, exports: {} });
    vm.runInContext(instrumented, context);
    expect((vm.runInContext('module.exports.calc', context) as (n: number) => number)(3)).toBe(6);
    const coverage = vm.runInContext('globalThis.__coverage__', context) as Record<string, unknown>;
    const summary = summarizeMiniProgramCoverage(coverage, {
      instrumentedRoot: prepared.instrumentedPath,
      sourceRoot: source,
    });

    expect(summary.fileCount).toBe(1);
    expect(summary.files[0]?.file).toBe('pages/index/index.js');
    expect(summary.lines.total).toBeGreaterThan(0);
    expect(summary.branches.total).toBeGreaterThan(0);
    expect(summary.lines.pct).toBeLessThan(100);
    expect(summary.branches.pct).toBeLessThan(100);
  });

  it('rejects a project without project.config.json', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-mp-bad-'));
    await expect(instrumentMiniProgramProject({ projectPath: dir }, path.join(dir, 'data')))
      .rejects.toThrow(/project\.config\.json/);
  });

  it('normalizes raw coverage keys and evaluates thresholds', () => {
    const raw = {
      'D:/data/mp-instrumented/demo-1/pages/index/index.js': { path: 'x', statementMap: {}, s: {} },
      'D:/data/mp-instrumented/demo-1/app.js': { path: 'y', statementMap: {}, s: {} },
    };
    const normalized = normalizeRawCoverage(raw, 'D:/data/mp-instrumented/demo-1');
    expect(Object.keys(normalized).sort()).toEqual(['app.js', 'pages/index/index.js']);

    const summary = {
      lines: { total: 10, covered: 6, pct: 60 },
      statements: { total: 10, covered: 6, pct: 60 },
      functions: { total: 4, covered: 2, pct: 50 },
      branches: { total: 4, covered: 1, pct: 25 },
    };
    expect(evaluateCoverageThresholds(summary, { lines: 50, branches: 20 }).passed).toBe(true);
    const gate = evaluateCoverageThresholds(summary, { lines: 80, branches: 20 });
    expect(gate.passed).toBe(false);
    expect(gate.checks.find((check) => check.metric === 'lines')?.passed).toBe(false);
    expect(gate.checks.find((check) => check.metric === 'branches')?.passed).toBe(true);
  });
});
