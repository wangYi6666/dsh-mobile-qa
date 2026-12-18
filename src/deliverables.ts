import AdmZip from 'adm-zip';
import { Document, HeadingLevel, Packer, Paragraph } from 'docx';
import ExcelJS from 'exceljs';
import { access, copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  caseExpectedResults,
  formatCaseStep as formatStep,
  formatCaseSteps as formatSteps,
  parseCaseYaml,
  type TestCase,
} from './cases.js';
import type {
  CoverageSnapshot,
  DefectRecord,
  EvidenceRecord,
  PerformanceSample,
  RequirementRecord,
  RunDetails,
  RunRecord,
} from './store.js';

export interface DeliverableRunApi {
  listRuns(limit?: number): Promise<RunRecord[]>;
  getRun(runId: string): Promise<RunDetails | null>;
}

export interface DeliverableDefectApi {
  list(filter?: { limit?: number }): Promise<DefectRecord[]>;
}

export interface DeliverablePerformanceApi {
  list(filter?: { limit?: number }): Promise<PerformanceSample[]>;
}

export interface DeliverableRequirementApi {
  list(limit?: number): Promise<RequirementRecord[]>;
}

export interface DeliverableCoverageApi {
  list(filter?: { limit?: number }): Promise<CoverageSnapshot[]>;
}

export interface DeliverableConfig {
  casesDir: string;
  deliverablesDir: string;
}

export interface GenerateDeliverablesInput {
  projectName?: string;
  version?: string;
  runIds?: string[];
  limit?: number;
  includeEvidence?: boolean;
  outputName?: string;
}

export interface DeliverableSummary {
  caseCount: number;
  runCount: number;
  defectCandidateCount: number;
  performanceSampleCount: number;
  requirementCount: number;
  coverageSnapshotCount: number;
  warningCount: number;
}

export interface GenerateDeliverablesResult {
  packageDir: string;
  zipPath: string;
  files: string[];
  summary: DeliverableSummary;
  warnings: string[];
}

interface DefectCandidate {
  id: string;
  title: string;
  severity: string;
  status: string;
  caseId: string;
  caseName: string;
  runId: string;
  stepIndex: number;
  serial: string;
  expected: string;
  actual: string;
  steps: string;
  evidence: string;
  analysis: string;
}

function sanitizeFilePart(value: string): string {
  const sanitized = value.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/\s+/g, '_').trim();
  return sanitized.slice(0, 100) || 'delivery';
}

function timestampForName(date = new Date()): string {
  return date.toISOString().replace(/[:.]/g, '-');
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

async function walkYamlFiles(dir: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walkYamlFiles(full)));
    } else if (entry.isFile() && /\.(ya?ml)$/i.test(entry.name)) {
      files.push(full);
    }
  }
  return files.sort();
}

function latestRunForCase(caseId: string, runs: RunDetails[]): RunDetails | undefined {
  return runs
    .filter((run) => run.caseId === caseId)
    .sort((left, right) => right.startedAt.localeCompare(left.startedAt))[0];
}

function expectedResults(testCase: TestCase | undefined): string {
  return testCase ? caseExpectedResults(testCase) : '';
}

function formatEvidence(evidence: EvidenceRecord[]): string {
  return evidence.map((entry) => entry.path).join('\n');
}

function styleHeader(row: ExcelJS.Row): void {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1F4E78' },
  };
  row.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  row.height = 26;
}

function styleSheet(sheet: ExcelJS.Worksheet, columnCount: number): void {
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  styleHeader(sheet.getRow(1));
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber > 1) {
      row.alignment = { vertical: 'top', wrapText: true };
    }
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.alignment = { ...cell.alignment, vertical: 'top', wrapText: true };
    });
  });
  sheet.getRow(1).eachCell({ includeEmpty: true }, (cell, column) => {
    if (column <= columnCount) cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });
}

function addSheet(
  workbook: ExcelJS.Workbook,
  name: string,
  columns: Array<{ header: string; key: string; width: number }>,
  rows: Array<Record<string, string | number>>,
): ExcelJS.Worksheet {
  const sheet = workbook.addWorksheet(name);
  sheet.columns = columns;
  for (const row of rows) sheet.addRow(row);
  styleSheet(sheet, columns.length);
  return sheet;
}

async function addDocumentParagraphs(children: Paragraph[], paragraphs: string[]): Promise<void> {
  for (const text of paragraphs) children.push(new Paragraph({ text }));
}

async function writeTestPlanDocx(
  filePath: string,
  input: {
    projectName: string;
    version: string;
    generatedAt: string;
    cases: TestCase[];
    runs: RunDetails[];
    defectCount: number;
    warnings: string[];
  },
): Promise<void> {
  const children: Paragraph[] = [];
  children.push(new Paragraph({ text: `${input.projectName} AI 真机测试计划`, heading: HeadingLevel.TITLE }));
  children.push(new Paragraph({ text: `项目版本：${input.version}` }));
  children.push(new Paragraph({ text: `生成时间：${input.generatedAt}` }));
  children.push(new Paragraph({ text: '生成工具：DeepSeek Harness dsh-mobile-qa 插件' }));

  children.push(new Paragraph({ text: '1. 测试目标', heading: HeadingLevel.HEADING_1 }));
  await addDocumentParagraphs(children, [
    '使用 AI 真机测试插件对 Android 真机上的目标应用/微信小程序执行功能、异常、UI 和回归测试。',
    '测试过程自动记录操作步骤、运行结果和证据，并据此生成测试用例及交付文档。',
    '本计划中的自动生成内容需要测试人员结合需求、业务规则和实际环境审核。',
  ]);

  children.push(new Paragraph({ text: '2. 测试范围与用例', heading: HeadingLevel.HEADING_1 }));
  const typeCounts = new Map<string, number>();
  const priorityCounts = new Map<string, number>();
  for (const testCase of input.cases) {
    typeCounts.set(testCase.type, (typeCounts.get(testCase.type) ?? 0) + 1);
    priorityCounts.set(testCase.priority, (priorityCounts.get(testCase.priority) ?? 0) + 1);
  }
  await addDocumentParagraphs(children, [
    `测试用例总数：${input.cases.length}`,
    `用例类型分布：${[...typeCounts.entries()].map(([key, value]) => `${key}=${value}`).join('，') || '无'}`,
    `用例优先级分布：${[...priorityCounts.entries()].map(([key, value]) => `${key}=${value}`).join('，') || '无'}`,
  ]);
  if (input.cases.length > 0) {
    for (const testCase of input.cases) {
      children.push(new Paragraph({
        text: `${testCase.id} ${testCase.name}（${testCase.priority}/${testCase.type}）`,
        bullet: { level: 0 },
      }));
    }
  }

  children.push(new Paragraph({ text: '3. 测试环境', heading: HeadingLevel.HEADING_1 }));
  const serials = [...new Set(input.runs.map((run) => run.serial).filter((value): value is string => Boolean(value)))];
  await addDocumentParagraphs(children, [
    `执行设备：${serials.length > 0 ? serials.join('，') : '尚未提供执行记录'}`,
    '测试端：DeepSeek Harness + dsh-mobile-qa 插件 + Google ADB Platform Tools',
    '设备连接：Android 无线调试/USB 调试，设备需使用测试账号和测试数据。',
  ]);

  children.push(new Paragraph({ text: '4. 测试策略', heading: HeadingLevel.HEADING_1 }));
  await addDocumentParagraphs(children, [
    'AI 探索：由 AI 通过截图、UI 层级和文本定位理解页面，执行探索流程。',
    '录制沉淀：成功操作和断言可录制为 YAML 用例，供后续重复执行。',
    '自动回归：使用 YAML 用例驱动真实设备执行，记录步骤状态和证据。',
    '断言优先：测试用例应包含可观察的文本或前台应用断言，避免仅记录点击。',
    '失败取证：失败步骤自动保存截图、UI 和 logcat，供人工复核。',
  ]);

  children.push(new Paragraph({ text: '5. 测试执行与缺陷', heading: HeadingLevel.HEADING_1 }));
  const runStatuses = new Map<string, number>();
  for (const run of input.runs) runStatuses.set(run.status, (runStatuses.get(run.status) ?? 0) + 1);
  await addDocumentParagraphs(children, [
    `执行记录总数：${input.runs.length}`,
    `运行状态分布：${[...runStatuses.entries()].map(([key, value]) => `${key}=${value}`).join('，') || '无'}`,
    `缺陷候选数量：${input.defectCount}`,
    '缺陷候选来自失败步骤，必须在交付前由测试人员确认、去重和定级。',
  ]);

  children.push(new Paragraph({ text: '6. 交付物', heading: HeadingLevel.HEADING_1 }));
  await addDocumentParagraphs(children, [
    '测试计划（本文件）',
    '测试用例库（Excel）',
    '测试执行记录（Excel）',
    '缺陷候选清单（Excel）',
    '测试总结报告（Word）',
    '需求追踪矩阵（Excel）',
    'YAML 自动化用例和测试证据附件',
  ]);

  children.push(new Paragraph({ text: '7. 风险与限制', heading: HeadingLevel.HEADING_1 }));
  await addDocumentParagraphs(children, [
    '本阶段尚未包含性能测试数据、白盒覆盖率、iOS 真机和多设备矩阵。',
    'AI 和录制生成的用例需要审核；自动生成文件不替代测试负责人签核。',
    '未覆盖的需求、未执行的用例和未确认的缺陷必须在交付说明中明确。',
    ...input.warnings.map((warning) => `生成警告：${warning}`),
  ]);

  const doc = new Document({
    creator: 'dsh-mobile-qa',
    title: `${input.projectName} AI 真机测试计划`,
    sections: [{ children }],
  });
  await writeFile(filePath, await Packer.toBuffer(doc));
}

async function writeSummaryDocx(
  filePath: string,
  input: {
    projectName: string;
    version: string;
    generatedAt: string;
    cases: TestCase[];
    runs: RunDetails[];
    defects: DefectCandidate[];
  },
): Promise<void> {
  const children: Paragraph[] = [];
  const runCounts = new Map<string, number>();
  for (const run of input.runs) runCounts.set(run.status, (runCounts.get(run.status) ?? 0) + 1);
  const passedRuns = runCounts.get('passed') ?? 0;
  const passRate = input.runs.length > 0 ? ((passedRuns / input.runs.length) * 100).toFixed(1) : '0.0';

  children.push(new Paragraph({ text: `${input.projectName} AI 真机测试总结报告`, heading: HeadingLevel.TITLE }));
  children.push(new Paragraph({ text: `项目版本：${input.version}` }));
  children.push(new Paragraph({ text: `生成时间：${input.generatedAt}` }));

  children.push(new Paragraph({ text: '1. 测试概览', heading: HeadingLevel.HEADING_1 }));
  await addDocumentParagraphs(children, [
    `测试用例总数：${input.cases.length}`,
    `执行记录总数：${input.runs.length}`,
    `执行通过：${passedRuns}`,
    `执行通过率：${passRate}%`,
    `运行状态分布：${[...runCounts.entries()].map(([key, value]) => `${key}=${value}`).join('，') || '无执行记录'}`,
    `缺陷候选数量：${input.defects.length}`,
  ]);

  children.push(new Paragraph({ text: '2. 失败运行', heading: HeadingLevel.HEADING_1 }));
  const failedRuns = input.runs.filter((run) => run.status === 'failed');
  if (failedRuns.length === 0) {
    await addDocumentParagraphs(children, ['本次选定的执行记录中没有失败运行。']);
  } else {
    for (const run of failedRuns) {
      children.push(new Paragraph({
        text: `${run.caseId} ${run.caseName}（Run ${run.id}）：${run.error?.message ?? '运行失败'}`,
        bullet: { level: 0 },
      }));
    }
  }

  children.push(new Paragraph({ text: '3. 缺陷候选', heading: HeadingLevel.HEADING_1 }));
  if (input.defects.length === 0) {
    await addDocumentParagraphs(children, ['本次选定范围内没有自动生成的缺陷候选。']);
  } else {
    for (const defect of input.defects) {
      children.push(new Paragraph({
        text: `${defect.id} [${defect.severity}] ${defect.title}：${defect.actual}`,
        bullet: { level: 0 },
      }));
    }
  }

  children.push(new Paragraph({ text: '4. 结论与建议', heading: HeadingLevel.HEADING_1 }));
  let conclusion = '本报告由工具自动生成，最终交付结论需要测试负责人审核。';
  if (input.runs.length === 0) {
    conclusion = '当前没有测试执行记录，仅生成计划和用例资料，需执行测试后再补充结果。';
  } else if (failedRuns.length > 0) {
    conclusion = '当前存在失败运行和缺陷候选，建议修复后重新执行并更新交付包。';
  } else {
    conclusion = '本次选定范围内的执行记录全部通过，但仍需人工审核用例覆盖、缺陷确认和未执行项。';
  }
  await addDocumentParagraphs(children, [
    conclusion,
    '缺陷候选未经审核前不得作为已确认缺陷对外承诺。',
    '性能测试、白盒测试、iOS 和多设备结果未包含在本报告中，除非后续版本另行生成。',
  ]);

  const doc = new Document({
    creator: 'dsh-mobile-qa',
    title: `${input.projectName} AI 真机测试总结报告`,
    sections: [{ children }],
  });
  await writeFile(filePath, await Packer.toBuffer(doc));
}

async function writePerformanceReportDocx(
  filePath: string,
  input: {
    projectName: string;
    version: string;
    generatedAt: string;
    samples: PerformanceSample[];
  },
): Promise<void> {
  const children: Paragraph[] = [];
  children.push(new Paragraph({ text: `${input.projectName} 性能分析报告`, heading: HeadingLevel.TITLE }));
  children.push(new Paragraph({ text: `项目版本：${input.version}` }));
  children.push(new Paragraph({ text: `生成时间：${input.generatedAt}` }));
  children.push(new Paragraph({ text: '数据来源：Android dumpsys meminfo / gfxinfo / cpuinfo（包级采样）' }));

  children.push(new Paragraph({ text: '1. 指标概览', heading: HeadingLevel.HEADING_1 }));
  await addDocumentParagraphs(children, [
    `性能采样数量：${input.samples.length}`,
    '内存指标来自目标 Android 包的 PSS/RSS/Swap PSS，属于整个进程包的数据。',
    'GPU/帧指标来自 gfxinfo 的累计统计和百分位，包含目标包从启动以来的帧历史。',
    'CPU 百分比来自 cpuinfo 的瞬时采样，可能随负载快速变化。',
  ]);

  if (input.samples.length > 0) {
    const pssValues = input.samples.map((sample) => sample.pssKb).filter((value): value is number => value !== undefined);
    const jankyValues = input.samples.map((sample) => sample.jankyPercent).filter((value): value is number => value !== undefined);
    if (pssValues.length > 0) {
      children.push(new Paragraph({
        text: `PSS 平均值：${(pssValues.reduce((sum, value) => sum + value, 0) / pssValues.length).toFixed(0)} KB；最大值：${Math.max(...pssValues)} KB`,
      }));
    }
    if (jankyValues.length > 0) {
      children.push(new Paragraph({
        text: `Janky frame 平均比例：${(jankyValues.reduce((sum, value) => sum + value, 0) / jankyValues.length).toFixed(2)}%；最大值：${Math.max(...jankyValues).toFixed(2)}%`,
      }));
    }
  }

  children.push(new Paragraph({ text: '2. 采样明细', heading: HeadingLevel.HEADING_1 }));
  for (const sample of input.samples) {
    children.push(new Paragraph({
      text: `${sample.packageName} / ${sample.label ?? '未标注场景'} / ${sample.serial} / ${sample.capturedAt}`,
      heading: HeadingLevel.HEADING_2,
    }));
    await addDocumentParagraphs(children, [
      `PSS: ${sample.pssKb ?? 'N/A'} KB；RSS: ${sample.rssKb ?? 'N/A'} KB；Swap PSS: ${sample.swapPssKb ?? 'N/A'} KB`,
      `CPU: ${sample.cpuPercent ?? 'N/A'}%；总帧数: ${sample.totalFrames ?? 'N/A'}；Janky frames: ${sample.jankyFrames ?? 'N/A'}（${sample.jankyPercent ?? 'N/A'}%）`,
      `帧耗时 P50/P90/P95/P99: ${sample.frameP50Ms ?? 'N/A'}/${sample.frameP90Ms ?? 'N/A'}/${sample.frameP95Ms ?? 'N/A'}/${sample.frameP99Ms ?? 'N/A'} ms`,
      `GPU P50/P90/P95/P99: ${sample.gpuP50Ms ?? 'N/A'}/${sample.gpuP90Ms ?? 'N/A'}/${sample.gpuP95Ms ?? 'N/A'}/${sample.gpuP99Ms ?? 'N/A'} ms`,
    ]);
  }

  children.push(new Paragraph({ text: '3. 归因限制与建议', heading: HeadingLevel.HEADING_1 }));
  await addDocumentParagraphs(children, [
    '微信小程序的性能不能直接等同于 com.tencent.mm 整个进程的性能。',
    '若需要精确的小程序启动、首屏和接口数据，应在小程序测试构建中接入 wx.getPerformance 和自定义埋点。',
    '本报告未设置统一通过阈值；应结合需求、基线版本和多次采样的人工分析判断。',
    '建议在相同设备、相同页面场景、相同网络条件下重复采样后再比较版本。',
  ]);

  const doc = new Document({
    creator: 'dsh-mobile-qa',
    title: `${input.projectName} 性能分析报告`,
    sections: [{ children }],
  });
  await writeFile(filePath, await Packer.toBuffer(doc));
}

async function writePerformanceWorkbook(filePath: string, samples: PerformanceSample[]): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'ai-phone-qa';
  workbook.created = new Date();
  addSheet(
    workbook,
    '性能采样',
    [
      { header: '采样ID', key: 'id', width: 10 },
      { header: '设备', key: 'serial', width: 24 },
      { header: '包名', key: 'packageName', width: 24 },
      { header: '场景标签', key: 'label', width: 20 },
      { header: 'RunId', key: 'runId', width: 30 },
      { header: '用例', key: 'caseId', width: 18 },
      { header: '采集时间', key: 'capturedAt', width: 24 },
      { header: 'PSS(KB)', key: 'pssKb', width: 12 },
      { header: 'RSS(KB)', key: 'rssKb', width: 12 },
      { header: 'Swap PSS(KB)', key: 'swapPssKb', width: 14 },
      { header: 'CPU(%)', key: 'cpuPercent', width: 10 },
      { header: '总帧数', key: 'totalFrames', width: 10 },
      { header: 'Janky帧', key: 'jankyFrames', width: 10 },
      { header: 'Janky(%)', key: 'jankyPercent', width: 10 },
      { header: '帧P50(ms)', key: 'frameP50Ms', width: 12 },
      { header: '帧P90(ms)', key: 'frameP90Ms', width: 12 },
      { header: '帧P95(ms)', key: 'frameP95Ms', width: 12 },
      { header: '帧P99(ms)', key: 'frameP99Ms', width: 12 },
      { header: 'GPUP50(ms)', key: 'gpuP50Ms', width: 12 },
      { header: 'GPUP90(ms)', key: 'gpuP90Ms', width: 12 },
      { header: 'GPUP95(ms)', key: 'gpuP95Ms', width: 12 },
      { header: 'GPUP99(ms)', key: 'gpuP99Ms', width: 12 },
    ],
    samples.map((sample) => ({
      id: sample.id,
      serial: sample.serial,
      packageName: sample.packageName,
      label: sample.label ?? '',
      runId: sample.runId ?? '',
      caseId: sample.caseId ?? '',
      capturedAt: sample.capturedAt,
      pssKb: sample.pssKb ?? '',
      rssKb: sample.rssKb ?? '',
      swapPssKb: sample.swapPssKb ?? '',
      cpuPercent: sample.cpuPercent ?? '',
      totalFrames: sample.totalFrames ?? '',
      jankyFrames: sample.jankyFrames ?? '',
      jankyPercent: sample.jankyPercent ?? '',
      frameP50Ms: sample.frameP50Ms ?? '',
      frameP90Ms: sample.frameP90Ms ?? '',
      frameP95Ms: sample.frameP95Ms ?? '',
      frameP99Ms: sample.frameP99Ms ?? '',
      gpuP50Ms: sample.gpuP50Ms ?? '',
      gpuP90Ms: sample.gpuP90Ms ?? '',
      gpuP95Ms: sample.gpuP95Ms ?? '',
      gpuP99Ms: sample.gpuP99Ms ?? '',
    })),
  );
  await workbook.xlsx.writeFile(filePath);
}

async function writeCoverageReportDocx(
  filePath: string,
  input: {
    projectName: string;
    version: string;
    generatedAt: string;
    snapshots: CoverageSnapshot[];
  },
): Promise<void> {
  const children: Paragraph[] = [];
  children.push(new Paragraph({ text: `${input.projectName} 白盒覆盖率报告`, heading: HeadingLevel.TITLE }));
  children.push(new Paragraph({ text: `项目版本：${input.version}` }));
  children.push(new Paragraph({ text: `生成时间：${input.generatedAt}` }));
  children.push(new Paragraph({ text: '数据来源：Istanbul/Jest/Vitest coverage-summary.json（插件仅导入，不执行项目测试）' }));
  children.push(new Paragraph({ text: '1. 覆盖率概览', heading: HeadingLevel.HEADING_1 }));
  if (input.snapshots[0]) {
    const latest = input.snapshots[0];
    await addDocumentParagraphs(children, [
      `项目：${latest.projectName}`,
      `项目根目录：${latest.projectRoot}`,
      `摘要文件：${latest.summaryPath}`,
      `采集时间：${latest.capturedAt}`,
      `行覆盖率：${latest.lines.pct}%（${latest.lines.covered}/${latest.lines.total}）`,
      `语句覆盖率：${latest.statements.pct}%（${latest.statements.covered}/${latest.statements.total}）`,
      `函数覆盖率：${latest.functions.pct}%（${latest.functions.covered}/${latest.functions.total}）`,
      `分支覆盖率：${latest.branches.pct}%（${latest.branches.covered}/${latest.branches.total}）`,
      `覆盖文件数：${latest.fileCount}`,
    ]);
  }
  children.push(new Paragraph({ text: '2. 历史快照', heading: HeadingLevel.HEADING_1 }));
  for (const snapshot of input.snapshots) {
    children.push(new Paragraph({
      text: `${snapshot.projectName} / ${snapshot.capturedAt}：行 ${snapshot.lines.pct}%、语句 ${snapshot.statements.pct}%、函数 ${snapshot.functions.pct}%、分支 ${snapshot.branches.pct}%`,
    }));
  }
  children.push(new Paragraph({ text: '3. 使用限制', heading: HeadingLevel.HEADING_1 }));
  await addDocumentParagraphs(children, [
    '覆盖率数据来自项目自身的覆盖率工具。需要先在目标项目中选择测试框架并生成 json-summary reporter。',
    '本插件当前不执行白盒项目测试，也没有设置覆盖率通过阈值。',
    '整体覆盖率不能替代对关键需求、风险路径和新增代码的检查。',
    '如果项目包含微信小程序源码，应确保覆盖率工具覆盖了编译前的源码或提供可解释的 source map。',
  ]);

  const doc = new Document({
    creator: 'dsh-mobile-qa',
    title: `${input.projectName} 白盒覆盖率报告`,
    sections: [{ children }],
  });
  await writeFile(filePath, await Packer.toBuffer(doc));
}

async function writeCoverageWorkbook(filePath: string, snapshots: CoverageSnapshot[]): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'ai-phone-qa';
  workbook.created = new Date();
  addSheet(
    workbook,
    '覆盖率汇总',
    [
      { header: '快照ID', key: 'id', width: 10 },
      { header: '项目', key: 'projectName', width: 24 },
      { header: '项目根目录', key: 'projectRoot', width: 40 },
      { header: '摘要文件', key: 'summaryPath', width: 40 },
      { header: '采集时间', key: 'capturedAt', width: 24 },
      { header: '文件数', key: 'fileCount', width: 10 },
      { header: '行覆盖%', key: 'linePct', width: 10 },
      { header: '行覆盖/总数', key: 'lineCovered', width: 14 },
      { header: '语句覆盖%', key: 'statementPct', width: 12 },
      { header: '函数覆盖%', key: 'functionPct', width: 12 },
      { header: '分支覆盖%', key: 'branchPct', width: 12 },
    ],
    snapshots.map((snapshot) => ({
      id: snapshot.id,
      projectName: snapshot.projectName,
      projectRoot: snapshot.projectRoot,
      summaryPath: snapshot.summaryPath,
      capturedAt: snapshot.capturedAt,
      fileCount: snapshot.fileCount,
      linePct: snapshot.lines.pct,
      lineCovered: `${snapshot.lines.covered}/${snapshot.lines.total}`,
      statementPct: snapshot.statements.pct,
      functionPct: snapshot.functions.pct,
      branchPct: snapshot.branches.pct,
    })),
  );
  await workbook.xlsx.writeFile(filePath);
}

export class DeliverableService {
  constructor(
    private readonly runApi: DeliverableRunApi,
    private readonly config: DeliverableConfig,
    private readonly defectApi?: DeliverableDefectApi,
    private readonly performanceApi?: DeliverablePerformanceApi,
    private readonly requirementApi?: DeliverableRequirementApi,
    private readonly coverageApi?: DeliverableCoverageApi,
  ) {}

  private async loadCases(
    warnings: string[],
  ): Promise<{ cases: TestCase[]; files: string[]; fileByCaseId: Map<string, string> }> {
    const files = await walkYamlFiles(this.config.casesDir);
    const cases: TestCase[] = [];
    const fileByCaseId = new Map<string, string>();
    for (const file of files) {
      try {
        const text = await readFile(file, 'utf8');
        const testCase = parseCaseYaml(text);
        if (fileByCaseId.has(testCase.id)) {
          warnings.push(`发现重复用例 ID "${testCase.id}"，后出现的用例已跳过。`);
          continue;
        }
        cases.push(testCase);
        fileByCaseId.set(testCase.id, file);
      } catch (error) {
        warnings.push(`跳过无法解析的用例 ${file}: ${(error as Error).message}`);
      }
    }
    return { cases, files, fileByCaseId };
  }

  private async loadRuns(input: GenerateDeliverablesInput, warnings: string[]): Promise<RunDetails[]> {
    const runs: RunDetails[] = [];
    if (input.runIds && input.runIds.length > 0) {
      for (const runId of input.runIds) {
        const run = await this.runApi.getRun(runId);
        if (!run) {
          warnings.push(`找不到指定的运行记录：${runId}`);
          continue;
        }
        runs.push(run);
      }
    } else {
      const limit = Math.max(1, Math.min(100, Math.trunc(input.limit ?? 10)));
      const summaries = await this.runApi.listRuns(limit);
      for (const summary of summaries) {
        const run = await this.runApi.getRun(summary.id);
        if (run) runs.push(run);
      }
    }
    for (const run of runs) {
      if (run.status === 'running') warnings.push(`运行 ${run.id} 仍在进行中，生成的报告可能不是最终结果。`);
      if (run.status === 'interrupted') warnings.push(`运行 ${run.id} 被中断，报告将按已保存状态呈现。`);
      if (run.status === 'cancelled') warnings.push(`运行 ${run.id} 已取消，不应作为完整测试结论。`);
    }
    return runs;
  }

  private buildDefectCandidates(
    runs: RunDetails[],
    cases: TestCase[],
    persisted: DefectRecord[] = [],
  ): DefectCandidate[] {
    const caseMap = new Map(cases.map((testCase) => [testCase.id, testCase]));
    const derived: DefectCandidate[] = [];
    let sequence = 1;

    for (const run of runs) {
      if (run.status !== 'failed') continue;
      const testCase = caseMap.get(run.caseId);
      for (const step of run.steps.filter((entry) => entry.status === 'failed')) {
        const title = `${testCase?.name ?? run.caseName} 在「${step.description ?? step.action}」步骤失败`;
        const expected = expectedResults(testCase);
        const reproduceSteps = testCase
          ? formatSteps(testCase.steps.slice(0, step.stepIndex + 1))
          : `1. 执行步骤 ${step.stepIndex + 1}（${step.action}）`;
        const evidencePaths = [
          ...step.evidence.map((entry) => entry.path),
          ...run.evidence
            .filter((entry) => entry.stepIndex === step.stepIndex || entry.kind.startsWith('failure-'))
            .map((entry) => entry.path),
        ];
        derived.push({
          id: `BUG-CAND-${String(sequence).padStart(3, '0')}`,
          title,
          severity: testCase?.priority ?? run.metadata?.priority?.toString() ?? 'P2',
          status: '待确认',
          caseId: run.caseId,
          caseName: run.caseName,
          runId: run.id,
          stepIndex: step.stepIndex,
          serial: run.serial ?? '',
          expected: expected || '无显式断言',
          actual: step.message ?? '步骤失败，未提供错误信息',
          steps: reproduceSteps,
          evidence: [...new Set(evidencePaths)].join('\n'),
          analysis: '自动化失败步骤生成的缺陷候选，需人工复现确认根因和严重等级。',
        });
        sequence += 1;
      }
    }

    const stored: DefectCandidate[] = persisted.map((defect) => ({
      id: defect.id,
      title: defect.title,
      severity: defect.severity,
      status: defect.status,
      caseId: defect.caseId ?? '',
      caseName: defect.caseName ?? '',
      runId: defect.runId ?? '',
      stepIndex: defect.stepIndex ?? -1,
      serial: defect.serial ?? '',
      expected: defect.expected ?? '',
      actual: defect.actual ?? '',
      steps: defect.steps ?? '',
      evidence: defect.evidence.join('\n'),
      analysis: defect.analysis ?? '',
    }));

    const storedRunSteps = new Set(
      stored
        .filter((defect) => defect.runId && defect.stepIndex >= 0)
        .map((defect) => `${defect.runId}:${defect.stepIndex}`),
    );
    const remainingDerived = derived.filter(
      (defect) => !storedRunSteps.has(`${defect.runId}:${defect.stepIndex}`),
    );
    return [...stored, ...remainingDerived];
  }

  private async writeCaseWorkbook(
    filePath: string,
    cases: TestCase[],
    runs: RunDetails[],
    fileByCaseId: Map<string, string>,
  ): Promise<void> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'dsh-mobile-qa';
    workbook.created = new Date();

    const latest = new Map<string, RunDetails | undefined>();
    for (const testCase of cases) latest.set(testCase.id, latestRunForCase(testCase.id, runs));

    const caseRows = cases.map((testCase) => {
      const run = latest.get(testCase.id);
      return {
        id: testCase.id,
        module: testCase.module ?? testCase.tags[0] ?? '未分类',
        name: testCase.name,
        priority: testCase.priority,
        type: testCase.type,
        source: testCase.source ?? '',
        preconditions: testCase.preconditions.join('\n'),
        steps: formatSteps(testCase.steps),
        data: JSON.stringify(testCase.variables),
        expected: expectedResults(testCase),
        status: run?.status ?? '未执行',
        runId: run?.id ?? '',
        requirements: testCase.requirementIds.join(', '),
        tags: testCase.tags.join(', '),
        automation: fileByCaseId.has(testCase.id)
          ? path.relative(this.config.casesDir, fileByCaseId.get(testCase.id) as string).replace(/\\/g, '/')
          : '',
      };
    });

    const columns = [
      { header: '用例编号', key: 'id', width: 18 },
      { header: '模块', key: 'module', width: 16 },
      { header: '用例标题', key: 'name', width: 32 },
      { header: '优先级', key: 'priority', width: 10 },
      { header: '类型', key: 'type', width: 14 },
      { header: '来源', key: 'source', width: 14 },
      { header: '前置条件', key: 'preconditions', width: 30 },
      { header: '测试步骤', key: 'steps', width: 50 },
      { header: '测试数据', key: 'data', width: 24 },
      { header: '预期结果', key: 'expected', width: 36 },
      { header: '最近执行状态', key: 'status', width: 14 },
      { header: '最近 RunId', key: 'runId', width: 30 },
      { header: '关联需求', key: 'requirements', width: 20 },
      { header: '标签', key: 'tags', width: 20 },
      { header: '自动化文件', key: 'automation', width: 36 },
    ];
    addSheet(workbook, '测试用例', columns, caseRows);
    await workbook.xlsx.writeFile(filePath);
  }

  private async writeExecutionWorkbook(filePath: string, runs: RunDetails[], cases: TestCase[]): Promise<void> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'dsh-mobile-qa';
    workbook.created = new Date();

    const summaryRows = runs.map((run) => ({
      runId: run.id,
      caseId: run.caseId,
      caseName: run.caseName,
      serial: run.serial ?? '',
      status: run.status,
      startedAt: run.startedAt,
      endedAt: run.endedAt ?? '',
      totalSteps: run.totalSteps,
      executedSteps: run.executedSteps,
      passedSteps: run.passedSteps,
      failedSteps: run.failedSteps,
      error: run.error?.message ?? '',
    }));
    addSheet(
      workbook,
      '运行汇总',
      [
        { header: 'RunId', key: 'runId', width: 32 },
        { header: '用例编号', key: 'caseId', width: 18 },
        { header: '用例标题', key: 'caseName', width: 32 },
        { header: '设备序列号', key: 'serial', width: 24 },
        { header: '状态', key: 'status', width: 14 },
        { header: '开始时间', key: 'startedAt', width: 24 },
        { header: '结束时间', key: 'endedAt', width: 24 },
        { header: '总步骤', key: 'totalSteps', width: 10 },
        { header: '已执行', key: 'executedSteps', width: 10 },
        { header: '通过', key: 'passedSteps', width: 10 },
        { header: '失败', key: 'failedSteps', width: 10 },
        { header: '错误信息', key: 'error', width: 44 },
      ],
      summaryRows,
    );

    const stepRows: Array<Record<string, string | number>> = [];
    const caseMap = new Map(cases.map((testCase) => [testCase.id, testCase]));
    for (const run of runs) {
      const testCase = caseMap.get(run.caseId);
      for (const step of run.steps) {
        stepRows.push({
          runId: run.id,
          caseId: run.caseId,
          caseName: run.caseName,
          serial: run.serial ?? '',
          stepIndex: step.stepIndex + 1,
          action: step.action,
          description: step.description ?? '',
          status: step.status,
          durationMs: step.durationMs,
          startedAt: step.startedAt,
          endedAt: step.endedAt,
          message: step.message ?? '',
          evidence: step.evidence.map((entry) => entry.path).join('\n'),
          expected: expectedResults(testCase),
        });
      }
    }
    addSheet(
      workbook,
      '步骤明细',
      [
        { header: 'RunId', key: 'runId', width: 32 },
        { header: '用例编号', key: 'caseId', width: 18 },
        { header: '用例标题', key: 'caseName', width: 30 },
        { header: '设备', key: 'serial', width: 22 },
        { header: '步骤', key: 'stepIndex', width: 8 },
        { header: '动作', key: 'action', width: 14 },
        { header: '步骤描述', key: 'description', width: 40 },
        { header: '状态', key: 'status', width: 12 },
        { header: '耗时(ms)', key: 'durationMs', width: 12 },
        { header: '开始时间', key: 'startedAt', width: 24 },
        { header: '结束时间', key: 'endedAt', width: 24 },
        { header: '结果/错误信息', key: 'message', width: 48 },
        { header: '预期结果', key: 'expected', width: 36 },
        { header: '证据路径', key: 'evidence', width: 48 },
      ],
      stepRows,
    );

    await workbook.xlsx.writeFile(filePath);
  }

  private async writeDefectWorkbook(filePath: string, defects: DefectCandidate[]): Promise<void> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'dsh-mobile-qa';
    workbook.created = new Date();
    addSheet(
      workbook,
      '缺陷清单',
      [
        { header: '缺陷编号', key: 'id', width: 16 },
        { header: '缺陷标题', key: 'title', width: 40 },
        { header: '严重等级', key: 'severity', width: 10 },
        { header: '状态', key: 'status', width: 10 },
        { header: '用例编号', key: 'caseId', width: 18 },
        { header: 'RunId', key: 'runId', width: 32 },
        { header: '步骤', key: 'stepIndex', width: 8 },
        { header: '设备', key: 'serial', width: 22 },
        { header: '预期结果', key: 'expected', width: 36 },
        { header: '实际结果', key: 'actual', width: 40 },
        { header: '复现步骤', key: 'steps', width: 50 },
        { header: '证据路径', key: 'evidence', width: 50 },
        { header: '初步分析', key: 'analysis', width: 36 },
      ],
      defects.map((defect) => ({ ...defect, stepIndex: defect.stepIndex + 1 })),
    );
    await workbook.xlsx.writeFile(filePath);
  }

  private async writeRequirementMatrix(
    filePath: string,
    cases: TestCase[],
    runs: RunDetails[],
    requirements: RequirementRecord[],
  ): Promise<void> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'dsh-mobile-qa';
    workbook.created = new Date();
    const requirementMap = new Map<string, { title: string; cases: TestCase[] }>();

    for (const requirement of requirements) {
      requirementMap.set(requirement.id, { title: requirement.title, cases: [] });
    }
    for (const testCase of cases) {
      const linked = testCase.requirementIds.length > 0 ? testCase.requirementIds : ['未关联需求'];
      for (const requirement of linked) {
        if (!requirementMap.has(requirement)) {
          requirementMap.set(requirement, {
            title: requirement === '未关联需求' ? '' : requirement,
            cases: [],
          });
        }
        requirementMap.get(requirement)?.cases.push(testCase);
      }
    }

    const rows = [...requirementMap.entries()].map(([requirement, entry]) => {
      const latestRuns = entry.cases.map((testCase) => latestRunForCase(testCase.id, runs));
      const executed = latestRuns.filter((run) => run && run.status !== 'running').length;
      const passed = latestRuns.filter((run) => run?.status === 'passed').length;
      const failed = latestRuns.filter((run) => run?.status === 'failed').length;
      return {
        requirement,
        title: entry.title,
        caseCount: entry.cases.length,
        caseIds: entry.cases.map((testCase) => testCase.id).join(', '),
        executed,
        passed,
        failed,
        uncovered: entry.cases.length - executed,
        uncoveredRequirement: entry.cases.length === 0 ? '未覆盖' : '',
      };
    });

    addSheet(
      workbook,
      '需求追踪矩阵',
      [
        { header: '需求编号', key: 'requirement', width: 24 },
        { header: '需求标题', key: 'title', width: 32 },
        { header: '关联用例数', key: 'caseCount', width: 12 },
        { header: '关联用例', key: 'caseIds', width: 50 },
        { header: '已执行', key: 'executed', width: 10 },
        { header: '通过', key: 'passed', width: 10 },
        { header: '失败', key: 'failed', width: 10 },
        { header: '未执行', key: 'uncovered', width: 10 },
        { header: '覆盖状态', key: 'uncoveredRequirement', width: 12 },
      ],
      rows,
    );
    await workbook.xlsx.writeFile(filePath);
  }

  private async copyCases(casesDir: string, caseFiles: string[], packageDir: string): Promise<string[]> {
    const copied: string[] = [];
    for (const file of caseFiles) {
      const relative = path.relative(casesDir, file);
      if (relative.startsWith('..') || path.isAbsolute(relative)) continue;
      const dest = path.join(packageDir, '07_自动化脚本', 'cases', relative);
      await mkdir(path.dirname(dest), { recursive: true });
      await copyFile(file, dest);
      copied.push(path.relative(packageDir, dest).replace(/\\/g, '/'));
    }
    return copied;
  }

  private async copyEvidence(
    runs: RunDetails[],
    packageDir: string,
    warnings: string[],
  ): Promise<string[]> {
    const copied: string[] = [];
    for (const run of runs) {
      const seen = new Set<string>();
      let index = 0;
      for (const evidence of run.evidence) {
        if (seen.has(evidence.path)) continue;
        seen.add(evidence.path);
        index += 1;
        try {
          await access(evidence.path);
          const dest = path.join(packageDir, 'evidence', run.id, `${String(index).padStart(3, '0')}-${evidence.kind}-${path.basename(evidence.path)}`);
          await mkdir(path.dirname(dest), { recursive: true });
          await copyFile(evidence.path, dest);
          copied.push(path.relative(packageDir, dest).replace(/\\/g, '/'));
        } catch {
          warnings.push(`证据文件不存在或无法读取：${evidence.path}`);
        }
      }
    }
    return copied;
  }

  async generate(input: GenerateDeliverablesInput = {}): Promise<GenerateDeliverablesResult> {
    const warnings: string[] = [];
    const projectName = input.projectName?.trim() || 'AI 真机测试项目';
    const version = input.version?.trim() || 'v1.0';
    const generatedAt = new Date().toISOString();
    const { cases, files: caseFiles, fileByCaseId } = await this.loadCases(warnings);
    const runs = await this.loadRuns(input, warnings);
    const persistedDefects = this.defectApi ? await this.defectApi.list({ limit: 500 }) : [];
    const defects = this.buildDefectCandidates(runs, cases, persistedDefects);
    const performanceSamples = this.performanceApi ? await this.performanceApi.list({ limit: 500 }) : [];
    const requirements = this.requirementApi ? await this.requirementApi.list(500) : [];
    const coverageSnapshots = this.coverageApi ? await this.coverageApi.list({ limit: 500 }) : [];

    const baseName = sanitizeFilePart(input.outputName?.trim() || `${projectName}_AI真机测试交付包_${version}`);
    let packageDir = path.join(this.config.deliverablesDir, baseName);
    if (await pathExists(packageDir)) {
      packageDir = path.join(this.config.deliverablesDir, `${baseName}_${timestampForName()}`);
    }
    await mkdir(packageDir, { recursive: true });

    const files: string[] = [];
    const writeTracked = async (relativePath: string, writer: (absolutePath: string) => Promise<void>) => {
      const absolutePath = path.join(packageDir, relativePath);
      await mkdir(path.dirname(absolutePath), { recursive: true });
      await writer(absolutePath);
      files.push(relativePath.replace(/\\/g, '/'));
    };

    await writeTracked('01_测试计划.docx', async (filePath) => {
      await writeTestPlanDocx(filePath, {
        projectName,
        version,
        generatedAt,
        cases,
        runs,
        defectCount: defects.length,
        warnings,
      });
    });
    await writeTracked('02_测试用例.xlsx', async (filePath) => {
      await this.writeCaseWorkbook(filePath, cases, runs, fileByCaseId);
    });
    await writeTracked('03_测试执行记录.xlsx', async (filePath) => {
      await this.writeExecutionWorkbook(filePath, runs, cases);
    });
    await writeTracked('04_缺陷清单.xlsx', async (filePath) => {
      await this.writeDefectWorkbook(filePath, defects);
    });
    await writeTracked('05_测试总结报告.docx', async (filePath) => {
      await writeSummaryDocx(filePath, { projectName, version, generatedAt, cases, runs, defects });
    });
    await writeTracked('06_需求追踪矩阵.xlsx', async (filePath) => {
      await this.writeRequirementMatrix(filePath, cases, runs, requirements);
    });
    if (performanceSamples.length > 0) {
      await writeTracked('08_性能分析报告.docx', async (filePath) => {
        await writePerformanceReportDocx(filePath, { projectName, version, generatedAt, samples: performanceSamples });
      });
      await writeTracked('09_性能采样数据.xlsx', async (filePath) => {
        await writePerformanceWorkbook(filePath, performanceSamples);
      });
    }
    if (coverageSnapshots.length > 0) {
      await writeTracked('10_白盒覆盖率报告.docx', async (filePath) => {
        await writeCoverageReportDocx(filePath, { projectName, version, generatedAt, snapshots: coverageSnapshots });
      });
      await writeTracked('11_白盒覆盖率数据.xlsx', async (filePath) => {
        await writeCoverageWorkbook(filePath, coverageSnapshots);
      });
    }

    for (const copied of await this.copyCases(this.config.casesDir, caseFiles, packageDir)) {
      files.push(copied);
    }
    if (input.includeEvidence !== false) {
      for (const copied of await this.copyEvidence(runs, packageDir, warnings)) {
        files.push(copied);
      }
    }

    const readme = [
      `# ${projectName} AI 真机测试交付包`,
      '',
      `- 版本：${version}`,
      `- 生成时间：${generatedAt}`,
      `- 测试用例：${cases.length}`,
      `- 执行记录：${runs.length}`,
      `- 缺陷清单：${defects.length}`,
      `- 性能采样：${performanceSamples.length}`,
      `- 需求：${requirements.length}`,
      `- 白盒覆盖率快照：${coverageSnapshots.length}`,
      '',
      '## 文件说明',
      '',
      '- `01_测试计划.docx`：测试计划。',
      '- `02_测试用例.xlsx`：测试用例库。',
      '- `03_测试执行记录.xlsx`：运行汇总和步骤明细。',
      '- `04_缺陷清单.xlsx`：由失败步骤生成的缺陷候选。',
      '- `05_测试总结报告.docx`：测试总结报告。',
      '- `06_需求追踪矩阵.xlsx`：用例与需求的追踪关系。',
      '- `08_性能分析报告.docx`：包级性能采样分析（存在性能样本时生成）。',
      '- `09_性能采样数据.xlsx`：性能采样原始数据（存在性能样本时生成）。',
      '- `10_白盒覆盖率报告.docx`：代码覆盖率分析（存在覆盖率快照时生成）。',
      '- `11_白盒覆盖率数据.xlsx`：覆盖率快照数据（存在覆盖率快照时生成）。',
      '- `07_自动化脚本/`：YAML 自动化用例。',
      '- `evidence/`：执行证据附件（如启用）。',
      '',
      '## 审核提示',
      '',
      '这是自动生成的交付草稿。缺陷候选尚未人工确认，测试用例和结论需要测试人员审核。',
    ].join('\n');
    await writeFile(path.join(packageDir, 'README.md'), readme, 'utf8');
    files.push('README.md');

    const manifest = {
      projectName,
      version,
      generatedAt,
      caseCount: cases.length,
      runCount: runs.length,
      defectCandidateCount: defects.length,
      performanceSampleCount: performanceSamples.length,
      requirementCount: requirements.length,
      coverageSnapshotCount: coverageSnapshots.length,
      warnings,
      files,
    };
    await writeFile(path.join(packageDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    files.push('manifest.json');

    const zipPath = `${packageDir}.zip`;
    const zip = new AdmZip();
    zip.addLocalFolder(packageDir, path.basename(packageDir));
    zip.writeZip(zipPath);
    files.push(path.basename(zipPath));

    return {
      packageDir,
      zipPath,
      files,
      summary: {
        caseCount: cases.length,
        runCount: runs.length,
        defectCandidateCount: defects.length,
        performanceSampleCount: performanceSamples.length,
        requirementCount: requirements.length,
        coverageSnapshotCount: coverageSnapshots.length,
        warningCount: warnings.length,
      },
      warnings,
    };
  }
}


