import { describe, expect, it } from 'vitest';
import { caseExpectedResults, formatCaseTestSteps, parseCaseYaml, resolveCaseVariables } from '../src/cases.js';

const yamlCase = `
id: TC-CALC-001
name: 计算 7 乘 8
description: 验证计算器基础运算
priority: P2
type: smoke
tags: [calculator, smoke]
variables:
  first: "7"
  second: "8"
  expected: "= 56"
preconditions:
  - 计算器已安装
steps:
  - action: startApp
    packageName: com.miui.calculator
    retry: 1
  - action: tapText
    text: "清除"
    exact: true
    retry: 2
  - action: tapText
    text: "\${first}"
    exact: true
  - action: tapText
    text: "乘"
    exact: true
  - action: tapText
    text: "\${second}"
    exact: true
  - action: tapText
    text: "等于"
    exact: true
  - action: assertText
    text: "\${expected}"
    exact: true
    timeoutMs: 5000
`;

describe('YAML test cases', () => {
  it('parses a case and applies defaults', () => {
    const testCase = parseCaseYaml(yamlCase);

    expect(testCase.id).toBe('TC-CALC-001');
    expect(testCase.priority).toBe('P2');
    expect(testCase.type).toBe('smoke');
    expect(testCase.steps).toHaveLength(7);
    expect(testCase.steps[0]).toMatchObject({
      action: 'startApp',
      packageName: 'com.miui.calculator',
      retry: 1,
      retryDelayMs: 250,
    });
    expect(testCase.steps[6]).toMatchObject({
      action: 'assertText',
      text: '${expected}',
      timeoutMs: 5000,
      pollMs: 300,
    });
  });

  it('interpolates variables in step fields', () => {
    const testCase = parseCaseYaml(yamlCase);
    const resolved = resolveCaseVariables(testCase);

    expect(resolved.steps[2]).toMatchObject({ action: 'tapText', text: '7' });
    expect(resolved.steps[4]).toMatchObject({ action: 'tapText', text: '8' });
    expect(resolved.steps[6]).toMatchObject({ action: 'assertText', text: '= 56' });
  });

  it('fails on unknown variables and invalid actions', () => {
    const unknownVar = yamlCase.replace('expected: "= 56"', 'other: "= 56"');
    const parsed = parseCaseYaml(unknownVar);
    expect(() => resolveCaseVariables(parsed)).toThrow(/expected/);

    expect(() =>
      parseCaseYaml(`
id: TC-BAD
name: bad
steps:
  - action: unknownAction
`),
    ).toThrow(/invalid|validation/i);
  });

  it('rejects missing required fields and malformed package names', () => {
    expect(() => parseCaseYaml('id: TC-EMPTY\nname: empty\nsteps: []\n')).toThrow(/validation/i);
    expect(() =>
      parseCaseYaml(`
id: TC-BAD-PKG
name: bad package
steps:
  - action: startApp
    packageName: not a package
`),
    ).toThrow(/validation/i);
  });

  it('formats human-readable document steps and expected results', () => {
    const testCase = parseCaseYaml(`
id: TC-DOC
name: 文档示例
steps:
  - action: sleep
    ms: 100
  - action: tap
    description: 点击搜索框
    expected: 搜索框获得焦点
    x: 1
    y: 2
  - action: assertText
    text: 结果
`);
    expect(formatCaseTestSteps(testCase.steps)).toBe('1. 点击搜索框');
    expect(caseExpectedResults(testCase)).toContain('搜索框获得焦点');
    expect(caseExpectedResults({ ...testCase, steps: testCase.steps.filter((step) => step.action === 'assertText') }))
      .toContain('页面出现文本「结果」');
  });

  it('parses and formats devtools steps', () => {
    const testCase = parseCaseYaml(`
id: TC-MP-DOC
name: mini program step
steps:
  - action: devtools
    command: assertText
    selector: .actions button
    text: 手机号快捷登录
    description: 确认登录按钮文案
    expected: 登录页存在“手机号快捷登录”按钮
`);
    expect(formatCaseTestSteps(testCase.steps)).toBe('1. 确认登录按钮文案');
    expect(caseExpectedResults(testCase)).toContain('登录页存在“手机号快捷登录”按钮');
  });
});
