import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  RequirementService,
  parseRequirementsContent,
} from '../src/requirements.js';
import { RunStore } from '../src/store.js';

describe('requirement parsing', () => {
  it('parses Markdown headings, descriptions and acceptance criteria', () => {
    const parsed = parseRequirementsContent(
      [
        '# 测试计划（不应被当作需求）',
        '',
        '## REQ-LOGIN-001 登录功能',
        '用户可以使用正确账号密码登录。',
        '',
        '验收标准:',
        '- 正确账号密码可以进入首页',
        '- 错误密码提示错误信息',
        '',
        '## REQ-LOGIN-002 退出登录',
        '用户可以在设置中退出登录。',
      ].join('\n'),
      'requirements.md',
    );

    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      id: 'REQ-LOGIN-001',
      title: '登录功能',
      acceptanceCriteria: ['正确账号密码可以进入首页', '错误密码提示错误信息'],
    });
    expect(parsed[1]).toMatchObject({ id: 'REQ-LOGIN-002', title: '退出登录' });
  });

  it('parses YAML requirement files', () => {
    const parsed = parseRequirementsContent(
      [
        'version: 1',
        'requirements:',
        '  - id: REQ-1',
        '    title: 进入首页',
        '    description: 打开应用后显示首页',
        '    acceptanceCriteria:',
        '      - 首页加载完成',
      ].join('\n'),
      'requirements.yaml',
    );
    expect(parsed[0]).toMatchObject({
      id: 'REQ-1',
      title: '进入首页',
      description: '打开应用后显示首页',
      acceptanceCriteria: ['首页加载完成'],
    });
  });
});

describe('RequirementService', () => {
  it('imports, updates, lists and gets requirements', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-requirements-'));
    const store = await RunStore.open(path.join(dir, 'runs.sqlite'));
    const service = new RequirementService({ getStore: async () => store }, dir);
    const file = path.join(dir, 'requirements.yaml');
    writeFileSync(
      file,
      [
        'version: 1',
        'requirements:',
        '  - id: REQ-1',
        '    title: 第一版标题',
        '    acceptanceCriteria: [条件A]',
        '  - id: REQ-2',
        '    title: 第二需求',
      ].join('\n'),
    );

    const first = await service.importFile('requirements.yaml');
    expect(first).toMatchObject({ imported: 2, created: 2, updated: 0 });
    expect(first.requirements[0]).toMatchObject({ id: 'REQ-1', title: '第一版标题', acceptanceCriteria: ['条件A'] });

    const listed = await service.list(10);
    expect(listed.map((item) => item.id)).toEqual(['REQ-1', 'REQ-2']);

    writeFileSync(
      file,
      [
        'version: 1',
        'requirements:',
        '  - id: REQ-1',
        '    title: 更新后的标题',
        '    acceptanceCriteria: [条件B]',
      ].join('\n'),
    );
    const second = await service.importFile('requirements.yaml');
    expect(second).toMatchObject({ imported: 1, created: 0, updated: 1 });
    expect((await service.get('REQ-1'))?.title).toBe('更新后的标题');
    expect(await service.get('REQ-MISSING')).toBeNull();
    await expect(service.importFile('missing.yaml')).rejects.toThrow(/not found/i);
    await expect(
      service.importFile(path.relative(dir, file)),
    ).resolves.toMatchObject({ imported: 1 });
  });
});
