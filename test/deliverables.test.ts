import ExcelJS from 'exceljs';
import os from 'node:os';
import path from 'node:path';
import { mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { access, readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { CoverageService } from '../src/coverage.js';
import { DefectService } from '../src/defects.js';
import { DeliverableService } from '../src/deliverables.js';
import { RequirementService } from '../src/requirements.js';
import { RunStore } from '../src/store.js';

function tempDir(prefix: string) {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

const caseOne = `
id: TC-ONE
name: 已有用例
module: 模块A
requirementIds: [REQ-1]
priority: P1
type: functional
preconditions: [已连接设备]
steps:
  - action: startApp
    packageName: com.example.app
  - action: assertApp
    packageName: com.example.app
`;

const caseTwo = `
id: TC-TWO
name: 未关联需求的用例
module: 模块B
priority: P2
type: smoke
steps:
  - action: tap
    x: 10
    y: 20
  - action: assertText
    text: 成功
`;

async function createStoreWithRuns(baseDir: string) {
  const store = await RunStore.open(path.join(baseDir, 'runs.sqlite'));
  const evidenceDir = path.join(baseDir, 'evidence');
  mkdirSync(evidenceDir, { recursive: true });
  const evidenceFile = path.join(evidenceDir, 'failure.png');
  writeFileSync(evidenceFile, 'fake evidence');

  const passedRun = await store.createRun({
    caseId: 'TC-ONE',
    caseName: '已有用例',
    serial: 'device-1',
    totalSteps: 1,
    metadata: { priority: 'P1', type: 'functional' },
  });
  await store.addStepResult({
    runId: passedRun.id,
    stepIndex: 0,
    action: 'startApp',
    status: 'passed',
    startedAt: '2026-12-18T00:00:00.000Z',
    endedAt: '2026-12-18T00:00:01.000Z',
    durationMs: 1000,
    evidence: [{ kind: 'ui', path: evidenceFile }],
  });
  await store.finishRun({ runId: passedRun.id, status: 'passed', endedAt: '2026-12-18T00:00:02.000Z' });

  const failedRun = await store.createRun({
    caseId: 'TC-TWO',
    caseName: '未关联需求的用例',
    serial: 'device-1',
    totalSteps: 2,
    metadata: { priority: 'P2', type: 'smoke' },
  });
  await store.addStepResult({
    runId: failedRun.id,
    stepIndex: 0,
    action: 'tap',
    status: 'passed',
    startedAt: '2026-12-18T00:00:03.000Z',
    endedAt: '2026-12-18T00:00:04.000Z',
    durationMs: 1000,
  });
  await store.addStepResult({
    runId: failedRun.id,
    stepIndex: 1,
    action: 'assertText',
    status: 'failed',
    startedAt: '2026-12-18T00:00:04.000Z',
    endedAt: '2026-12-18T00:00:05.000Z',
    durationMs: 1000,
    message: 'Text "成功" was not found.',
    evidence: [{ kind: 'failure-screenshot', path: evidenceFile }],
  });
  await store.finishRun({
    runId: failedRun.id,
    status: 'failed',
    endedAt: '2026-12-18T00:00:06.000Z',
    error: { code: 'TEXT_NOT_FOUND', message: 'Text "成功" was not found.' },
  });

  const miniRun = await store.createRun({
    caseId: 'TC-ONE',
    caseName: '已有用例',
    serial: 'devtools',
    totalSteps: 2,
    metadata: { priority: 'P1', type: 'functional' },
  });
  await store.addStepResult({
    runId: miniRun.id,
    stepIndex: 0,
    action: 'devtools',
    description: '确认登录页',
    status: 'passed',
    startedAt: '2026-12-18T00:00:07.000Z',
    endedAt: '2026-12-18T00:00:08.000Z',
    durationMs: 1000,
    message: 'Page is pages/login/login.',
    details: {
      command: 'assertPage',
      assertion: true,
      pageSnapshot: { path: 'pages/login/login', query: {}, data: { loading: false } },
    },
  });
  await store.addStepResult({
    runId: miniRun.id,
    stepIndex: 1,
    action: 'devtools',
    description: '点击用户协议',
    status: 'passed',
    startedAt: '2026-12-18T00:00:08.000Z',
    endedAt: '2026-12-18T00:00:09.000Z',
    durationMs: 1000,
    details: {
      command: 'tap',
      pageSnapshot: { path: 'pages/agreement/agreement', query: { type: 'user' }, data: {} },
    },
  });
  await store.finishRun({ runId: miniRun.id, status: 'passed', endedAt: '2026-12-18T00:00:10.000Z' });

  return { passedRun, failedRun, miniRun, evidenceFile };
}

describe('DeliverableService', () => {
  it('generates a client delivery package with Excel, Word, YAML and evidence', async () => {
    const baseDir = tempDir('ai-phone-qa-deliverable-');
    const casesDir = path.join(baseDir, 'cases');
    const deliverablesDir = path.join(baseDir, 'deliverables');
    mkdirSync(casesDir, { recursive: true });
    writeFileSync(path.join(casesDir, 'one.yaml'), caseOne);
    writeFileSync(path.join(casesDir, 'two.yaml'), caseTwo);
    const { passedRun, failedRun, miniRun, evidenceFile } = await createStoreWithRuns(baseDir);
    const store = await RunStore.open(path.join(baseDir, 'runs.sqlite'));

    const runApi = {
      listRuns: (limit?: number) => store.listRuns(limit),
      getRun: (runId: string) => store.getRun(runId),
    };
    const defectService = new DefectService({
      getStore: async () => store,
      getRun: runApi.getRun,
    });
    const createdDefect = await defectService.createFromRun({ runId: failedRun.id });
    expect(createdDefect.defect.id).toBe('BUG-0001');
    await store.createPerformanceSample({
      serial: 'device-1',
      packageName: 'com.example.app',
      capturedAt: '2026-12-18T00:00:00.000Z',
      runId: passedRun.id,
      pssKb: 45676,
      cpuPercent: 3.2,
      jankyPercent: 28.37,
    });
    const performanceApi = {
      list: (filter?: { limit?: number }) => store.listPerformanceSamples({ limit: filter?.limit }),
    };
    const requirementsDir = path.join(baseDir, 'requirements');
    mkdirSync(requirementsDir, { recursive: true });
    writeFileSync(
      path.join(requirementsDir, 'requirements.yaml'),
      [
        'version: 1',
        'requirements:',
        '  - id: REQ-1',
        '    title: 已有需求',
        '    acceptanceCriteria:',
        '      - 应用能正常启动',
        '  - id: REQ-2',
        '    title: 尚未覆盖的需求',
      ].join('\n'),
    );
    const requirementService = new RequirementService(
      { getStore: async () => store },
      requirementsDir,
    );
    await requirementService.importFile('requirements.yaml');
    const coverageProject = path.join(baseDir, 'coverage-project');
    mkdirSync(path.join(coverageProject, 'coverage'), { recursive: true });
    writeFileSync(path.join(coverageProject, 'package.json'), JSON.stringify({ name: 'coverage-demo' }));
    writeFileSync(
      path.join(coverageProject, 'coverage', 'coverage-summary.json'),
      JSON.stringify({
        total: {
          lines: { total: 10, covered: 8, pct: 80 },
          statements: { total: 10, covered: 8, pct: 80 },
          functions: { total: 2, covered: 1, pct: 50 },
          branches: { total: 4, covered: 2, pct: 50 },
        },
        'src/index.js': {
          lines: { total: 10, covered: 8, pct: 80 },
          statements: { total: 10, covered: 8, pct: 80 },
          functions: { total: 2, covered: 1, pct: 50 },
          branches: { total: 4, covered: 2, pct: 50 },
        },
      }),
    );
    const coverageService = new CoverageService({ getStore: async () => store });
    await coverageService.importSummary({ projectRoot: coverageProject });
    const service = new DeliverableService(
      runApi,
      { casesDir, deliverablesDir },
      defectService,
      performanceApi,
      requirementService,
      coverageService,
    );

    const result = await service.generate({
      projectName: '示例项目',
      version: 'v1.2.3',
      runIds: [passedRun.id, failedRun.id, miniRun.id],
      includeEvidence: true,
      outputName: 'demo-delivery',
    });

    expect(result.packageDir).toContain('demo-delivery');
    expect(result.summary).toMatchObject({
      caseCount: 2,
      runCount: 3,
      defectCandidateCount: 1,
      performanceSampleCount: 1,
      requirementCount: 2,
      coverageSnapshotCount: 1,
    });
    expect(result.warnings).toEqual([]);

    for (const relative of [
      '01_测试计划.docx',
      '02_测试用例.xlsx',
      '03_测试执行记录.xlsx',
      '04_缺陷清单.xlsx',
      '05_测试总结报告.docx',
      '06_需求追踪矩阵.xlsx',
      '08_性能分析报告.docx',
      '09_性能采样数据.xlsx',
      '10_白盒覆盖率报告.docx',
      '11_白盒覆盖率数据.xlsx',
      '12_小程序白盒记录.xlsx',
      'README.md',
      'manifest.json',
      '07_自动化脚本/cases/one.yaml',
      '07_自动化脚本/cases/two.yaml',
    ]) {
      await expect(access(path.join(result.packageDir, relative))).resolves.toBeUndefined();
    }
    await expect(access(path.join(result.packageDir, 'evidence', passedRun.id))).resolves.toBeUndefined();
    await expect(access(result.zipPath)).resolves.toBeUndefined();
    const zipStat = await readFile(result.zipPath);
    expect(zipStat.length).toBeGreaterThan(100);
    await expect(access(evidenceFile)).resolves.toBeUndefined();

    const caseWorkbook = new ExcelJS.Workbook();
    await caseWorkbook.xlsx.readFile(path.join(result.packageDir, '02_测试用例.xlsx'));
    expect(caseWorkbook.worksheets.map((sheet) => sheet.name)).toEqual(['测试用例']);
    const caseSheet = caseWorkbook.getWorksheet('测试用例');
    expect(caseSheet?.rowCount).toBe(3);
    expect(caseSheet?.getRow(2).getCell(1).value).toBe('TC-ONE');
    expect(caseSheet?.getRow(2).getCell(13).value).toBe('REQ-1');

    const executionWorkbook = new ExcelJS.Workbook();
    await executionWorkbook.xlsx.readFile(path.join(result.packageDir, '03_测试执行记录.xlsx'));
    expect(executionWorkbook.worksheets.map((sheet) => sheet.name)).toEqual(['运行汇总', '步骤明细']);
    expect(executionWorkbook.getWorksheet('运行汇总')?.rowCount).toBe(4);
    expect(executionWorkbook.getWorksheet('步骤明细')?.rowCount).toBe(6);

    const defectWorkbook = new ExcelJS.Workbook();
    await defectWorkbook.xlsx.readFile(path.join(result.packageDir, '04_缺陷清单.xlsx'));
    expect(defectWorkbook.getWorksheet('缺陷清单')?.rowCount).toBe(2);
    expect(defectWorkbook.getWorksheet('缺陷清单')?.getRow(2).getCell(1).value).toBe('BUG-0001');

    const requirementWorkbook = new ExcelJS.Workbook();
    await requirementWorkbook.xlsx.readFile(path.join(result.packageDir, '06_需求追踪矩阵.xlsx'));
    const requirementSheet = requirementWorkbook.getWorksheet('需求追踪矩阵');
    expect(requirementSheet?.rowCount).toBe(4);
    expect(requirementSheet?.getRow(2).getCell(2).value).toBe('已有需求');
    expect(requirementSheet?.getRow(3).getCell(9).value).toBe('未覆盖');

    const performanceWorkbook = new ExcelJS.Workbook();
    await performanceWorkbook.xlsx.readFile(path.join(result.packageDir, '09_性能采样数据.xlsx'));
    expect(performanceWorkbook.getWorksheet('性能采样')?.rowCount).toBe(2);

    const coverageWorkbook = new ExcelJS.Workbook();
    await coverageWorkbook.xlsx.readFile(path.join(result.packageDir, '11_白盒覆盖率数据.xlsx'));
    expect(coverageWorkbook.getWorksheet('覆盖率汇总')?.rowCount).toBe(2);
    expect(coverageWorkbook.getWorksheet('文件覆盖率明细')?.rowCount).toBe(2);
    expect(coverageWorkbook.getWorksheet('文件覆盖率明细')?.getRow(2).getCell(3).value).toBe('src/index.js');

    const miniWorkbook = new ExcelJS.Workbook();
    await miniWorkbook.xlsx.readFile(path.join(result.packageDir, '12_小程序白盒记录.xlsx'));
    expect(miniWorkbook.worksheets.map((sheet) => sheet.name)).toEqual(['小程序运行', '断言与步骤', '页面数据快照']);
    expect(miniWorkbook.getWorksheet('小程序运行')?.rowCount).toBe(2);
    expect(miniWorkbook.getWorksheet('断言与步骤')?.rowCount).toBe(3);
    expect(miniWorkbook.getWorksheet('断言与步骤')?.getRow(2).getCell(6).value).toBe('确认登录页');
    expect(miniWorkbook.getWorksheet('页面数据快照')?.rowCount).toBe(3);
    expect(miniWorkbook.getWorksheet('页面数据快照')?.getRow(3).getCell(7).value).toBe('pages/agreement/agreement');

    const summary = JSON.parse(await readFile(path.join(result.packageDir, 'manifest.json'), 'utf8')) as {
      caseCount: number;
      files: string[];
    };
    expect(summary.caseCount).toBe(2);
    expect(summary.files).toContain('02_测试用例.xlsx');
  });
});
