import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import { PluginError } from './errors.js';
import type { RequirementRecord, RunStore, UpsertRequirementInput } from './store.js';

const requirementSchema = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9._-]+$/, 'Requirement id may only contain letters, numbers, dot, underscore and hyphen'),
    title: z.string().min(1),
    description: z.string().optional(),
    acceptanceCriteria: z.array(z.string()).default([]),
    priority: z.string().optional(),
  })
  .strict();

const requirementsFileSchema = z
  .object({
    version: z.number().optional(),
    requirements: z.array(requirementSchema).min(1),
  })
  .strict();

export type ParsedRequirement = z.infer<typeof requirementSchema>;

export interface RequirementRunApi {
  getStore(): Promise<RunStore>;
}

export interface ImportRequirementsResult {
  filePath: string;
  imported: number;
  created: number;
  updated: number;
  requirements: RequirementRecord[];
}

export function resolveRequirementPath(filePath: string, requirementsDir: string): string {
  const trimmed = filePath.trim();
  if (!trimmed) throw new PluginError('REQUIREMENT_PATH_REQUIRED', 'filePath must not be empty.');
  return path.isAbsolute(trimmed) ? trimmed : path.resolve(requirementsDir, trimmed);
}

export function parseTextRequirements(text: string): ParsedRequirement[] {
  const requirements: ParsedRequirement[] = [];
  let current: { id: string; title: string; body: string[] } | null = null;
  let fenced = false;

  const finish = () => {
    if (!current) return;
    const bodyLines = current.body;
    const descriptionLines: string[] = [];
    const acceptanceCriteria: string[] = [];
    let inAcceptance = false;
    for (const raw of bodyLines) {
      const line = raw.trim();
      if (!line) {
        inAcceptance = false;
        continue;
      }
      if (/^(验收标准|验收条件|acceptance criteria|acceptance)\s*[:：]?$/i.test(line)) {
        inAcceptance = true;
        continue;
      }
      const bullet = /^[-*]\s+(.+)$/.exec(line);
      if (bullet?.[1]) {
        acceptanceCriteria.push(bullet[1].trim());
        continue;
      }
      if (!inAcceptance) descriptionLines.push(line);
    }
    requirements.push({
      id: current.id,
      title: current.title,
      ...(descriptionLines.length > 0 ? { description: descriptionLines.join('\n') } : {}),
      acceptanceCriteria,
    });
    current = null;
  };

  for (const line of text.split(/\r?\n/)) {
    const trimmedLine = line.trim();
    if (/^```/.test(trimmedLine)) {
      fenced = !fenced;
    }
    if (fenced) continue;

    const heading =
      /^#{1,4}\s+(?:\[([A-Za-z][A-Za-z0-9._-]*)\]|([A-Z]{2,}[A-Z0-9]*[-_][A-Za-z0-9_-]+))\s*[:：-]?\s*(.+?)\s*$/.exec(trimmedLine);
    const plainHeading =
      /^(?:\[([A-Za-z][A-Za-z0-9._-]*)\]|([A-Z]{2,}[A-Z0-9]*[-_][A-Za-z0-9_-]+))\s*[:：-]?\s+(.+?)\s*$/.exec(trimmedLine);
    const match = heading ?? plainHeading;
    if (match) {
      finish();
      const id = match[1] ?? match[2];
      const title = match[3];
      if (id && title) current = { id, title, body: [] };
      continue;
    }
    if (current) current.body.push(line);
  }
  finish();

  if (requirements.length === 0) {
    throw new PluginError(
      'REQUIREMENT_MARKDOWN_EMPTY',
      'No requirements found. Use headings such as "## REQ-001 登录" or plain lines such as "REQ-001 登录".',
    );
  }
  return requirements;
}

export function parseRequirementsContent(content: string, fileName: string): ParsedRequirement[] {
  const extension = path.extname(fileName).toLowerCase();
  if (extension === '.md' || extension === '.markdown' || extension === '.txt') {
    return parseTextRequirements(content);
  }

  let raw: unknown;
  try {
    raw = extension === '.json' ? JSON.parse(content) : parseYaml(content);
  } catch (error) {
    throw new PluginError('REQUIREMENT_PARSE_FAILED', `Requirement file could not be parsed: ${fileName}`, (error as Error).message);
  }
  const parsed = requirementsFileSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('\n');
    throw new PluginError('REQUIREMENT_VALIDATION_FAILED', 'Requirement file validation failed.', issues);
  }
  return parsed.data.requirements;
}

export class RequirementService {
  constructor(
    private readonly runApi: RequirementRunApi,
    private readonly requirementsDir: string,
  ) {}

  async importFile(filePath: string): Promise<ImportRequirementsResult> {
    const resolvedPath = resolveRequirementPath(filePath, this.requirementsDir);
    const extension = path.extname(resolvedPath).toLowerCase();
    if (extension === '.doc') {
      throw new PluginError(
        'REQUIREMENT_FORMAT_UNSUPPORTED',
        'Legacy .doc files are not supported. Convert to .docx, PDF, Markdown or YAML first.',
      );
    }

    let content: string;
    try {
      if (extension === '.docx') {
        const buffer = await readFile(resolvedPath);
        const mammoth = await import('mammoth');
        const result = await mammoth.extractRawText({ buffer });
        content = result.value;
      } else if (extension === '.pdf') {
        const buffer = await readFile(resolvedPath);
        const { PDFParse } = await import('pdf-parse');
        const parser = new PDFParse({ data: buffer });
        try {
          const result = await parser.getText();
          content = result.text;
        } finally {
          await parser.destroy();
        }
      } else {
        content = await readFile(resolvedPath, 'utf8');
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      throw new PluginError(
        code === 'ENOENT' ? 'REQUIREMENT_FILE_NOT_FOUND' : 'REQUIREMENT_FILE_READ_FAILED',
        code === 'ENOENT' ? `Requirement file not found: ${resolvedPath}` : `Failed to read requirement file: ${resolvedPath}`,
        (error as Error).message,
      );
    }

    const parsed = extension === '.docx' || extension === '.pdf'
      ? parseTextRequirements(content)
      : parseRequirementsContent(content, resolvedPath);
    const seen = new Set<string>();
    const store = await this.runApi.getStore();
    const records: RequirementRecord[] = [];
    let created = 0;
    let updated = 0;

    for (const requirement of parsed) {
      if (seen.has(requirement.id)) {
        throw new PluginError('REQUIREMENT_DUPLICATE_ID', `Requirement id "${requirement.id}" appears more than once in ${resolvedPath}.`);
      }
      seen.add(requirement.id);
      const existing = await store.getRequirement(requirement.id);
      const input: UpsertRequirementInput = {
        id: requirement.id,
        title: requirement.title,
        ...(requirement.description ? { description: requirement.description } : {}),
        acceptanceCriteria: requirement.acceptanceCriteria,
        sourcePath: resolvedPath,
        ...(requirement.priority ? { priority: requirement.priority } : {}),
      };
      const record = await store.upsertRequirement(input);
      records.push(record);
      if (existing) updated += 1;
      else created += 1;
    }

    return {
      filePath: resolvedPath,
      imported: records.length,
      created,
      updated,
      requirements: records,
    };
  }

  async list(limit = 200): Promise<RequirementRecord[]> {
    const store = await this.runApi.getStore();
    return await store.listRequirements(limit);
  }

  async get(requirementId: string): Promise<RequirementRecord | null> {
    const store = await this.runApi.getStore();
    return await store.getRequirement(requirementId);
  }
}
