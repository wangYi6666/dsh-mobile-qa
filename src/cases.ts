import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import { PluginError } from './errors.js';

const packageNameSchema = z.string().regex(/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/, 'Invalid Android package name');
const activitySchema = z.string().regex(/^[A-Za-z0-9_.]+\/[A-Za-z0-9_.$]+$/, 'Invalid Android activity component');
const nonNegativeInt = z.number().int().min(0);
const positiveInt = z.number().int().positive();

const commonShape = {
  description: z.string().optional(),
  expected: z.string().optional(),
  timeoutMs: positiveInt.optional(),
  retry: z.number().int().min(0).max(10).default(0),
  retryDelayMs: nonNegativeInt.max(60_000).default(250),
  extract: z.record(z.string(), z.string()).optional(),
};

const stepSchema = z.discriminatedUnion('action', [
  z
    .object({
      ...commonShape,
      action: z.literal('startApp'),
      packageName: packageNameSchema,
      activity: activitySchema.optional(),
    })
    .strict(),
  z
    .object({
      ...commonShape,
      action: z.literal('tap'),
      x: nonNegativeInt,
      y: nonNegativeInt,
    })
    .strict(),
  z
    .object({
      ...commonShape,
      action: z.literal('tapText'),
      text: z.string().min(1),
      exact: z.boolean().optional(),
      index: nonNegativeInt.optional(),
    })
    .strict(),
  z
    .object({
      ...commonShape,
      action: z.literal('swipe'),
      x1: nonNegativeInt,
      y1: nonNegativeInt,
      x2: nonNegativeInt,
      y2: nonNegativeInt,
      durationMs: z.number().int().min(50).max(10_000).default(300),
    })
    .strict(),
  z
    .object({
      ...commonShape,
      action: z.literal('inputText'),
      text: z.string().min(1),
    })
    .strict(),
  z
    .object({
      ...commonShape,
      action: z.literal('keyEvent'),
      key: z.string().min(1),
    })
    .strict(),
  z
    .object({
      ...commonShape,
      action: z.literal('assertText'),
      text: z.string().min(1),
      exact: z.boolean().optional(),
      timeoutMs: positiveInt.default(5000),
      pollMs: z.number().int().min(50).max(5000).default(300),
    })
    .strict(),
  z
    .object({
      ...commonShape,
      action: z.literal('assertApp'),
      packageName: packageNameSchema,
      timeoutMs: positiveInt.default(5000),
      pollMs: z.number().int().min(50).max(5000).default(300),
    })
    .strict(),
  z
    .object({
      ...commonShape,
      action: z.literal('devtools'),
      command: z.string().min(1),
      projectPath: z.string().optional(),
      cliPath: z.string().optional(),
      wsEndpoint: z.string().optional(),
      autoPort: nonNegativeInt.optional(),
      auto: z.boolean().optional(),
      selector: z.string().optional(),
      index: nonNegativeInt.optional(),
      value: z.string().optional(),
      text: z.string().optional(),
      url: z.string().optional(),
      navigateType: z.enum(['navigateTo', 'redirectTo', 'reLaunch', 'switchTab', 'navigateBack']).optional(),
      script: z.string().optional(),
      argsJson: z.string().optional(),
      method: z.string().optional(),
      resultJson: z.string().optional(),
      dataPath: z.string().optional(),
      includeWxml: z.boolean().optional(),
      includeData: z.boolean().optional(),
      all: z.boolean().optional(),
      trustProject: z.boolean().optional(),
      ms: z.number().int().min(0).max(120_000).optional(),
      operator: z.enum(['eq', 'ne', 'contains', 'gt', 'lt', 'gte', 'lte', 'regex']).optional(),
      baseline: z.string().optional(),
      threshold: z.number().min(0).max(1).optional(),
      mode: z.enum(['frames', 'screen']).optional(),
      region: z.string().optional(),
      fps: z.number().int().min(1).max(60).optional(),
    })
    .strict(),
  z
    .object({
      ...commonShape,
      action: z.literal('web'),
      command: z.string().min(1),
      url: z.string().optional(),
      selector: z.string().optional(),
      index: nonNegativeInt.optional(),
      value: z.string().optional(),
      text: z.string().optional(),
      script: z.string().optional(),
      projectName: z.string().optional(),
      baseline: z.string().optional(),
      threshold: z.number().min(0).max(1).optional(),
      fullPage: z.boolean().optional(),
      operator: z.enum(['eq', 'ne', 'contains', 'gt', 'lt', 'gte', 'lte', 'regex']).optional(),
      thresholds: z.record(z.string(), z.number()).optional(),
      x: z.number().optional(),
      y: z.number().optional(),
      x2: z.number().optional(),
      y2: z.number().optional(),
      dx: z.number().optional(),
      dy: z.number().optional(),
      steps: z.number().int().min(1).max(1000).optional(),
      button: z.enum(['left', 'right', 'middle']).optional(),
      modifiers: z.array(z.string()).optional(),
      holdKey: z.string().optional(),
    })
    .strict(),
  z
    .object({
      ...commonShape,
      action: z.literal('sleep'),
      ms: z.number().int().min(0).max(120_000),
    })
    .strict(),
  z
    .object({
      ...commonShape,
      action: z.literal('screenshot'),
    })
    .strict(),
]);

export const testCaseSchema = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9._-]+$/, 'Case id may only contain letters, numbers, dot, underscore and hyphen'),
    name: z.string().min(1),
    description: z.string().optional(),
    module: z.string().optional(),
    requirementIds: z.array(z.string()).default([]),
    priority: z.enum(['P0', 'P1', 'P2', 'P3']).default('P2'),
    type: z
      .enum(['functional', 'smoke', 'regression', 'ui', 'boundary', 'negative', 'performance'])
      .default('functional'),
    source: z.string().optional(),
    tags: z.array(z.string()).default([]),
    variables: z
      .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
      .default({}),
    preconditions: z.array(z.string()).default([]),
    coverage: z
      .object({
        collect: z.boolean().default(true),
        projectPath: z.string().optional(),
        projectName: z.string().optional(),
        minLines: z.number().min(0).max(100).optional(),
        minStatements: z.number().min(0).max(100).optional(),
        minFunctions: z.number().min(0).max(100).optional(),
        minBranches: z.number().min(0).max(100).optional(),
      })
      .strict()
      .optional(),
    steps: z.array(stepSchema).min(1).max(500),
  })
  .strict();

export type TestCase = z.infer<typeof testCaseSchema>;
export type CaseStep = z.infer<typeof stepSchema>;

export function parseCaseYaml(yamlText: string): TestCase {
  let raw: unknown;
  try {
    raw = parseYaml(yamlText);
  } catch (error) {
    throw new PluginError(
      'CASE_YAML_INVALID',
      `Test case YAML could not be parsed: ${(error as Error).message}`,
    );
  }

  const parsed = testCaseSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('\n');
    throw new PluginError('CASE_VALIDATION_FAILED', 'Test case validation failed.', issues);
  }
  return parsed.data;
}

export function resolveCasePath(casePath: string, casesDir: string): string {
  const trimmed = casePath.trim();
  if (!trimmed) throw new PluginError('CASE_PATH_REQUIRED', 'casePath must not be empty.');
  return path.isAbsolute(trimmed) ? trimmed : path.resolve(casesDir, trimmed);
}

export async function loadCaseFile(casePath: string): Promise<TestCase> {
  let text: string;
  try {
    text = await readFile(casePath, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    throw new PluginError(
      code === 'ENOENT' ? 'CASE_FILE_NOT_FOUND' : 'CASE_FILE_READ_FAILED',
      code === 'ENOENT' ? `Test case file not found: ${casePath}` : `Failed to read test case: ${casePath}`,
      (error as Error).message,
    );
  }
  return parseCaseYaml(text);
}

function interpolate(value: unknown, variables: Record<string, string | number | boolean>): unknown {
  if (typeof value === 'string') {
    return value.replace(/\$\{([A-Za-z0-9_.-]+)\}/g, (match, name: string) => {
      if (!(name in variables)) {
        throw new PluginError('CASE_VARIABLE_MISSING', `Test case variable "${name}" is not defined.`);
      }
      return String(variables[name]);
    });
  }
  if (Array.isArray(value)) return value.map((item) => interpolate(item, variables));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, interpolate(item, variables)]),
    );
  }
  return value;
}

export function resolveCaseVariables(testCase: TestCase): TestCase {
  return {
    ...testCase,
    steps: testCase.steps.map((step) => interpolate(step, testCase.variables) as CaseStep),
  };
}

/** Resolve `${name}` placeholders in a single step using the current runtime variables. */
export function resolveCaseStepVariables(
  step: CaseStep,
  variables: Record<string, string | number | boolean>,
): CaseStep {
  return interpolate(step, variables) as CaseStep;
}

export function formatCaseStep(step: CaseStep): string {
  const description = step.description?.trim();
  if (description) return description;
  switch (step.action) {
    case 'startApp':
      return `启动应用 ${step.packageName}${step.activity ? ` (${step.activity})` : ''}`;
    case 'tap':
      return '点击屏幕';
    case 'tapText':
      return `点击「${step.text}」`;
    case 'swipe':
      return '滑动屏幕';
    case 'inputText':
      return `输入「${step.text}」`;
    case 'keyEvent':
      return `按下 ${step.key} 键`;
    case 'assertText':
      return `页面出现文本「${step.text}」`;
    case 'assertApp':
      return `前台应用为 ${step.packageName}`;
    case 'devtools':
      return `小程序自动化：${step.command}`;
    case 'web':
      return `网页自动化：${step.command}`;
    case 'sleep':
      return '等待片刻';
    case 'screenshot':
      return '记录页面截图';
  }
}

export function formatCaseSteps(steps: CaseStep[]): string {
  return steps.map((step, index) => `${index + 1}. ${formatCaseStep(step)}`).join('\n');
}

const DOCUMENT_HIDDEN_ACTIONS = new Set<CaseStep['action']>(['sleep', 'screenshot', 'assertApp', 'assertText']);

export function formatCaseTestSteps(steps: CaseStep[]): string {
  const visibleSteps = steps.filter((step) => !DOCUMENT_HIDDEN_ACTIONS.has(step.action));
  return visibleSteps.map((step, index) => `${index + 1}. ${formatCaseStep(step)}`).join('\n');
}

export function caseExpectedResults(testCase: TestCase): string {
  const declared = testCase.steps
    .map((step) => step.expected?.trim())
    .filter((value): value is string => Boolean(value));
  if (declared.length > 0) {
    return declared.map((value) => `- ${value}`).join('\n');
  }
  const assertions = testCase.steps.filter(
    (step): step is Extract<CaseStep, { action: 'assertText' }> => step.action === 'assertText',
  );
  if (assertions.length === 0) return '';
  return assertions.map((step) => `- 页面出现文本「${step.text}」`).join('\n');
}

export function caseSummary(testCase: TestCase) {
  return {
    id: testCase.id,
    name: testCase.name,
    description: testCase.description,
    module: testCase.module,
    requirementIds: testCase.requirementIds,
    priority: testCase.priority,
    type: testCase.type,
    source: testCase.source,
    tags: testCase.tags,
    preconditions: testCase.preconditions,
    variableCount: Object.keys(testCase.variables).length,
    stepCount: testCase.steps.length,
  };
}
