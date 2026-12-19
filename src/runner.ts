import path from 'node:path';
import type { PhoneAdbApi } from './adb.js';
import {
  caseSummary,
  loadCaseFile,
  resolveCasePath,
  resolveCaseStepVariables,
  resolveCaseVariables,
  type CaseStep,
  type TestCase,
} from './cases.js';
import type { ResolvedPhoneConfig } from './config.js';
import { runDevtoolsCaseStep, type DevtoolsServiceApi } from './devtools.js';
import { runWebCaseStep, type WebServiceApi } from './web.js';
import { PluginError, isAbortError, toToolError, type ToolError } from './errors.js';
import {
  evaluateCoverageThresholds,
  type CoverageGateResult,
  type MiniProgramCoverageService,
} from './mp-coverage.js';
import { redactSensitive } from './privacy.js';
import {
  RunStore,
  type EvidenceInput,
  type RunDetails,
  type RunRecord,
} from './store.js';
import { findTextMatches } from './ui-xml.js';

interface CoveragePlan {
  sourcePath: string;
  instrumentedPath: string;
  projectName?: string;
  thresholds: { lines?: number; statements?: number; functions?: number; branches?: number };
}

function lookupOutcomePath(outcome: StepOutcome, rawPath: string): unknown {
  const segments = rawPath.split('.').filter((segment) => segment.length > 0);
  let current: unknown = outcome;
  for (const segment of segments) {
    if (current === null || current === undefined) return undefined;
    if (Array.isArray(current)) {
      const index = Number(segment);
      if (!Number.isInteger(index) || index < 0) return undefined;
      current = current[index];
      continue;
    }
    if (typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

interface StepOutcome {
  message?: string;
  details?: Record<string, unknown>;
  evidence?: EvidenceInput[];
}

interface ActiveRun {
  runId: string;
  serial: string;
  controller: AbortController;
  promise: Promise<RunDetails>;
}

export interface RunCaseOptions {
  casePath?: string;
  serial?: string;
  signal?: AbortSignal;
}

export interface CancelRunResult {
  ok: boolean;
  runId: string;
  active: boolean;
  message: string;
  error?: ToolError;
}

export function createAbortError(): Error {
  const error = new Error('The operation was aborted.');
  error.name = 'AbortError';
  return error;
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }
    let timer: NodeJS.Timeout;
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function describeStep(step: CaseStep): string {
  if (step.description) return step.description;
  switch (step.action) {
    case 'startApp':
      return `Start app ${step.packageName}`;
    case 'tap':
      return `Tap (${step.x}, ${step.y})`;
    case 'tapText':
      return `Tap text "${step.text}"`;
    case 'swipe':
      return `Swipe (${step.x1}, ${step.y1}) -> (${step.x2}, ${step.y2})`;
    case 'inputText':
      return `Input ${step.text.length} character(s)`;
    case 'keyEvent':
      return `Key ${step.key}`;
    case 'assertText':
      return `Assert text "${step.text}"`;
    case 'assertApp':
      return `Assert app ${step.packageName}`;
    case 'devtools':
      return `Mini program ${step.command}`;
    case 'web':
      return `Web ${step.command}`;
    case 'sleep':
      return `Sleep ${step.ms}ms`;
    case 'screenshot':
      return 'Capture screenshot';
  }
}

function caseRequiresDevice(testCase: TestCase): boolean {
  return testCase.steps.some(
    (step) =>
      step.action !== 'devtools'
      && step.action !== 'web'
      && step.action !== 'sleep'
      && step.action !== 'screenshot',
  );
}

export class TestRunner {
  private readonly active = new Map<string, ActiveRun>();
  private readonly busySerials = new Map<string, string>();

  constructor(
    private readonly adb: PhoneAdbApi,
    private readonly store: RunStore,
    private readonly devtools?: DevtoolsServiceApi,
    private readonly mpCoverage?: MiniProgramCoverageService,
    private readonly web?: WebServiceApi,
  ) {}

  private async executeStepWithRetry(
    step: CaseStep,
    serial: string,
    deviceRequired: boolean,
    signal: AbortSignal,
  ): Promise<StepOutcome> {
    const retries = step.retry ?? 0;
    const attempts = 1 + retries;
    let lastError: unknown;

    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        return await this.executeStep(step, serial, deviceRequired, signal);
      } catch (error) {
        if (isAbortError(error)) throw error;
        lastError = error;
        if (attempt < attempts) await delay(step.retryDelayMs ?? 250, signal);
      }
    }
    throw lastError;
  }

  private async executeStep(
    step: CaseStep,
    serial: string,
    deviceRequired: boolean,
    signal: AbortSignal,
  ): Promise<StepOutcome> {
    switch (step.action) {
      case 'startApp': {
        const result = await this.adb.startApp(serial, step.packageName, step.activity, signal);
        return { message: result.output, details: result };
      }
      case 'tap': {
        const result = await this.adb.tap(serial, step.x, step.y, signal);
        return { message: `Tapped (${step.x}, ${step.y}).`, details: result };
      }
      case 'tapText': {
        const result = await this.adb.tapText(
          serial,
          step.text,
          {
            exact: step.exact ?? false,
            ...(step.index !== undefined ? { index: step.index } : {}),
          },
          signal,
        );
        if (!result.ok) {
          throw new PluginError(
            result.error?.code ?? 'TAP_TEXT_FAILED',
            result.error?.message ?? `Could not tap text "${step.text}".`,
            result.error?.details,
          );
        }
        return {
          message: `Tapped "${step.text}" at (${result.tapped?.x}, ${result.tapped?.y}).`,
          details: {
            text: step.text,
            matchedCount: result.matchedCount,
            tapped: result.tapped,
            ...(result.cache ? { cache: result.cache } : {}),
            ...(result.selfHeal ? { selfHeal: result.selfHeal } : {}),
            ...(result.fallback ? { fallback: result.fallback } : {}),
          },
          evidence: [
            ...(result.xmlPath ? [{ kind: 'ui', path: result.xmlPath }] : []),
            ...(result.fallback?.screenshotPath
              ? [{ kind: 'ocr-screenshot', path: result.fallback.screenshotPath }]
              : []),
          ],
        };
      }
      case 'swipe': {
        const result = await this.adb.swipe(
          serial,
          {
            x1: step.x1,
            y1: step.y1,
            x2: step.x2,
            y2: step.y2,
            durationMs: step.durationMs,
          },
          signal,
        );
        return { message: 'Swipe complete.', details: result };
      }
      case 'inputText': {
        const result = await this.adb.inputText(serial, step.text, signal);
        return { message: `Entered text (${result.mode}).`, details: { mode: result.mode, characters: result.characters } };
      }
      case 'keyEvent': {
        const result = await this.adb.keyEvent(serial, step.key, signal);
        return { message: `Sent ${result.keyCode}.`, details: result };
      }
      case 'assertText': {
        const timeoutMs = step.timeoutMs ?? 5000;
        const pollMs = step.pollMs ?? 300;
        const deadline = Date.now() + timeoutMs;
        let polls = 0;
        let lastXmlPath: string | undefined;

        for (;;) {
          if (signal.aborted) throw createAbortError();
          const dump = await this.adb.dumpUi(serial, signal);
          lastXmlPath = dump.xmlPath;
          polls += 1;
          const matches = findTextMatches(dump.nodes, step.text, step.exact ?? false);
          if (matches.length > 0) {
            return {
              message: `Text "${step.text}" found after ${polls} poll(s).`,
              details: {
                text: step.text,
                matchedCount: matches.length,
                polls,
                xmlPath: dump.xmlPath,
                firstMatch: matches[0]?.node,
              },
              evidence: [{ kind: 'ui', path: dump.xmlPath }],
            };
          }
          if (Date.now() >= deadline) {
            throw new PluginError(
              'TEXT_NOT_FOUND',
              `Text "${step.text}" was not found within ${timeoutMs}ms.`,
              `Polls: ${polls}. Last UI dump: ${lastXmlPath ?? 'none'}`,
            );
          }
          await delay(pollMs, signal);
        }
      }
      case 'assertApp': {
        const timeoutMs = step.timeoutMs ?? 5000;
        const pollMs = step.pollMs ?? 300;
        const deadline = Date.now() + timeoutMs;
        let polls = 0;

        for (;;) {
          if (signal.aborted) throw createAbortError();
          const current = await this.adb.currentApp(serial, signal);
          polls += 1;
          if (current.packageName === step.packageName) {
            return {
              message: `App ${step.packageName} is in the foreground.`,
              details: { ...current, polls },
            };
          }
          if (Date.now() >= deadline) {
            throw new PluginError(
              'APP_NOT_FOREGROUND',
              `App ${step.packageName} was not the foreground app within ${timeoutMs}ms.`,
              `Last observed: ${current.component}`,
            );
          }
          await delay(pollMs, signal);
        }
      }
      case 'devtools': {
        if (!this.devtools) {
          throw new PluginError(
            'DEVTOOLS_UNAVAILABLE',
            'WeChat DevTools automation is not configured for this runner.',
          );
        }
        const devtools = this.devtools;
        const outcome = await runDevtoolsCaseStep(devtools, step);
        const command = step.command.trim();
        const details: Record<string, unknown> = { ...(outcome.details ?? {}), command };
        if (command.startsWith('assert')) {
          details.assertion = true;
        }
        if (command !== 'disconnect') {
          try {
            const page = await devtools.runAction({ action: 'currentPage', includeData: true });
            const result = page.result as Record<string, unknown> | null;
            if (result && typeof result === 'object' && typeof result.path === 'string') {
              details.pageSnapshot = {
                path: result.path,
                query: result.query,
                ...(result.data === undefined ? {} : { data: redactSensitive(result.data) }),
              };
            }
          } catch {
            // The step may have closed the connection; the page snapshot is best effort.
          }
        }
        return { ...outcome, details };
      }
      case 'web': {
        if (!this.web) {
          throw new PluginError('WEB_UNAVAILABLE', 'Web browser automation is not configured for this runner.');
        }
        const web = this.web;
        const outcome = await runWebCaseStep(web, step);
        const command = step.command.trim();
        const details: Record<string, unknown> = { ...(outcome.details ?? {}), command };
        if (command.startsWith('assert')) {
          details.assertion = true;
        }
        try {
          const [urlResult, titleResult] = await Promise.all([
            web.runAction({ action: 'url' }),
            web.runAction({ action: 'title' }),
          ]);
          details.pageSnapshot = { url: urlResult.result ?? null, title: titleResult.result ?? null };
        } catch {
          // The step may have closed the browser; the page snapshot is best effort.
        }
        return { ...outcome, details };
      }
      case 'sleep': {
        await delay(step.ms, signal);
        return { message: `Slept ${step.ms}ms.` };
      }
      case 'screenshot': {
        if (!deviceRequired && this.devtools) {
          const outcome = await runDevtoolsCaseStep(this.devtools, {
            action: 'devtools',
            command: 'screenshot',
            description: 'Capture mini program screenshot',
            retry: 0,
            retryDelayMs: 250,
          });
          return outcome;
        }
        const result = await this.adb.screenshot(serial, signal);
        return {
          message: `Screenshot saved: ${result.path}`,
          details: { ...result },
          evidence: [{ kind: 'screenshot', path: result.path }],
        };
      }
    }
  }

  private async captureFailureEvidence(serial: string, signal: AbortSignal): Promise<EvidenceInput[]> {
    const evidence: EvidenceInput[] = [];
    if (signal.aborted) return evidence;

    try {
      const shot = await this.adb.screenshot(serial, signal);
      evidence.push({ kind: 'failure-screenshot', path: shot.path });
    } catch {
      // Evidence collection must not mask the original step failure.
    }
    try {
      const ui = await this.adb.dumpUi(serial, signal);
      evidence.push({ kind: 'failure-ui', path: ui.xmlPath });
    } catch {
      // Ignore secondary failures.
    }
    try {
      const logs = await this.adb.collectLogcat(serial, 200, signal);
      evidence.push({ kind: 'failure-logcat', path: logs.path });
    } catch {
      // Ignore secondary failures.
    }
    return evidence;
  }

  private async captureDevtoolsFailureEvidence(signal: AbortSignal): Promise<EvidenceInput[]> {
    const evidence: EvidenceInput[] = [];
    if (signal.aborted || !this.devtools) return evidence;
    try {
      const outcome = await runDevtoolsCaseStep(this.devtools, {
        action: 'devtools',
        command: 'screenshot',
        description: 'Failure screenshot',
        retry: 0,
        retryDelayMs: 250,
      });
      for (const entry of outcome.evidence ?? []) evidence.push(entry);
    } catch {
      // Ignore secondary failures.
    }
    return evidence;
  }

  private async captureWebFailureEvidence(signal: AbortSignal): Promise<EvidenceInput[]> {
    const evidence: EvidenceInput[] = [];
    if (signal.aborted || !this.web) return evidence;
    try {
      const outcome = await runWebCaseStep(this.web, {
        action: 'web',
        command: 'screenshot',
        description: 'Failure screenshot',
        retry: 0,
        retryDelayMs: 250,
      });
      for (const entry of outcome.evidence ?? []) evidence.push(entry);
    } catch {
      // Ignore secondary failures.
    }
    return evidence;
  }

  private async executeRun(
    testCase: TestCase,
    serial: string,
    run: RunRecord,
    controller: AbortController,
  ): Promise<RunDetails> {
    let status: 'passed' | 'failed' | 'cancelled' = 'passed';
    let runError: ToolError | undefined;
    const deviceRequired = caseRequiresDevice(testCase);
    const usesWeb = testCase.steps.some((step) => step.action === 'web');
    const runtimeVariables: Record<string, string | number | boolean> = { ...testCase.variables };
    let coveragePlan: CoveragePlan | null = null;
    if (testCase.coverage && testCase.coverage.collect !== false && !deviceRequired && !usesWeb) {
      try {
        coveragePlan = await this.prepareCoverage(testCase);
      } catch (error) {
        const coverageError = toToolError(error);
        await this.store.finishRun({
          runId: run.id,
          status: 'failed',
          endedAt: new Date().toISOString(),
          error: coverageError,
        });
        const failed = await this.store.getRun(run.id);
        if (failed) return failed;
        return {
          ...run,
          status: 'failed',
          endedAt: new Date().toISOString(),
          error: coverageError,
          steps: [],
          evidence: [],
        };
      }
    }

    for (let index = 0; index < testCase.steps.length; index += 1) {
      const rawStep = testCase.steps[index] as CaseStep;
      if (controller.signal.aborted) {
        status = 'cancelled';
        runError = { code: 'RUN_CANCELLED', message: 'Run cancelled before the next step.' };
        break;
      }

      const startedAt = new Date().toISOString();
      const startedMs = Date.now();

      let step: CaseStep = rawStep;
      try {
        step = resolveCaseStepVariables(rawStep, runtimeVariables);
        step = this.rewriteStepForCoverage(step, coveragePlan);
        const outcome = await this.executeStepWithRetry(step, serial, deviceRequired, controller.signal);
        if (step.extract) this.applyExtract(step.extract, outcome, runtimeVariables);
        const endedAt = new Date().toISOString();
        await this.store.addStepResult({
          runId: run.id,
          stepIndex: index,
          action: step.action,
          description: describeStep(step),
          status: 'passed',
          startedAt,
          endedAt,
          durationMs: Date.now() - startedMs,
          ...(outcome.message ? { message: outcome.message } : {}),
          ...(outcome.details ? { details: outcome.details } : {}),
          ...(outcome.evidence ? { evidence: outcome.evidence } : {}),
        });
      } catch (error) {
        const endedAt = new Date().toISOString();
        const durationMs = Date.now() - startedMs;

        if (isAbortError(error)) {
          await this.store.addStepResult({
            runId: run.id,
            stepIndex: index,
            action: step.action,
            description: describeStep(step),
            status: 'failed',
            startedAt,
            endedAt,
            durationMs,
            message: 'Run cancelled by user.',
          });
          status = 'cancelled';
          runError = { code: 'RUN_CANCELLED', message: 'Run cancelled by user.' };
          break;
        }

        const toolError = toToolError(error);
        const evidence = deviceRequired
          ? await this.captureFailureEvidence(serial, controller.signal)
          : usesWeb
            ? await this.captureWebFailureEvidence(controller.signal)
            : await this.captureDevtoolsFailureEvidence(controller.signal);
        await this.store.addStepResult({
          runId: run.id,
          stepIndex: index,
          action: step.action,
          description: describeStep(step),
          status: 'failed',
          startedAt,
          endedAt,
          durationMs,
          message: toolError.message,
          details: { error: toolError },
          evidence,
        });
        status = 'failed';
        runError = toolError;
        break;
      }
    }

    if (coveragePlan && status !== 'cancelled') {
      try {
        const gate = await this.collectCoverage(run.id, coveragePlan);
        if (status === 'passed' && gate.checks.length > 0 && !gate.passed) {
          status = 'failed';
          runError = {
            code: 'COVERAGE_THRESHOLD',
            message: `Coverage threshold not met: ${gate.checks
              .filter((check) => !check.passed)
              .map((check) => `${check.metric} ${check.actual.toFixed(2)}% < ${check.min}%`)
              .join(', ')}.`,
            details: JSON.stringify(gate.checks),
          };
        }
      } catch (error) {
        if (status === 'passed') {
          status = 'failed';
          runError = toToolError(error);
        }
      }
    }

    if (status === 'passed') {
      try {
        if (deviceRequired) {
          const finalScreenshot = await this.adb.screenshot(serial, controller.signal);
          await this.store.addEvidence(run.id, null, 'final-screenshot', finalScreenshot.path, {
            width: finalScreenshot.width,
            height: finalScreenshot.height,
          });
        } else if (usesWeb && this.web) {
          try {
            const outcome = await runWebCaseStep(this.web, {
              action: 'web',
              command: 'screenshot',
              description: 'Final web screenshot',
              retry: 0,
              retryDelayMs: 250,
            });
            for (const entry of outcome.evidence ?? []) {
              await this.store.addEvidence(run.id, null, 'final-screenshot', entry.path);
            }
          } catch {
            // Ignore secondary failures.
          }
        } else if (this.devtools) {
          const outcome = await runDevtoolsCaseStep(this.devtools, {
            action: 'devtools',
            command: 'screenshot',
            description: 'Final mini program screenshot',
            retry: 0,
            retryDelayMs: 250,
          });
          for (const entry of outcome.evidence ?? []) {
            await this.store.addEvidence(run.id, null, 'final-screenshot', entry.path);
          }
        }
      } catch {
        // A final screenshot is helpful but must not fail a passing run.
      }
    }

    await this.store.finishRun({
      runId: run.id,
      status,
      endedAt: new Date().toISOString(),
      ...(runError ? { error: runError } : {}),
    });

    const details = await this.store.getRun(run.id);
    if (details) return details;
    return {
      ...run,
      status,
      endedAt: new Date().toISOString(),
      ...(runError ? { error: runError } : {}),
      steps: [],
      evidence: [],
    };
  }

  private async prepareCoverage(testCase: TestCase): Promise<CoveragePlan | null> {
    const config = testCase.coverage;
    if (!config) return null;
    if (!this.mpCoverage || !this.devtools) {
      throw new PluginError('COVERAGE_NOT_CONFIGURED', 'Mini program coverage service is not available.');
    }
    const launchStep = testCase.steps.find(
      (step): step is Extract<CaseStep, { action: 'devtools' }> =>
        step.action === 'devtools' && step.command.trim() === 'launch' && Boolean(step.projectPath?.trim()),
    );
    let launchPath = launchStep?.projectPath?.trim() ?? '';
    if (launchStep) {
      try {
        const resolvedStep = resolveCaseStepVariables(launchStep, testCase.variables);
        if (resolvedStep.action === 'devtools' && resolvedStep.projectPath?.trim()) {
          launchPath = resolvedStep.projectPath.trim();
        }
      } catch {
        // Keep the unresolved path; runtime resolution will surface real variable errors.
      }
    }
    const sourcePath = config.projectPath?.trim() || launchPath;
    if (!sourcePath) {
      throw new PluginError(
        'COVERAGE_PROJECT_REQUIRED',
        'coverage.projectPath or a devtools launch projectPath is required for coverage collection.',
      );
    }
    const prepared = await this.mpCoverage.prepare({ projectPath: sourcePath });
    return {
      sourcePath: prepared.sourcePath,
      instrumentedPath: prepared.instrumentedPath,
      ...(config.projectName ? { projectName: config.projectName } : {}),
      thresholds: {
        ...(config.minLines !== undefined ? { lines: config.minLines } : {}),
        ...(config.minStatements !== undefined ? { statements: config.minStatements } : {}),
        ...(config.minFunctions !== undefined ? { functions: config.minFunctions } : {}),
        ...(config.minBranches !== undefined ? { branches: config.minBranches } : {}),
      },
    };
  }

  private rewriteStepForCoverage(step: CaseStep, plan: CoveragePlan | null): CaseStep {
    if (!plan || step.action !== 'devtools') return step;
    if (step.command.trim() !== 'launch' || !step.projectPath?.trim()) return step;
    if (path.resolve(step.projectPath) !== path.resolve(plan.sourcePath)) return step;
    return { ...step, projectPath: plan.instrumentedPath };
  }

  private applyExtract(
    extract: Record<string, string>,
    outcome: StepOutcome,
    variables: Record<string, string | number | boolean>,
  ): void {
    for (const [name, rawPath] of Object.entries(extract)) {
      const value = lookupOutcomePath(outcome, rawPath.trim());
      if (value === undefined) {
        throw new PluginError(
          'CASE_EXTRACT_MISSING',
          `Extract path "${rawPath}" for variable "${name}" was not found in the step result.`,
        );
      }
      variables[name] = typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value);
    }
  }

  private async collectCoverage(runId: string, plan: CoveragePlan): Promise<CoverageGateResult> {
    if (!this.mpCoverage || !this.devtools) {
      throw new PluginError('COVERAGE_NOT_CONFIGURED', 'Mini program coverage service is not available.');
    }
    try {
      await this.devtools.launch({ projectPath: plan.instrumentedPath, timeoutMs: 60_000 });
    } catch (error) {
      throw new PluginError(
        'COVERAGE_COLLECT_FAILED',
        'Could not reconnect to the instrumented mini program to collect coverage.',
        (error as Error).message,
      );
    }
    const collected = await this.mpCoverage.collect({
      sourcePath: plan.sourcePath,
      instrumentedPath: plan.instrumentedPath,
      ...(plan.projectName ? { projectName: plan.projectName } : {}),
    });
    const gate = evaluateCoverageThresholds(collected.summary, plan.thresholds);
    await this.store.addEvidence(runId, null, 'coverage', collected.reportPath, {
      snapshotId: collected.snapshot.id,
      linesPct: collected.summary.lines.pct,
      branchesPct: collected.summary.branches.pct,
      gatePassed: gate.passed,
      ...(gate.checks.length > 0 ? { checks: gate.checks } : {}),
    });
    return gate;
  }

  private async launchCase(
    testCase: TestCase,
    options: RunCaseOptions = {},
  ): Promise<{ run: RunRecord; promise: Promise<RunDetails> }> {
    const controller = new AbortController();
    let detachExternalAbort: (() => void) | undefined;
    if (options.signal) {
      if (options.signal.aborted) throw createAbortError();
      const onAbort = () => controller.abort();
      options.signal.addEventListener('abort', onAbort, { once: true });
      detachExternalAbort = () => options.signal?.removeEventListener('abort', onAbort);
    }

    let serial: string;
    try {
      serial = caseRequiresDevice(testCase)
        ? await this.adb.resolveSerial(options.serial, controller.signal)
        : testCase.steps.some((step) => step.action === 'web')
          ? 'web'
          : 'devtools';
    } catch (error) {
      detachExternalAbort?.();
      throw error;
    }

    if (this.busySerials.has(serial)) {
      detachExternalAbort?.();
      throw new PluginError(
        'DEVICE_BUSY',
        `Device ${serial} already has an active test run: ${this.busySerials.get(serial)}.`,
      );
    }

    this.busySerials.set(serial, 'pending');
    let run: RunRecord;
    try {
      run = await this.store.createRun({
        caseId: testCase.id,
        caseName: testCase.name,
        ...(options.casePath ? { casePath: options.casePath } : {}),
        serial,
        totalSteps: testCase.steps.length,
        metadata: {
          priority: testCase.priority,
          type: testCase.type,
          ...(testCase.source ? { source: testCase.source } : {}),
        },
      });
    } catch (error) {
      this.busySerials.delete(serial);
      detachExternalAbort?.();
      throw error;
    }
    this.busySerials.set(serial, run.id);

    const promise = this.executeRun(testCase, serial, run, controller).finally(() => {
      this.active.delete(run.id);
      this.busySerials.delete(serial);
      detachExternalAbort?.();
    });
    promise.catch(() => undefined);

    this.active.set(run.id, { runId: run.id, serial, controller, promise });
    return { run, promise };
  }

  async runCase(testCase: TestCase, options: RunCaseOptions = {}): Promise<RunDetails> {
    const { promise } = await this.launchCase(testCase, options);
    return await promise;
  }

  async startCase(testCase: TestCase, options: RunCaseOptions = {}): Promise<RunRecord> {
    const { run, promise } = await this.launchCase(testCase, options);
    void promise;
    return run;
  }

  async cancelRun(runId: string): Promise<CancelRunResult> {
    const active = this.active.get(runId);
    if (!active) {
      return {
        ok: false,
        runId,
        active: false,
        message: `Run ${runId} is not currently active.`,
        error: { code: 'RUN_NOT_ACTIVE', message: `Run ${runId} is not currently active.` },
      };
    }
    active.controller.abort();
    return {
      ok: true,
      runId,
      active: true,
      message: 'Cancellation requested. The run will stop at the next safe point.',
    };
  }

  dispose(): void {
    for (const active of this.active.values()) active.controller.abort();
  }
}

export class RunService {
  private store?: RunStore;
  private storePromise?: Promise<RunStore>;
  private runner?: TestRunner;

  constructor(
    private readonly adb: PhoneAdbApi,
    private readonly config: ResolvedPhoneConfig,
    private readonly devtools?: DevtoolsServiceApi,
    private readonly mpCoverage?: MiniProgramCoverageService,
    private readonly web?: WebServiceApi,
  ) {}

  async getStore(): Promise<RunStore> {
    if (this.store) return this.store;
    if (!this.storePromise) {
      this.storePromise = RunStore.open(path.join(this.config.dataDir, 'state', 'ai-phone-qa.sqlite')).then((store) => {
        this.store = store;
        return store;
      });
    }
    return await this.storePromise;
  }

  async getRunner(): Promise<TestRunner> {
    const store = await this.getStore();
    if (!this.runner) this.runner = new TestRunner(this.adb, store, this.devtools, this.mpCoverage, this.web);
    return this.runner;
  }

  async loadCase(casePath: string): Promise<{ casePath: string; testCase: TestCase }> {
    const resolvedPath = resolveCasePath(casePath, this.config.casesDir);
    return { casePath: resolvedPath, testCase: await loadCaseFile(resolvedPath) };
  }

  async validateCase(casePath: string) {
    const loaded = await this.loadCase(casePath);
    return {
      casePath: loaded.casePath,
      ...caseSummary(loaded.testCase),
    };
  }

  async runCase(casePath: string, options: { serial?: string; signal?: AbortSignal } = {}): Promise<RunDetails> {
    const loaded = await this.loadCase(casePath);
    const runner = await this.getRunner();
    return await runner.runCase(loaded.testCase, {
      casePath: loaded.casePath,
      serial: options.serial,
      signal: options.signal,
    });
  }

  async startCase(casePath: string, options: { serial?: string } = {}): Promise<RunRecord> {
    const loaded = await this.loadCase(casePath);
    const runner = await this.getRunner();
    return await runner.startCase(loaded.testCase, { casePath: loaded.casePath, serial: options.serial });
  }

  async getRun(runId: string): Promise<RunDetails | null> {
    const store = await this.getStore();
    return await store.getRun(runId);
  }

  async listRuns(limit = 20): Promise<RunRecord[]> {
    const store = await this.getStore();
    return await store.listRuns(limit);
  }

  async cancelRun(runId: string): Promise<CancelRunResult> {
    const runner = await this.getRunner();
    return await runner.cancelRun(runId);
  }

  dispose(): void {
    this.runner?.dispose();
  }
}
