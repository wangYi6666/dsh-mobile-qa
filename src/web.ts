import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import type { CaseStep } from './cases.js';
import { PluginError } from './errors.js';
import { diffPng } from './visual.js';
import {
  buildLighthouseThresholdMetrics,
  evaluateWebPerformanceThresholds,
  renderLighthouseHtml,
  runLighthouseAudit,
  type WebPerfMetrics,
} from './web-perf.js';
import type { CoverageFileCoverage, CoverageMetric, CoverageSnapshot, RunStore } from './store.js';

export interface WebServiceConfig {
  dataDir: string;
  browserPath?: string;
  headless?: boolean;
  viewportWidth?: number;
  viewportHeight?: number;
  locale?: string;
  timeoutMs?: number;
  getStore?: () => Promise<RunStore>;
}

export interface WebLaunchInput {
  url?: string;
  headless?: boolean;
  browserPath?: string;
  width?: number;
  height?: number;
  locale?: string;
  timeoutMs?: number;
}

export interface WebSessionInfo {
  url: string;
  title: string;
  status?: number | null;
}

export interface WebStatus {
  connected: boolean;
  url: string | null;
  title: string | null;
  browserPath: string | null;
  headless: boolean;
  consoleEntries: number;
  exceptionEntries: number;
  networkEntries: number;
  coverageActive: boolean;
}

export interface WebActionInput {
  action: string;
  selector?: string;
  index?: number;
  value?: string;
  url?: string;
  script?: string;
  text?: string;
  timeoutMs?: number;
  fullPage?: boolean;
  projectName?: string;
  baseline?: string;
  threshold?: number;
  thresholds?: Record<string, number>;
  categories?: string[];
  x?: number;
  y?: number;
  x2?: number;
  y2?: number;
  dx?: number;
  dy?: number;
  steps?: number;
  button?: 'left' | 'right' | 'middle';
  modifiers?: string[];
  holdKey?: string;
}

export interface WebActionOutput {
  action: string;
  result?: unknown;
  evidence?: string;
  evidenceKind?: string;
}

export interface JsCoverageRange {
  startOffset: number;
  endOffset: number;
  count: number;
}

export interface JsCoverageFunction {
  functionName?: string;
  isBlockCoverage?: boolean;
  ranges: JsCoverageRange[];
}

export interface JsCoverageEntry {
  url: string;
  source?: string;
  functions?: JsCoverageFunction[];
}

export interface WebCoverageSummary {
  lines: CoverageMetric;
  statements: CoverageMetric;
  functions: CoverageMetric;
  branches: CoverageMetric;
  fileCount: number;
  files: CoverageFileCoverage[];
}

export interface WebCoverageResult {
  snapshot?: CoverageSnapshot;
  summary: WebCoverageSummary;
  reportPath: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const PERF_OBSERVER_SCRIPT = `
(() => {
  try {
    const perf = (window.__dshPerf = window.__dshPerf || { lcp: 0, cls: 0, longTasks: [] });
    if (perf.__installed) return;
    perf.__installed = true;
    if (typeof PerformanceObserver === 'function') {
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (entry.startTime > (window.__dshPerf.lcp || 0)) window.__dshPerf.lcp = entry.startTime;
          }
        }).observe({ type: 'largest-contentful-paint', buffered: true });
      } catch (e) {}
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (!entry.hadRecentInput) window.__dshPerf.cls += entry.value;
          }
        }).observe({ type: 'layout-shift', buffered: true });
      } catch (e) {}
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) window.__dshPerf.longTasks.push(entry.duration);
        }).observe({ type: 'longtask', buffered: true });
      } catch (e) {}
    }
  } catch (e) {}
})();
`;

export function isWebCoverageSnapshot(snapshot: Pick<CoverageSnapshot, 'summaryPath'>): boolean {
  return /^https?:\/\//i.test(snapshot.summaryPath);
}

/** Locate an installed Chromium-based browser (Chrome first, then Edge). */
export function resolveWebBrowserPath(
  configured?: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  exists: (candidate: string) => boolean = existsSync,
): string {
  if (configured?.trim()) return configured.trim();
  const envPath = env.WEB_BROWSER_PATH?.trim() || env.CHROME_PATH?.trim();
  if (envPath) return envPath;
  const candidates: string[] = [];
  if (platform === 'win32') {
    const programFiles = env.ProgramFiles?.trim() || 'C:\\Program Files';
    const programFilesX86 = env['ProgramFiles(x86)']?.trim() || 'C:\\Program Files (x86)';
    const localAppData = env.LOCALAPPDATA?.trim() || '';
    candidates.push(
      path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      ...(localAppData ? [path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe')] : []),
      path.join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    );
  } else if (platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    );
  } else {
    candidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/bin/microsoft-edge',
    );
  }
  for (const candidate of candidates) {
    if (exists(candidate)) return candidate;
  }
  return '';
}

function pct(covered: number, total: number): number {
  return total === 0 ? 100 : Math.round((covered / total) * 10000) / 100;
}

function metric(covered: number, total: number): CoverageMetric {
  return { total, covered, pct: pct(covered, total) };
}

/**
 * Turn Playwright/V8 JS coverage entries into an Istanbul-like per-file summary.
 * - lines: a non-empty line is covered when its first non-whitespace character is inside
 *   a range with a positive execution count (the innermost range wins).
 * - functions: function entries whose root range executed.
 * - branches: V8 block-coverage ranges (block coverage approximation).
 * Only http(s) scripts are counted.
 */
export function summarizeJsCoverage(entries: JsCoverageEntry[]): WebCoverageSummary {
  const files: CoverageFileCoverage[] = [];
  let lineTotal = 0;
  let lineCovered = 0;
  let fnTotal = 0;
  let fnCovered = 0;
  let brTotal = 0;
  let brCovered = 0;

  for (const entry of entries) {
    const url = String(entry.url ?? '');
    if (!/^https?:\/\//i.test(url)) continue;
    const source = entry.source ?? '';
    if (!source) continue;
    const functions = Array.isArray(entry.functions) ? entry.functions : [];

    // All ranges, used for line coverage (innermost range containing the offset wins).
    const allRanges: JsCoverageRange[] = [];
    for (const fn of functions) {
      for (const range of fn.ranges ?? []) allRanges.push(range);
    }

    const lineStarts: number[] = [0];
    for (let i = 0; i < source.length; i += 1) {
      if (source[i] === '\n') lineStarts.push(i + 1);
    }
    let fileLinesTotal = 0;
    let fileLinesCovered = 0;
    for (let lineIndex = 0; lineIndex < lineStarts.length; lineIndex += 1) {
      const start = lineStarts[lineIndex] ?? 0;
      const end = lineIndex + 1 < lineStarts.length ? (lineStarts[lineIndex + 1] ?? source.length) - 1 : source.length;
      const text = source.slice(start, end);
      if (!text.trim()) continue;
      fileLinesTotal += 1;
      const firstOffset = start + text.search(/\S/);
      let best: JsCoverageRange | undefined;
      for (const range of allRanges) {
        if (range.startOffset <= firstOffset && range.endOffset > firstOffset) {
          if (!best || (range.endOffset - range.startOffset) < (best.endOffset - best.startOffset)) best = range;
        }
      }
      if (best && best.count > 0) fileLinesCovered += 1;
    }

    let fileFnTotal = 0;
    let fileFnCovered = 0;
    for (const fn of functions) {
      const root = fn.ranges?.[0];
      if (!root) continue;
      // Skip the implicit program-level function spanning the whole source.
      if (!fn.functionName && root.startOffset === 0 && root.endOffset >= source.length) continue;
      fileFnTotal += 1;
      if (root.count > 0) fileFnCovered += 1;
    }

    let fileBrTotal = 0;
    let fileBrCovered = 0;
    for (const fn of functions) {
      if (!fn.isBlockCoverage) continue;
      for (let i = 1; i < (fn.ranges?.length ?? 0); i += 1) {
        const range = fn.ranges?.[i];
        if (!range) continue;
        fileBrTotal += 1;
        if (range.count > 0) fileBrCovered += 1;
      }
    }

    lineTotal += fileLinesTotal;
    lineCovered += fileLinesCovered;
    fnTotal += fileFnTotal;
    fnCovered += fileFnCovered;
    brTotal += fileBrTotal;
    brCovered += fileBrCovered;

    files.push({
      file: url,
      lines: metric(fileLinesCovered, fileLinesTotal),
      statements: metric(fileLinesCovered, fileLinesTotal),
      functions: metric(fileFnCovered, fileFnTotal),
      branches: metric(fileBrCovered, fileBrTotal),
    });
  }

  files.sort((a, b) => a.file.localeCompare(b.file));
  return {
    lines: metric(lineCovered, lineTotal),
    statements: metric(lineCovered, lineTotal),
    functions: metric(fnCovered, fnTotal),
    branches: metric(brCovered, brTotal),
    fileCount: files.length,
    files,
  };
}

export class WebService {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private consoleLogs: unknown[] = [];
  private exceptionLogs: unknown[] = [];
  private networkLogs: unknown[] = [];
  private coverageActive = false;
  private launchedPath: string | null = null;
  private launchedHeadless = true;

  constructor(private readonly config: WebServiceConfig) {}

  getDataDir(): string {
    return this.config.dataDir;
  }

  private pushLog(target: unknown[], entry: unknown): void {
    target.push(entry);
    if (target.length > 1000) target.shift();
  }

  private attachListeners(page: Page): void {
    page.on('console', (msg) => {
      this.pushLog(this.consoleLogs, {
        type: msg.type(),
        text: msg.text().slice(0, 2000),
        location: msg.location(),
      });
    });
    page.on('pageerror', (error) => {
      this.pushLog(this.exceptionLogs, {
        name: (error as Error).name,
        message: (error as Error).message,
        stack: String((error as Error).stack ?? '').slice(0, 2000),
      });
    });
    page.on('response', (response) => {
      const url = response.url();
      if (!/^https?:\/\//i.test(url)) return;
      const request = response.request();
      this.pushLog(this.networkLogs, {
        url,
        method: request.method(),
        resourceType: request.resourceType(),
        statusCode: response.status(),
        ok: response.ok(),
      });
    });
    page.on('requestfailed', (request) => {
      const url = request.url();
      if (!/^https?:\/\//i.test(url)) return;
      this.pushLog(this.networkLogs, {
        url,
        method: request.method(),
        resourceType: request.resourceType(),
        error: request.failure()?.errorText ?? 'requestfailed',
      });
    });
  }

  private requirePage(): Page {
    if (!this.page) {
      throw new PluginError(
        'WEB_NOT_CONNECTED',
        'No browser page is open. Run web_open first.',
      );
    }
    return this.page;
  }

  private async sessionInfo(status?: number | null): Promise<WebSessionInfo> {
    const page = this.requirePage();
    let title = '';
    try {
      title = await page.title();
    } catch {
      title = '';
    }
    return { url: page.url(), title, ...(status !== undefined ? { status } : {}) };
  }

  async status(): Promise<WebStatus> {
    let url: string | null = null;
    let title: string | null = null;
    if (this.page) {
      try {
        url = this.page.url();
        title = await this.page.title();
      } catch {
        // keep status useful
      }
    }
    return {
      connected: Boolean(this.page),
      url,
      title,
      browserPath: this.launchedPath,
      headless: this.launchedHeadless,
      consoleEntries: this.consoleLogs.length,
      exceptionEntries: this.exceptionLogs.length,
      networkEntries: this.networkLogs.length,
      coverageActive: this.coverageActive,
    };
  }

  async launch(input: WebLaunchInput = {}): Promise<WebSessionInfo> {
    if (this.page) {
      if (input.url?.trim()) return await this.goto(input.url.trim(), input.timeoutMs);
      return await this.sessionInfo();
    }
    const executablePath = resolveWebBrowserPath(input.browserPath ?? this.config.browserPath);
    if (!executablePath) {
      throw new PluginError(
        'WEB_BROWSER_NOT_FOUND',
        'No Chrome/Edge executable was found. Install Chrome/Edge or set WEB_BROWSER_PATH.',
      );
    }
    const headless = input.headless ?? this.config.headless ?? true;
    try {
      this.browser = await chromium.launch({ executablePath, headless });
      this.context = await this.browser.newContext({
        viewport: {
          width: input.width ?? this.config.viewportWidth ?? 1440,
          height: input.height ?? this.config.viewportHeight ?? 900,
        },
        locale: input.locale ?? this.config.locale ?? 'zh-CN',
      });
      await this.context.addInitScript({ content: PERF_OBSERVER_SCRIPT });
      this.page = await this.context.newPage();
    } catch (error) {
      await this.close().catch(() => undefined);
      throw new PluginError('WEB_LAUNCH_FAILED', 'Failed to launch the browser.', (error as Error).message);
    }
    this.consoleLogs = [];
    this.exceptionLogs = [];
    this.networkLogs = [];
    this.coverageActive = false;
    this.launchedPath = executablePath;
    this.launchedHeadless = headless;
    this.attachListeners(this.page);
    if (input.url?.trim()) {
      return await this.goto(input.url.trim(), input.timeoutMs);
    }
    return await this.sessionInfo();
  }

  async goto(url: string, timeoutMs?: number): Promise<WebSessionInfo> {
    const page = this.requirePage();
    try {
      const response = await page.goto(url, {
        waitUntil: 'load',
        timeout: timeoutMs ?? this.config.timeoutMs ?? 30000,
      });
      return await this.sessionInfo(response?.status() ?? null);
    } catch (error) {
      throw new PluginError('WEB_NAVIGATION_FAILED', `Failed to open ${url}.`, (error as Error).message);
    }
  }

  async close(): Promise<void> {
    const browser = this.browser;
    this.browser = null;
    this.context = null;
    this.page = null;
    this.coverageActive = false;
    if (browser) {
      try {
        await browser.close();
      } catch {
        // ignore close failures
      }
    }
  }

  private async evaluateScript(script: string): Promise<unknown> {
    const page = this.requirePage();
    const trimmed = script.trim();
    // Support both "function(){...}" source strings and plain expressions.
    const expression = /^function\b/.test(trimmed) ? `(${trimmed})()` : trimmed;
    return await page.evaluate(expression);
  }

  private async evidenceDir(): Promise<string> {
    const dir = path.join(
      this.config.dataDir,
      'evidence',
      new Date().toISOString().slice(0, 10),
      'web',
    );
    await mkdir(dir, { recursive: true });
    return dir;
  }

  private async collectPerformanceMetrics(): Promise<WebPerfMetrics> {
    const page = this.requirePage();
    const metrics = await page.evaluate(`(() => {
      const nav = (performance.getEntriesByType('navigation') || [])[0] || {};
      const paints = performance.getEntriesByType('paint') || [];
      const fcpEntry = paints.find((p) => p.name === 'first-contentful-paint');
      const p = window.__dshPerf || {};
      const longTasks = Array.isArray(p.longTasks) ? p.longTasks : [];
      const tbt = longTasks.reduce((sum, d) => sum + Math.max(0, d - 50), 0);
      const resources = performance.getEntriesByType('resource') || [];
      const mem = performance.memory || {};
      const round = (v) => (typeof v === 'number' && isFinite(v) ? Math.round(v) : null);
      return {
        url: location.href,
        ttfbMs: round(nav.responseStart),
        domContentLoadedMs: round(nav.domContentLoadedEventEnd),
        loadMs: round(nav.loadEventEnd),
        fcpMs: round(fcpEntry && fcpEntry.startTime),
        lcpMs: p.lcp ? Math.round(p.lcp) : null,
        cls: typeof p.cls === 'number' ? Math.round(p.cls * 1000) / 1000 : 0,
        tbtMs: Math.round(tbt),
        longTaskCount: longTasks.length,
        jsHeapUsedBytes: typeof mem.usedJSHeapSize === 'number' ? mem.usedJSHeapSize : null,
        resourceCount: resources.length,
        transferBytes: resources.reduce((sum, r) => sum + (r.transferSize || 0), 0),
        domNodes: document.getElementsByTagName('*').length,
      };
    })()`);
    return metrics as WebPerfMetrics;
  }

  private async lighthouseWithReports(input: WebActionInput): Promise<{
    output: Awaited<ReturnType<typeof runLighthouseAudit>>;
    jsonPath: string;
    htmlPath: string;
  }> {
    const page = this.requirePage();
    const url = input.url?.trim() || page.url();
    const output = await runLighthouseAudit({
      url,
      ...(this.launchedPath ? { browserPath: this.launchedPath } : {}),
      ...(input.categories ? { categories: input.categories } : {}),
    });
    const dir = await this.evidenceDir();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const jsonPath = path.join(dir, `lighthouse-${stamp}.json`);
    const htmlPath = path.join(dir, `lighthouse-${stamp}.html`);
    await writeFile(jsonPath, JSON.stringify(output, null, 2), 'utf8');
    await writeFile(htmlPath, renderLighthouseHtml(output), 'utf8');
    return { output, jsonPath, htmlPath };
  }

  async runAction(input: WebActionInput): Promise<WebActionOutput> {
    const action = input.action.trim();
    const page = this.requirePage();
    const selector = input.selector?.trim();
    const index = input.index ?? 0;
    const timeout = input.timeoutMs ?? this.config.timeoutMs ?? 15000;
    const locator = () => {
      if (!selector) throw new PluginError('WEB_SELECTOR_REQUIRED', `selector is required for the ${action} action.`);
      return page.locator(selector).nth(index);
    };
    switch (action) {
      case 'title':
        return { action, result: await page.title() };
      case 'url':
        return { action, result: page.url() };
      case 'text': {
        const text = selector ? await locator().innerText() : await page.locator('body').innerText();
        return { action, result: text };
      }
      case 'content':
        return { action, result: await page.content() };
      case 'html': {
        const html = await page.content();
        const dir = await this.evidenceDir();
        const filePath = path.join(dir, `dom-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}.html`);
        await writeFile(filePath, html, 'utf8');
        return { action, result: { path: filePath, length: html.length }, evidence: filePath, evidenceKind: 'web-html' };
      }
      case 'evaluate':
        return { action, result: await this.evaluateScript(input.script ?? '') };
      case 'click':
        await locator().click({ timeout });
        return { action, result: { selector, index, clicked: true } };
      case 'dblclick':
        await locator().dblclick({ timeout });
        return { action, result: { selector, index, dblclicked: true } };
      case 'hover':
        await locator().hover({ timeout });
        return { action, result: { selector, index, hovered: true } };
      case 'fill':
        await locator().fill(input.value ?? '', { timeout });
        return { action, result: { selector, index, value: input.value ?? '' } };
      case 'type':
        await locator().pressSequentially(input.value ?? '', { timeout });
        return { action, result: { selector, index, typed: (input.value ?? '').length } };
      case 'press':
        if (selector) await locator().press(input.value ?? '', { timeout });
        else await page.keyboard.press(input.value ?? '');
        return { action, result: { selector: selector ?? null, key: input.value ?? '' } };
      case 'check':
        await locator().check({ timeout });
        return { action, result: { selector, index, checked: true } };
      case 'uncheck':
        await locator().uncheck({ timeout });
        return { action, result: { selector, index, checked: false } };
      case 'select':
        await locator().selectOption(input.value ?? '', { timeout });
        return { action, result: { selector, index, value: input.value ?? '' } };
      case 'setViewport': {
        const match = /^(\d+)x(\d+)$/i.exec((input.value ?? '').trim());
        if (!match) throw new PluginError('WEB_INVALID_VIEWPORT', 'setViewport expects value "WIDTHxHEIGHT".');
        await page.setViewportSize({ width: Number(match[1]), height: Number(match[2]) });
        return { action, result: { width: Number(match[1]), height: Number(match[2]) } };
      }
      case 'scroll': {
        const y = Number(input.value ?? 0);
        await page.evaluate(`window.scrollTo(0, ${Number.isFinite(y) ? y : 0})`);
        return { action, result: { scrollY: await page.evaluate('window.scrollY') } };
      }
      case 'goBack': {
        const response = await page.goBack({ timeout });
        return { action, result: { ...(await this.sessionInfo(response?.status() ?? null)) } };
      }
      case 'reload': {
        const response = await page.reload({ timeout });
        return { action, result: { ...(await this.sessionInfo(response?.status() ?? null)) } };
      }
      case 'waitForSelector': {
        if (!selector) throw new PluginError('WEB_SELECTOR_REQUIRED', 'selector is required for waitForSelector.');
        await locator().waitFor({ state: 'visible', timeout });
        return { action, result: { selector, index, visible: true } };
      }
      case 'isVisible': {
        if (!selector) throw new PluginError('WEB_SELECTOR_REQUIRED', 'selector is required for isVisible.');
        const visible = await locator().isVisible().catch(() => false);
        return { action, result: visible };
      }
      case 'count': {
        if (!selector) throw new PluginError('WEB_SELECTOR_REQUIRED', 'selector is required for count.');
        return { action, result: await page.locator(selector).count() };
      }
      case 'waitForFunction': {
        if (!input.script?.trim()) throw new PluginError('WEB_SCRIPT_REQUIRED', 'script is required for waitForFunction.');
        const deadline = Date.now() + timeout;
        for (;;) {
          const value = await this.evaluateScript(input.script);
          const actual = value === null || value === undefined
            ? ''
            : typeof value === 'object' ? JSON.stringify(value) : String(value);
          const ok = input.value === undefined ? Boolean(value) : actual === input.value;
          if (ok) return { action, result: { value: actual } };
          if (Date.now() >= deadline) {
            throw new PluginError(
              'WEB_WAIT_FUNCTION_TIMEOUT',
              `waitForFunction condition was not satisfied within ${timeout}ms.`,
              actual.slice(0, 300),
            );
          }
          await sleep(200);
        }
      }
      case 'screenshot': {
        const dir = await this.evidenceDir();
        const filePath = path.join(dir, `web-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}.png`);
        const fullPage = input.fullPage === true;
        await page.screenshot({ path: filePath, fullPage });
        return { action, result: { path: filePath, fullPage }, evidence: filePath, evidenceKind: 'web-screenshot' };
      }
      case 'consoleLog':
        return { action, result: { count: this.consoleLogs.length, entries: [...this.consoleLogs] } };
      case 'exceptionLog':
        return { action, result: { count: this.exceptionLogs.length, entries: [...this.exceptionLogs] } };
      case 'networkLog':
        return { action, result: { count: this.networkLogs.length, entries: [...this.networkLogs] } };
      case 'clearLogs':
        this.consoleLogs = [];
        this.exceptionLogs = [];
        this.networkLogs = [];
        return { action, result: { cleared: true } };
      case 'coverageStart': {
        await page.coverage.startJSCoverage({ resetOnNavigation: false, reportAnonymousScripts: true });
        this.coverageActive = true;
        return { action, result: { started: true } };
      }
      case 'coverageStop': {
        if (!this.coverageActive) {
          throw new PluginError('WEB_COVERAGE_NOT_STARTED', 'JS coverage was not started; run coverageStart first.');
        }
        const entries = (await page.coverage.stopJSCoverage()) as unknown as JsCoverageEntry[];
        this.coverageActive = false;
        return await this.storeWebCoverage(entries, input.projectName);
      }
      case 'performance': {
        const metrics = await this.collectPerformanceMetrics();
        return { action, result: metrics };
      }
      case 'lighthouse': {
        const audit = await this.lighthouseWithReports(input);
        return {
          action,
          result: {
            ...audit.output,
            reportJsonPath: audit.jsonPath,
            reportHtmlPath: audit.htmlPath,
          },
          evidence: audit.htmlPath,
          evidenceKind: 'web-lighthouse',
        };
      }
      case 'assertPerformance': {
        if (!input.thresholds || Object.keys(input.thresholds).length === 0) {
          throw new PluginError('WEB_THRESHOLDS_REQUIRED', 'thresholds are required for assertPerformance.');
        }
        const metrics = await this.collectPerformanceMetrics();
        const result = evaluateWebPerformanceThresholds(
          metrics as unknown as Record<string, unknown>,
          input.thresholds,
        );
        return { action, result: { passed: result.passed, checks: result.checks, metrics } };
      }
      case 'assertLighthouse': {
        if (!input.thresholds || Object.keys(input.thresholds).length === 0) {
          throw new PluginError('WEB_THRESHOLDS_REQUIRED', 'thresholds are required for assertLighthouse.');
        }
        const audit = await this.lighthouseWithReports(input);
        const flat = buildLighthouseThresholdMetrics(audit.output);
        const result = evaluateWebPerformanceThresholds(
          flat as unknown as Record<string, unknown>,
          input.thresholds,
        );
        return {
          action,
          result: {
            passed: result.passed,
            checks: result.checks,
            scores: audit.output.scores,
            metrics: audit.output.metrics,
            reportJsonPath: audit.jsonPath,
            reportHtmlPath: audit.htmlPath,
          },
          evidence: audit.htmlPath,
          evidenceKind: 'web-lighthouse',
        };
      }
      case 'keyDown':
      case 'keyUp': {
        const key = (input.value ?? '').trim();
        if (!key) {
          throw new PluginError('WEB_KEY_REQUIRED', `value (key name, e.g. "Space" or "Control") is required for ${action}.`);
        }
        if (action === 'keyDown') await page.keyboard.down(key);
        else await page.keyboard.up(key);
        return { action, result: { key } };
      }
      case 'mouseMove': {
        if (typeof input.x !== 'number' || typeof input.y !== 'number') {
          throw new PluginError('WEB_COORDINATES_REQUIRED', 'x and y are required for mouseMove.');
        }
        await page.mouse.move(input.x, input.y, input.steps !== undefined ? { steps: input.steps } : undefined);
        return { action, result: { x: input.x, y: input.y } };
      }
      case 'mouseDown':
      case 'mouseUp': {
        const button = input.button ?? 'left';
        if (action === 'mouseDown') await page.mouse.down({ button });
        else await page.mouse.up({ button });
        return { action, result: { button } };
      }
      case 'drag': {
        const { x, y, x2, y2 } = input;
        if (typeof x !== 'number' || typeof y !== 'number' || typeof x2 !== 'number' || typeof y2 !== 'number') {
          throw new PluginError('WEB_COORDINATES_REQUIRED', 'x, y, x2 and y2 are required for drag.');
        }
        const button = input.button ?? 'left';
        const steps = input.steps ?? 10;
        const modifiers = input.modifiers ?? [];
        const holdKey = input.holdKey?.trim();
        for (const modifier of modifiers) await page.keyboard.down(modifier);
        if (holdKey) await page.keyboard.down(holdKey);
        try {
          await page.mouse.move(x, y);
          await page.mouse.down({ button });
          await page.mouse.move(x2, y2, { steps });
          await page.mouse.up({ button });
        } finally {
          if (holdKey) await page.keyboard.up(holdKey).catch(() => undefined);
          for (const modifier of [...modifiers].reverse()) await page.keyboard.up(modifier).catch(() => undefined);
        }
        return { action, result: { from: [x, y], to: [x2, y2], steps, button, modifiers, holdKey: holdKey ?? null } };
      }
      case 'wheel': {
        const dx = input.dx ?? 0;
        const dy = input.dy ?? 0;
        if (typeof dx !== 'number' || typeof dy !== 'number' || (dx === 0 && dy === 0)) {
          throw new PluginError('WEB_WHEEL_DELTA_REQUIRED', 'wheel requires dx and/or dy (non-zero numbers).');
        }
        if (input.x !== undefined || input.y !== undefined) {
          if (typeof input.x !== 'number' || typeof input.y !== 'number') {
            throw new PluginError('WEB_COORDINATES_REQUIRED', 'wheel needs both x and y when a position is given.');
          }
          await page.mouse.move(input.x, input.y);
        }
        const modifiers = input.modifiers ?? [];
        for (const modifier of modifiers) await page.keyboard.down(modifier);
        try {
          await page.mouse.wheel(dx, dy);
        } finally {
          for (const modifier of [...modifiers].reverse()) await page.keyboard.up(modifier).catch(() => undefined);
        }
        await sleep(100);
        return {
          action,
          result: {
            dx,
            dy,
            modifiers,
            scrollX: await page.evaluate('window.scrollX'),
            scrollY: await page.evaluate('window.scrollY'),
          },
        };
      }
      default:
        throw new PluginError(
          'WEB_UNKNOWN_ACTION',
          `Unsupported web action "${action}". Supported: title, url, text, content, html, evaluate, click, dblclick, hover, fill, type, press, check, uncheck, select, setViewport, scroll, goBack, reload, waitForSelector, isVisible, count, waitForFunction, screenshot, consoleLog, exceptionLog, networkLog, clearLogs, coverageStart, coverageStop, performance, lighthouse, assertPerformance, assertLighthouse, keyDown, keyUp, mouseMove, mouseDown, mouseUp, drag, wheel.`,
        );
    }
  }

  private async storeWebCoverage(entries: JsCoverageEntry[], projectName?: string): Promise<WebActionOutput> {
    const page = this.requirePage();
    const summary = summarizeJsCoverage(entries);
    const currentUrl = page.url();
    let origin = '';
    try {
      origin = new URL(currentUrl).origin;
    } catch {
      origin = '';
    }
    const name = projectName?.trim() || (origin ? new URL(currentUrl).hostname : 'web');
    const dir = await this.evidenceDir();
    const reportPath = path.join(
      dir,
      `coverage-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}.json`,
    );
    let snapshot: CoverageSnapshot | undefined;
    if (this.config.getStore) {
      const store = await this.config.getStore();
      snapshot = await store.createCoverageSnapshot({
        projectName: name,
        projectRoot: origin || currentUrl,
        summaryPath: currentUrl,
        capturedAt: new Date().toISOString(),
        lines: summary.lines,
        statements: summary.statements,
        functions: summary.functions,
        branches: summary.branches,
        fileCount: summary.fileCount,
        details: summary.files,
      });
    }
    await writeFile(
      reportPath,
      JSON.stringify(
        {
          projectName: name,
          url: currentUrl,
          capturedAt: new Date().toISOString(),
          ...(snapshot ? { snapshotId: snapshot.id } : {}),
          lines: summary.lines,
          statements: summary.statements,
          functions: summary.functions,
          branches: summary.branches,
          fileCount: summary.fileCount,
          files: summary.files,
        },
        null,
        2,
      ),
      'utf8',
    );
    return {
      action: 'coverageStop',
      result: {
        ...(snapshot ? { snapshotId: snapshot.id } : {}),
        summary: {
          lines: summary.lines,
          statements: summary.statements,
          functions: summary.functions,
          branches: summary.branches,
          fileCount: summary.fileCount,
        },
        reportPath,
      },
      evidence: reportPath,
      evidenceKind: 'web-coverage',
    };
  }
}

export type WebCaseStep = Extract<CaseStep, { action: 'web' }>;

export interface WebCaseStepOutcome {
  message: string;
  details?: Record<string, unknown>;
  evidence?: Array<{ kind: string; path: string }>;
}

export interface WebServiceApi {
  launch(input: WebLaunchInput): Promise<WebSessionInfo>;
  goto(url: string, timeoutMs?: number): Promise<WebSessionInfo>;
  runAction(input: WebActionInput): Promise<WebActionOutput>;
  close(): Promise<void>;
  status?(): Promise<WebStatus>;
  getDataDir?(): string;
}

async function pollWebUntil(
  timeoutMs: number,
  check: () => Promise<
    { ok: true; message: string; details: Record<string, unknown> }
    | { ok: false; detail: string }
  >,
  errorCode: string,
  errorMessage: string,
): Promise<WebCaseStepOutcome> {
  const deadline = Date.now() + timeoutMs;
  let lastDetail = '';
  for (;;) {
    const result = await check();
    if (result.ok) return { message: result.message, details: result.details };
    lastDetail = result.detail;
    if (Date.now() >= deadline) {
      throw new PluginError(errorCode, `${errorMessage} (waited ${timeoutMs}ms).`, lastDetail);
    }
    await sleep(300);
  }
}

function resolveWebBaseline(service: WebServiceApi, name: string, extension: string): string {
  if (path.isAbsolute(name)) return name;
  const baseDir = service.getDataDir?.() ?? process.cwd();
  const safeName = name.trim().replace(/[\\/:*?"<>|]/g, '_') || 'baseline';
  return path.join(baseDir, 'visual-baselines', 'web', `${safeName}${extension}`);
}

function compareData(actual: string, expected: string, operator: string | undefined): boolean {
  switch (operator ?? 'eq') {
    case 'ne':
      return actual !== expected;
    case 'contains':
      return actual.includes(expected);
    case 'gt':
      return Number(actual) > Number(expected);
    case 'lt':
      return Number(actual) < Number(expected);
    case 'gte':
      return Number(actual) >= Number(expected);
    case 'lte':
      return Number(actual) <= Number(expected);
    case 'regex':
      try {
        return new RegExp(expected).test(actual);
      } catch {
        return false;
      }
    case 'eq':
    default:
      return actual === expected;
  }
}

export async function runWebCaseStep(service: WebServiceApi, step: WebCaseStep): Promise<WebCaseStepOutcome> {
  const command = step.command.trim();
  const timeoutMs = step.timeoutMs ?? 5000;
  switch (command) {
    case 'launch': {
      const info = await service.launch({
        ...(step.url ? { url: step.url } : {}),
        ...(step.value ? { browserPath: step.value } : {}),
        ...(step.timeoutMs !== undefined ? { timeoutMs: step.timeoutMs } : {}),
      });
      return { message: `Browser page ready: ${info.url}`, details: { ...info } };
    }
    case 'goto': {
      if (!step.url?.trim()) throw new PluginError('WEB_URL_REQUIRED', 'url is required for the web goto command.');
      const info = await service.goto(step.url, step.timeoutMs);
      return { message: `Opened ${info.url}.`, details: { ...info } };
    }
    case 'close': {
      await service.close();
      return { message: 'Browser closed.' };
    }
    case 'assertTitle': {
      const expected = (step.value ?? step.text ?? '').trim();
      if (!expected) throw new PluginError('WEB_VALUE_REQUIRED', 'value is required for the web assertTitle command.');
      return await pollWebUntil(
        timeoutMs,
        async () => {
          const title = String((await service.runAction({ action: 'title' })).result ?? '');
          if (title.includes(expected)) {
            return { ok: true, message: `Page title contains "${expected}".`, details: { title, expected } };
          }
          return { ok: false, detail: `Title is "${title}".` };
        },
        'WEB_TITLE_MISMATCH',
        `Page title did not contain "${expected}"`,
      );
    }
    case 'assertUrl': {
      const expected = (step.value ?? step.text ?? '').trim();
      if (!expected) throw new PluginError('WEB_VALUE_REQUIRED', 'value is required for the web assertUrl command.');
      return await pollWebUntil(
        timeoutMs,
        async () => {
          const url = String((await service.runAction({ action: 'url' })).result ?? '');
          if (url.includes(expected)) {
            return { ok: true, message: `Page URL contains "${expected}".`, details: { url, expected } };
          }
          return { ok: false, detail: `URL is ${url}.` };
        },
        'WEB_URL_MISMATCH',
        `Page URL did not contain "${expected}"`,
      );
    }
    case 'assertText': {
      if (!step.text?.trim()) throw new PluginError('WEB_TEXT_REQUIRED', 'text is required for the web assertText command.');
      const expectedText = step.text;
      return await pollWebUntil(
        timeoutMs,
        async () => {
          const text = String((await service.runAction({
            action: 'text',
            ...(step.selector ? { selector: step.selector } : {}),
          })).result ?? '');
          if (text.includes(expectedText)) {
            return { ok: true, message: `Page text contains "${expectedText}".`, details: { text: expectedText, ...(step.selector ? { selector: step.selector } : {}) } };
          }
          return { ok: false, detail: `Text sample: ${text.slice(0, 200)}` };
        },
        'WEB_TEXT_NOT_FOUND',
        `Page text "${expectedText}" was not found`,
      );
    }
    case 'assertVisible':
    case 'assertHidden': {
      if (!step.selector?.trim()) throw new PluginError('WEB_SELECTOR_REQUIRED', `selector is required for the web ${command} command.`);
      const wantVisible = command === 'assertVisible';
      return await pollWebUntil(
        timeoutMs,
        async () => {
          const result = await service.runAction({ action: 'isVisible', selector: step.selector, ...(step.index !== undefined ? { index: step.index } : {}) });
          const visible = result.result === true;
          if (visible === wantVisible) {
            return { ok: true, message: `Element "${step.selector}" is ${visible ? 'visible' : 'hidden'}.`, details: { selector: step.selector, visible } };
          }
          return { ok: false, detail: `Element "${step.selector}" visible=${visible}` };
        },
        'WEB_VISIBILITY_MISMATCH',
        `Element "${step.selector}" was not ${wantVisible ? 'visible' : 'hidden'}`,
      );
    }
    case 'assertExists':
    case 'assertNotExists': {
      if (!step.selector?.trim()) throw new PluginError('WEB_SELECTOR_REQUIRED', `selector is required for the web ${command} command.`);
      const wantExists = command === 'assertExists';
      return await pollWebUntil(
        timeoutMs,
        async () => {
          const count = Number((await service.runAction({ action: 'count', selector: step.selector })).result ?? 0);
          if ((count > 0) === wantExists) {
            return { ok: true, message: `Element "${step.selector}" ${wantExists ? 'exists' : 'is absent'} (count=${count}).`, details: { selector: step.selector, count } };
          }
          return { ok: false, detail: `count=${count}` };
        },
        'WEB_ELEMENT_MISMATCH',
        `Element "${step.selector}" ${wantExists ? 'was not found' : 'was still present'}`,
      );
    }
    case 'assertCount': {
      if (!step.selector?.trim()) throw new PluginError('WEB_SELECTOR_REQUIRED', 'selector is required for the web assertCount command.');
      if (step.value === undefined) throw new PluginError('WEB_VALUE_REQUIRED', 'value is required for the web assertCount command.');
      return await pollWebUntil(
        timeoutMs,
        async () => {
          const count = Number((await service.runAction({ action: 'count', selector: step.selector })).result ?? 0);
          if (compareData(String(count), step.value ?? '', step.operator)) {
            return { ok: true, message: `Element count for "${step.selector}" is ${count}.`, details: { selector: step.selector, count, operator: step.operator ?? 'eq' } };
          }
          return { ok: false, detail: `count=${count}` };
        },
        'WEB_COUNT_MISMATCH',
        `Element count for "${step.selector}" did not satisfy ${step.operator ?? 'eq'} ${step.value}`,
      );
    }
    case 'waitForFunction': {
      if (!step.script?.trim()) throw new PluginError('WEB_SCRIPT_REQUIRED', 'script is required for the web waitForFunction command.');
      const evaluated = await service.runAction({
        action: 'waitForFunction',
        script: step.script,
        timeoutMs,
        ...(step.value !== undefined ? { value: step.value } : {}),
      });
      return { message: 'waitForFunction condition satisfied.', details: { ...(evaluated.result as Record<string, unknown> ?? {}) } };
    }
    case 'evaluate':
    case 'assertData': {
      if (!step.script?.trim()) throw new PluginError('WEB_SCRIPT_REQUIRED', 'script is required for the web evaluate command.');
      const evaluated = await service.runAction({ action: 'evaluate', script: step.script });
      const value = evaluated.result;
      const actual = value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
      if (command === 'assertData') {
        if (step.value === undefined) throw new PluginError('WEB_VALUE_REQUIRED', 'value is required for the web assertData command.');
        return await pollWebUntil(
          timeoutMs,
          async () => (compareData(actual, step.value ?? '', step.operator)
            ? { ok: true, message: `Evaluate result satisfies ${step.operator ?? 'eq'} ${step.value}.`, details: { actual } }
            : { ok: false, detail: `actual=${actual.slice(0, 200)}` }),
          'WEB_DATA_MISMATCH',
          `Evaluate result did not satisfy ${step.operator ?? 'eq'} ${step.value}`,
        );
      }
      return { message: `Evaluated script: ${actual.slice(0, 120)}`, details: { result: value } };
    }
    case 'assertConsole': {
      if (!step.text?.trim()) throw new PluginError('WEB_TEXT_REQUIRED', 'text is required for the web assertConsole command.');
      const expectedText = step.text;
      const level = step.value?.trim().toLowerCase();
      return await pollWebUntil(
        timeoutMs,
        async () => {
          const log = await service.runAction({ action: 'consoleLog' });
          const entries = ((log.result as { entries?: unknown[] } | null)?.entries ?? []);
          const matched = entries.filter((entry) => {
            const record = entry as Record<string, unknown>;
            const type = String(record?.type ?? '').toLowerCase();
            if (level && type !== level) return false;
            return JSON.stringify(entry ?? null).includes(expectedText);
          });
          if (matched.length > 0) {
            return { ok: true, message: `Console output matched "${expectedText}".`, details: { expected: expectedText, level: level ?? null, matched: matched.length } };
          }
          return { ok: false, detail: `Captured console entries: ${entries.length}` };
        },
        'WEB_CONSOLE_NOT_FOUND',
        `Console output containing "${expectedText}" was not found`,
      );
    }
    case 'assertNetwork': {
      if (!step.text?.trim()) throw new PluginError('WEB_TEXT_REQUIRED', 'text is required for the web assertNetwork command.');
      const expectedText = step.text;
      const expectedStatus = step.value?.trim();
      return await pollWebUntil(
        timeoutMs,
        async () => {
          const log = await service.runAction({ action: 'networkLog' });
          const entries = ((log.result as { entries?: unknown[] } | null)?.entries ?? []);
          const matched = entries.filter((entry) => {
            const record = entry as Record<string, unknown>;
            if (!String(record?.url ?? '').includes(expectedText)) return false;
            if (expectedStatus) return String(record?.statusCode ?? '') === expectedStatus;
            return true;
          });
          if (matched.length > 0) {
            const last = matched[matched.length - 1] as Record<string, unknown>;
            return { ok: true, message: `Network request matched "${expectedText}"${expectedStatus ? ` (${expectedStatus})` : ''}.`, details: { url: last?.url ?? null, statusCode: last?.statusCode ?? null, matched: matched.length } };
          }
          return { ok: false, detail: `Captured network entries: ${entries.length}` };
        },
        'WEB_NETWORK_NOT_FOUND',
        `Network request containing "${expectedText}" was not found`,
      );
    }
    case 'assertNoException': {
      const log = await service.runAction({ action: 'exceptionLog' });
      const entries = ((log.result as { entries?: unknown[] } | null)?.entries ?? []);
      if (entries.length > 0) {
        const first = entries[0] as { message?: string } | undefined;
        throw new PluginError('WEB_PAGE_ERROR', `Page error captured: ${String(first?.message ?? '').slice(0, 300)}`, JSON.stringify(entries.slice(0, 3)).slice(0, 2000));
      }
      return { message: 'No page error was captured.', details: { exceptions: 0 } };
    }
    case 'assertPerformance':
    case 'assertLighthouse': {
      if (!step.thresholds || Object.keys(step.thresholds).length === 0) {
        throw new PluginError('WEB_THRESHOLDS_REQUIRED', `thresholds are required for the web ${command} command.`);
      }
      const outcome = await service.runAction({
        action: command,
        thresholds: step.thresholds,
        ...(step.url ? { url: step.url } : {}),
      });
      const result = (outcome.result ?? {}) as { passed?: boolean; checks?: unknown[] };
      if (result.passed === false) {
        throw new PluginError(
          command === 'assertLighthouse' ? 'WEB_LIGHTHOUSE_THRESHOLD' : 'WEB_PERFORMANCE_THRESHOLD',
          `Web ${command} threshold not met.`,
          JSON.stringify(result.checks ?? result).slice(0, 2000),
        );
      }
      return {
        message: `Web ${command} thresholds passed.`,
        details: { ...(outcome.result as Record<string, unknown> | null ?? {}) },
        ...(outcome.evidence
          ? { evidence: [{ kind: outcome.evidenceKind ?? 'web-lighthouse', path: outcome.evidence }] }
          : {}),
      };
    }
    case 'assertScreenshot': {
      const baselineName = step.baseline?.trim();
      if (!baselineName) throw new PluginError('WEB_BASELINE_REQUIRED', 'baseline is required for the web assertScreenshot command.');
      const baselinePath = resolveWebBaseline(service, baselineName, '.png');
      const shot = await service.runAction({ action: 'screenshot', ...(step.fullPage ? { fullPage: true } : {}) });
      const shotPath = (shot.result as { path?: string } | null)?.path;
      if (!shotPath) throw new PluginError('WEB_SCREENSHOT_FAILED', 'Web screenshot was not saved.');
      if (!existsSync(baselinePath)) {
        await mkdir(path.dirname(baselinePath), { recursive: true });
        await writeFile(baselinePath, await readFile(shotPath));
        return { message: `Visual baseline created at ${baselinePath}.`, details: { baseline: baselinePath, created: true, screenshot: shotPath }, evidence: [{ kind: 'web-screenshot', path: shotPath }, { kind: 'visual-baseline', path: baselinePath }] };
      }
      const threshold = step.threshold ?? 0.001;
      const diff = diffPng(await readFile(baselinePath), await readFile(shotPath));
      if (!diff.sizeMismatch && diff.ratio <= threshold) {
        return { message: `Screenshot matches baseline (diff ${(diff.ratio * 100).toFixed(3)}%).`, details: { baseline: baselinePath, screenshot: shotPath, ratio: diff.ratio, threshold }, evidence: [{ kind: 'web-screenshot', path: shotPath }] };
      }
      let diffPath: string | undefined;
      if (diff.diff) {
        diffPath = path.join(path.dirname(shotPath), `visual-diff-${Date.now()}.png`);
        await writeFile(diffPath, diff.diff);
      }
      throw new PluginError('WEB_VISUAL_DIFF', `Screenshot differs from baseline "${baselineName}" by ${(diff.ratio * 100).toFixed(3)}% (threshold ${(threshold * 100).toFixed(3)}%).`, JSON.stringify({ baseline: baselinePath, screenshot: shotPath, diff: diffPath ?? null, diffPixels: diff.diffPixels, totalPixels: diff.totalPixels }));
    }
    default: {
      const outcome = await service.runAction({
        action: command,
        ...(step.selector !== undefined ? { selector: step.selector } : {}),
        ...(step.index !== undefined ? { index: step.index } : {}),
        ...(step.value !== undefined ? { value: step.value } : {}),
        ...(step.url !== undefined ? { url: step.url } : {}),
        ...(step.script !== undefined ? { script: step.script } : {}),
        ...(step.text !== undefined ? { text: step.text } : {}),
        ...(step.timeoutMs !== undefined ? { timeoutMs: step.timeoutMs } : {}),
        ...(step.fullPage !== undefined ? { fullPage: step.fullPage } : {}),
        ...(step.projectName !== undefined ? { projectName: step.projectName } : {}),
        ...(step.thresholds !== undefined ? { thresholds: step.thresholds } : {}),
        ...(step.x !== undefined ? { x: step.x } : {}),
        ...(step.y !== undefined ? { y: step.y } : {}),
        ...(step.x2 !== undefined ? { x2: step.x2 } : {}),
        ...(step.y2 !== undefined ? { y2: step.y2 } : {}),
        ...(step.dx !== undefined ? { dx: step.dx } : {}),
        ...(step.dy !== undefined ? { dy: step.dy } : {}),
        ...(step.steps !== undefined ? { steps: step.steps } : {}),
        ...(step.button !== undefined ? { button: step.button } : {}),
        ...(step.modifiers !== undefined ? { modifiers: step.modifiers } : {}),
        ...(step.holdKey !== undefined ? { holdKey: step.holdKey } : {}),
      });
      const details = outcome.result && typeof outcome.result === 'object'
        ? { ...(outcome.result as Record<string, unknown>) }
        : { result: outcome.result ?? null };
      return {
        message: `Web ${command} completed.`,
        details,
        ...(outcome.evidence ? { evidence: [{ kind: outcome.evidenceKind ?? 'web-screenshot', path: outcome.evidence }] } : {}),
      };
    }
  }
}
