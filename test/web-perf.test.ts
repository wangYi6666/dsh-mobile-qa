import { describe, expect, it } from 'vitest';
import {
  buildLighthouseThresholdMetrics,
  evaluateWebPerformanceThresholds,
  renderLighthouseHtml,
  type LighthouseAuditOutput,
} from '../src/web-perf.js';

const lighthouseOutput: LighthouseAuditOutput = {
  scores: { performance: 98, accessibility: 100, bestPractices: 100, seo: 92 },
  metrics: { fcpMs: 847, lcpMs: 847, cls: 0, tbtMs: 17, speedIndexMs: 847, ttiMs: 935, ttfbMs: 8, totalByteWeight: 14554, domNodes: 44 },
};

describe('web performance thresholds', () => {
  it('evaluates "lower is better" metrics and "higher is better" scores', () => {
    const metrics = { lcpMs: 2000, fcpMs: 900, cls: 0.05, tbtMs: 100, performanceScore: 85 };
    expect(evaluateWebPerformanceThresholds(metrics, { lcpMs: 2500, cls: 0.1, performanceScore: 80 }).passed).toBe(true);
    const failed = evaluateWebPerformanceThresholds(metrics, { lcpMs: 1500, performanceScore: 90, tbtMs: 150 });
    expect(failed.passed).toBe(false);
    expect(failed.checks).toHaveLength(3);
    expect(failed.checks.find((check) => check.metric === 'lcpMs')).toMatchObject({ passed: false, operator: 'lte' });
    expect(failed.checks.find((check) => check.metric === 'performanceScore')).toMatchObject({ passed: false, operator: 'gte' });
    expect(failed.checks.find((check) => check.metric === 'tbtMs')).toMatchObject({ passed: true });
  });

  it('treats missing metrics as failures', () => {
    const result = evaluateWebPerformanceThresholds({}, { lcpMs: 2500 });
    expect(result.passed).toBe(false);
    expect(result.checks[0]).toMatchObject({ metric: 'lcpMs', actual: null, passed: false });
  });

  it('flattens Lighthouse results for threshold evaluation and renders an HTML report', () => {
    const flat = buildLighthouseThresholdMetrics(lighthouseOutput);
    expect(flat).toMatchObject({ performanceScore: 98, accessibilityScore: 100, seoScore: 92, lcpMs: 847 });
    expect(evaluateWebPerformanceThresholds(flat, { performanceScore: 90, accessibilityScore: 100, lcpMs: 2500 }).passed).toBe(true);
    expect(evaluateWebPerformanceThresholds(flat, { seoScore: 95 }).passed).toBe(false);

    const html = renderLighthouseHtml(lighthouseOutput);
    expect(html).toContain('Lighthouse 网页性能报告');
    expect(html).toContain('performance');
    expect(html).toContain('847');
    expect(html).toContain('<table>');
  });
});
