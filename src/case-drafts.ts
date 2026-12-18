import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { stringify } from 'yaml';
import { parseCaseYaml, testCaseSchema, type TestCase } from './cases.js';
import { PluginError } from './errors.js';
import type { RequirementRecord, RunStore } from './store.js';

export interface CaseDraftConfig {
  casesDir: string;
}

export interface CaseDraftRequest {
  requirementIds?: string[];
  overwrite?: boolean;
}

export interface CaseDraftCreated {
  requirementId: string;
  caseId: string;
  casePath: string;
}

export interface CaseDraftSkipped {
  requirementId: string;
  reason: string;
  casePath?: string;
}

export interface CaseDraftResult {
  created: CaseDraftCreated[];
  skipped: CaseDraftSkipped[];
  warnings: string[];
}

export interface CaseDraftRunApi {
  getStore(): Promise<RunStore>;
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

function isPriority(value: string | undefined): value is TestCase['priority'] {
  return value === 'P0' || value === 'P1' || value === 'P2' || value === 'P3';
}

function isDraftCase(testCase: TestCase): boolean {
  return testCase.source === 'requirement-draft' || testCase.tags.includes('draft');
}

export class CaseDraftService {
  constructor(
    private readonly runApi: CaseDraftRunApi,
    private readonly config: CaseDraftConfig,
  ) {}

  private async loadCaseLibrary(): Promise<{ cases: TestCase[]; warnings: string[] }> {
    const warnings: string[] = [];
    const cases: TestCase[] = [];
    const seen = new Set<string>();
    for (const file of await walkYamlFiles(this.config.casesDir)) {
      try {
        const testCase = parseCaseYaml(await readFile(file, 'utf8'));
        if (seen.has(testCase.id)) {
          warnings.push(`Duplicate case id "${testCase.id}" in ${file}; ignored.`);
          continue;
        }
        seen.add(testCase.id);
        cases.push(testCase);
      } catch (error) {
        warnings.push(`Skipped invalid case ${file}: ${(error as Error).message}`);
      }
    }
    return { cases, warnings };
  }

  async generate(options: CaseDraftRequest = {}): Promise<CaseDraftResult> {
    const store = await this.runApi.getStore();
    const requirements = await store.listRequirements(500);
    if (requirements.length === 0) {
      throw new PluginError('REQUIREMENT_REGISTRY_EMPTY', 'Import requirements before generating case drafts.');
    }
    const { cases, warnings: parseWarnings } = await this.loadCaseLibrary();
    const warnings = [...parseWarnings];
    const covered = new Set(
      cases
        .filter((testCase) => !isDraftCase(testCase))
        .flatMap((testCase) => testCase.requirementIds),
    );

    let targets: RequirementRecord[];
    if (options.requirementIds && options.requirementIds.length > 0) {
      const byId = new Map(requirements.map((requirement) => [requirement.id, requirement]));
      targets = [];
      for (const id of options.requirementIds) {
        const requirement = byId.get(id);
        if (!requirement) {
          warnings.push(`Requirement "${id}" was not found and was skipped.`);
        } else if (!targets.some((item) => item.id === id)) {
          targets.push(requirement);
        }
      }
    } else {
      targets = requirements.filter((requirement) => !covered.has(requirement.id));
      if (targets.length === 0) {
        warnings.push('All imported requirements already have linked test cases.');
      }
    }

    const created: CaseDraftCreated[] = [];
    const skipped: CaseDraftSkipped[] = [];
    for (const requirement of targets) {
      const caseId = `TC-${requirement.id}`;
      if (!/^[A-Za-z0-9._-]+$/.test(caseId) || caseId.length > 100) {
        skipped.push({ requirementId: requirement.id, reason: 'Requirement id cannot form a valid case id.' });
        continue;
      }
      const existingCase = cases.find((testCase) => testCase.id === caseId);
      if (existingCase && !isDraftCase(existingCase)) {
        skipped.push({
          requirementId: requirement.id,
          reason: `A non-draft test case with id "${caseId}" already exists.`,
        });
        continue;
      }
      if (existingCase && !options.overwrite) {
        skipped.push({ requirementId: requirement.id, reason: `Case id "${caseId}" already exists.` });
        continue;
      }
      const casePath = path.join(this.config.casesDir, 'drafts', `${caseId}.yaml`);
      const description = [
        requirement.description,
        requirement.acceptanceCriteria.length > 0
          ? `验收标准：\n${requirement.acceptanceCriteria.map((item) => `- ${item}`).join('\n')}`
          : undefined,
        '这是由需求生成的用例草稿，AI/测试人员必须补充真实操作步骤和可观察断言后再执行。',
      ]
        .filter((value): value is string => Boolean(value))
        .join('\n\n');

      let draft: TestCase;
      try {
        draft = testCaseSchema.parse({
          id: caseId,
          name: `${requirement.title}（待补充用例）`,
          description,
          requirementIds: [requirement.id],
          priority: isPriority(requirement.priority) ? requirement.priority : 'P2',
          type: 'functional',
          source: 'requirement-draft',
          tags: ['draft', 'from-requirement'],
          variables: {},
          preconditions: [],
          steps: [
            {
              action: 'screenshot',
              description: '草稿：记录页面现状',
              retry: 0,
              retryDelayMs: 250,
            },
            {
              action: 'assertText',
              text: '待补充预期结果',
              exact: false,
              timeoutMs: 5000,
              pollMs: 300,
              retry: 0,
              retryDelayMs: 250,
              description: '草稿占位断言，请替换为真实可观察结果',
            },
          ],
        });
      } catch (error) {
        skipped.push({
          requirementId: requirement.id,
          reason: `Could not construct draft: ${(error as Error).message}`,
        });
        continue;
      }

      const yaml = [
        '# Draft generated by dsh-mobile-qa from an imported requirement.',
        `# Requirement: ${requirement.id}`,
        '# This draft is not ready for execution; replace the placeholder assertion and add real steps.',
        '',
        stringify(draft, { lineWidth: 0 }),
      ].join('\n');
      try {
        await mkdir(path.dirname(casePath), { recursive: true });
        await writeFile(casePath, yaml, {
          encoding: 'utf8',
          flag: options.overwrite ? 'w' : 'wx',
        });
        created.push({ requirementId: requirement.id, caseId, casePath });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
          skipped.push({
            requirementId: requirement.id,
            reason: `Draft file already exists: ${casePath}`,
            casePath,
          });
        } else {
          throw new PluginError(
            'CASE_DRAFT_WRITE_FAILED',
            `Failed to write draft for requirement ${requirement.id}.`,
            (error as Error).message,
          );
        }
      }
    }

    return { created, skipped, warnings };
  }
}
