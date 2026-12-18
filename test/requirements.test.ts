import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { Document, Packer, Paragraph } from 'docx';
import { describe, expect, it } from 'vitest';
import {
  RequirementService,
  parseRequirementsContent,
  parseTextRequirements,
} from '../src/requirements.js';
import { RunStore } from '../src/store.js';

function makeMinimalPdf(lines: string[]): Buffer {
  let content = 'BT /F1 12 Tf 72 720 Td ';
  for (const line of lines) {
    const escaped = line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
    content += `(${escaped}) Tj 0 -20 Td `;
  }
  content += 'ET';
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream\nendobj\n`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const object of objects) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += object;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index <= objects.length; index += 1) {
    pdf += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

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

  it('parses plain text requirement lines without Markdown heading markers', () => {
    const parsed = parseTextRequirements(
      [
        'REQ-PLAIN-001 纯文本需求',
        '这是需求描述。',
        '验收标准:',
        '- 纯文本导入成功',
      ].join('\n'),
    );
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      id: 'REQ-PLAIN-001',
      title: '纯文本需求',
      acceptanceCriteria: ['纯文本导入成功'],
    });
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

  it('imports requirements from a DOCX document', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-req-docx-'));
    const store = await RunStore.open(path.join(dir, 'runs.sqlite'));
    const service = new RequirementService({ getStore: async () => store }, dir);
    const document = new Document({
      sections: [{
        children: [
          new Paragraph({ text: '项目需求文档' }),
          new Paragraph({ text: 'REQ-DOCX-001 文档导入测试' }),
          new Paragraph({ text: '这是通过 Word 导入的需求描述。' }),
          new Paragraph({ text: '验收标准:' }),
          new Paragraph({ text: '- 可以导入 DOCX 需求' }),
        ],
      }],
    });
    writeFileSync(path.join(dir, 'requirements.docx'), await Packer.toBuffer(document));

    const result = await service.importFile('requirements.docx');
    expect(result.imported).toBe(1);
    expect(result.requirements[0]).toMatchObject({
      id: 'REQ-DOCX-001',
      title: '文档导入测试',
      acceptanceCriteria: ['可以导入 DOCX 需求'],
    });
  });

  it('imports requirements from a PDF document', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ai-phone-qa-req-pdf-'));
    const store = await RunStore.open(path.join(dir, 'runs.sqlite'));
    const service = new RequirementService({ getStore: async () => store }, dir);
    writeFileSync(
      path.join(dir, 'requirements.pdf'),
      makeMinimalPdf([
        'REQ-PDF-001 PDF requirement',
        'PDF requirement description',
        'Acceptance criteria:',
        '- PDF import works',
      ]),
    );

    const result = await service.importFile('requirements.pdf');
    expect(result.imported).toBe(1);
    expect(result.requirements[0]).toMatchObject({
      id: 'REQ-PDF-001',
      title: 'PDF requirement',
      acceptanceCriteria: ['PDF import works'],
    });
  });
});
