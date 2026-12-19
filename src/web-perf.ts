import { PluginError } from './errors.js';

export interface WebPerfMetrics {
  url: string;
  ttfbMs: number | null;
  domContentLoadedMs: number | null;
  loadMs: number | null;
  fcpMs: number | null;
  lcpMs: number | null;
  cls: number;
  tbtMs: number;
  longTaskCount: number;
  jsHeapUsedBytes: number | null;
  resourceCount: number;
  transferBytes: number;
  domNodes: number;
}

export interface WebPerfThresholdCheck {
  metric: string;
  actual: number | null;
  threshold: number;
  operator: 'lte' | 'gte';
  passed: boolean;
}

export interface WebPerfThresholdResult {
  passed: boolean;
  checks: WebPerfThresholdCheck[];
}

export interface LighthouseScores {
  performance: number | null;
  accessibility: number | null;
  bestPractices: number | null;
  seo: number | null;
}

export interface LighthouseAuditOutput {
  scores: LighthouseScores;
  metrics: {
    fcpMs: number | null;
    lcpMs: number | null;
    cls: number | null;
    tbtMs: number | null;
    speedIndexMs: number | null;
    ttiMs: number | null;
    ttfbMs: number | null;
    totalByteWeight: number | null;
    domNodes: number | null;
  };
  fetchTime?: string;
  finalUrl?: string;
  lighthouseVersion?: string;
}

const SCORE_METRICS = new Set(['performanceScore', 'accessibilityScore', 'bestPracticesScore', 'seoScore']);

/**
 * Thresholds use "lower is better" semantics (metric <= threshold) except the
 * Lighthouse score keys performanceScore/accessibilityScore/bestPracticesScore/seoScore
 * which use "at least" semantics (score >= threshold).
 */
export function evaluateWebPerformanceThresholds(
  metrics: Record<string, unknown>,
  thresholds: Record<string, number>,
): WebPerfThresholdResult {
  const checks: WebPerfThresholdCheck[] = [];
  for (const [metric, threshold] of Object.entries(thresholds)) {
    const raw = metrics[metric];
    const actual = typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
    const operator: 'lte' | 'gte' = SCORE_METRICS.has(metric) ? 'gte' : 'lte';
    const passed = actual === null ? false : operator === 'gte' ? actual >= threshold : actual <= threshold;
    checks.push({ metric, actual, threshold, operator, passed });
  }
  return { passed: checks.every((check) => check.passed), checks };
}

/** Flatten a Lighthouse audit output into names accepted by evaluateWebPerformanceThresholds. */
export function buildLighthouseThresholdMetrics(result: LighthouseAuditOutput): Record<string, number | null> {
  return {
    performanceScore: result.scores.performance,
    accessibilityScore: result.scores.accessibility,
    bestPracticesScore: result.scores.bestPractices,
    seoScore: result.scores.seo,
    ...result.metrics,
  };
}

const dynamicImport = new Function('specifier', 'return import(specifier)') as (specifier: string) => Promise<unknown>;

interface LighthouseModule {
  default: (
    url: string,
    flags: Record<string, unknown>,
  ) => Promise<{ lhr: LighthouseRawReport } | undefined>;
}

interface ChromeLauncherModule {
  launch: (options: Record<string, unknown>) => Promise<{ port: number; kill: () => Promise<void> }>;
}

interface LighthouseRawReport {
  fetchTime?: string;
  finalDisplayedUrl?: string;
  finalUrl?: string;
  lighthouseVersion?: string;
  categories?: Record<string, { score?: number | null }>;
  audits?: Record<string, { numericValue?: number } | undefined>;
}

function roundNumber(value: number | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : null;
}

function roundDecimal(value: number | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 1000) / 1000 : null;
}

export async function runLighthouseAudit(input: {
  url: string;
  browserPath?: string;
  categories?: string[];
  timeoutMs?: number;
}): Promise<LighthouseAuditOutput> {
  const { default: lighthouse } = await dynamicImport('lighthouse') as LighthouseModule;
  const { launch: launchChrome } = await dynamicImport('chrome-launcher') as ChromeLauncherModule;

  const previousChromePath = process.env.CHROME_PATH;
  if (input.browserPath) process.env.CHROME_PATH = input.browserPath;
  let chrome: { port: number; kill: () => Promise<void> } | undefined;
  const timeoutMs = input.timeoutMs ?? 180_000;
  try {
    chrome = await launchChrome({
      chromeFlags: ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
      logLevel: 'error',
    });
    const categories = input.categories && input.categories.length > 0
      ? input.categories
      : ['performance', 'accessibility', 'best-practices', 'seo'];
    const run = lighthouse(input.url, {
      port: chrome.port,
      output: 'json',
      logLevel: 'error',
      onlyCategories: categories,
      formFactor: 'desktop',
      screenEmulation: { mobile: false, width: 1440, height: 900, deviceScaleFactor: 1, disabled: false },
    });
    const timeout = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error(`Lighthouse did not finish within ${timeoutMs}ms`)), timeoutMs);
    });
    const result = await Promise.race([run, timeout]);
    if (!result || !result.lhr) {
      throw new PluginError('WEB_LIGHTHOUSE_FAILED', 'Lighthouse did not return a report.');
    }
    const lhr = result.lhr;
    const audits = lhr.audits ?? {};
    const categoryScore = (key: string): number | null => {
      const score = lhr.categories?.[key]?.score;
      return typeof score === 'number' ? Math.round(score * 100) : null;
    };
    const numeric = (id: string): number | undefined => audits[id]?.numericValue;
    return {
      scores: {
        performance: categoryScore('performance'),
        accessibility: categoryScore('accessibility'),
        bestPractices: categoryScore('best-practices'),
        seo: categoryScore('seo'),
      },
      metrics: {
        fcpMs: roundNumber(numeric('first-contentful-paint')),
        lcpMs: roundNumber(numeric('largest-contentful-paint')),
        cls: roundDecimal(numeric('cumulative-layout-shift')),
        tbtMs: roundNumber(numeric('total-blocking-time')),
        speedIndexMs: roundNumber(numeric('speed-index')),
        ttiMs: roundNumber(numeric('interactive')),
        ttfbMs: roundNumber(numeric('server-response-time')),
        totalByteWeight: roundNumber(numeric('total-byte-weight')),
        domNodes: roundNumber(numeric('dom-size')),
      },
      ...(lhr.fetchTime ? { fetchTime: lhr.fetchTime } : {}),
      ...(lhr.finalDisplayedUrl || lhr.finalUrl ? { finalUrl: lhr.finalDisplayedUrl || lhr.finalUrl || '' } : {}),
      ...(lhr.lighthouseVersion ? { lighthouseVersion: lhr.lighthouseVersion } : {}),
    };
  } catch (error) {
    if (error instanceof PluginError) throw error;
    throw new PluginError(
      'WEB_LIGHTHOUSE_FAILED',
      `Lighthouse audit failed for ${input.url}.`,
      (error as Error).message,
    );
  } finally {
    try {
      await chrome?.kill();
    } catch {
      // ignore
    }
    if (input.browserPath) {
      if (previousChromePath === undefined) delete process.env.CHROME_PATH;
      else process.env.CHROME_PATH = previousChromePath;
    }
  }
}

export function renderLighthouseHtml(result: LighthouseAuditOutput, title = 'Lighthouse 网页性能报告'): string {
  const scoreRows = Object.entries(result.scores)
    .map(([key, value]) => `<tr><td>${key}</td><td>${value ?? '-'}</td></tr>`)
    .join('\n');
  const metricRows = Object.entries(result.metrics)
    .map(([key, value]) => `<tr><td>${key}</td><td>${value ?? '-'}</td></tr>`)
    .join('\n');
  const escape = (value: string): string => value.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] ?? c));
  return [
    '<!doctype html>',
    '<html lang="zh-CN"><head><meta charset="utf-8"><title>Lighthouse 网页性能报告</title>',
    '<style>body{font-family:Segoe UI,Microsoft YaHei,sans-serif;margin:32px;color:#1f2937}h1{font-size:22px}table{border-collapse:collapse;margin:12px 0 24px}td,th{border:1px solid #d1d5db;padding:6px 12px;text-align:left}th{background:#f3f4f6}</style>',
    '</head><body>',
    `<h1>${escape(title)}</h1>`,
    `<p>URL: ${escape(result.finalUrl ?? '')}</p>`,
    `<p>采集时间: ${escape(result.fetchTime ?? '')}${result.lighthouseVersion ? ` · Lighthouse ${escape(result.lighthouseVersion)}` : ''}</p>`,
    '<h2>分类评分（0-100）</h2><table><tr><th>类别</th><th>评分</th></tr>',
    scoreRows,
    '</table><h2>核心指标</h2><table><tr><th>指标</th><th>数值</th></tr>',
    metricRows,
    '</table></body></html>',
  ].join('\n');
}
