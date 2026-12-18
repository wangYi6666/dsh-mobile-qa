import { spawn } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { CoverageService, deriveProjectName } from './coverage.js';
import { PluginError } from './errors.js';
import type {
  CoverageSnapshot,
  ProjectTestRun,
  ProjectTestRunFilter,
  RunStore,
} from './store.js';

const MAX_OUTPUT_CHARS = 200_000;
const SAFE_ARG = /^[A-Za-z0-9_./:=,@+\-[\]]+$/;

export interface WhiteboxRunApi {
  getStore(): Promise<RunStore>;
}

export interface RunProjectTestsInput {
  projectRoot: string;
  scriptName?: string;
  args?: string[];
  coverage?: boolean;
  summaryFile?: string;
  projectName?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface RunProjectTestsResult {
  run: ProjectTestRun;
  coverage?: CoverageSnapshot;
  warnings: string[];
}

interface ProcessOutput {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

function abortError(): Error {
  const error = new Error('The operation was aborted.');
  error.name = 'AbortError';
  return error;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function detectPackageManager(projectRoot: string): Promise<'pnpm' | 'yarn' | 'npm'> {
  if (await fileExists(path.join(projectRoot, 'pnpm-lock.yaml'))) return 'pnpm';
  if (await fileExists(path.join(projectRoot, 'yarn.lock'))) return 'yarn';
  return 'npm';
}

function runProcess(
  command: string,
  args: string[],
  cwd: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<ProcessOutput> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const child = spawn(command, args, {
      cwd,
      env: process.env,
      windowsHide: true,
      shell: process.platform === 'win32',
    });
    let stdout = '';
    let stderr = '';
    let settled = false;

    const append = (current: string, chunk: unknown): string => {
      const next = current + String(chunk);
      return next.length > MAX_OUTPUT_CHARS ? next.slice(-MAX_OUTPUT_CHARS) : next;
    };
    const kill = () => {
      try {
        if (!child.killed) child.kill();
      } catch {
        // The process may already have exited.
      }
    };
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    const finish = (code: number | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ exitCode: code, stdout, stderr });
    };
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const onAbort = () => {
      kill();
      fail(abortError());
    };
    const timer = setTimeout(() => {
      kill();
      fail(new PluginError('WHITEBOX_TIMEOUT', `Project test command exceeded ${timeoutMs}ms and was terminated.`));
    }, timeoutMs);
    timer.unref?.();
    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout?.on('data', (chunk) => {
      stdout = append(stdout, chunk);
    });
    child.stderr?.on('data', (chunk) => {
      stderr = append(stderr, chunk);
    });
    child.on('error', (error) => fail(error));
    child.on('close', (code) => finish(code));
  });
}

export class WhiteboxService {
  constructor(
    private readonly runApi: WhiteboxRunApi,
    private readonly coverage: CoverageService,
  ) {}

  async runTests(input: RunProjectTestsInput): Promise<RunProjectTestsResult> {
    const projectRootInput = input.projectRoot.trim();
    if (!projectRootInput) {
      throw new PluginError('WHITEBOX_PROJECT_REQUIRED', 'projectRoot must not be empty.');
    }
    const projectRoot = path.resolve(projectRootInput);
    const scriptName = input.scriptName?.trim() || 'test';
    const timeoutMs = input.timeoutMs ?? 120_000;
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 600_000) {
      throw new PluginError('WHITEBOX_TIMEOUT_INVALID', 'timeoutMs must be an integer between 1000 and 600000.');
    }

    let packageJson: { name?: unknown; scripts?: Record<string, unknown> };
    try {
      packageJson = JSON.parse(await readFile(path.join(projectRoot, 'package.json'), 'utf8')) as typeof packageJson;
    } catch (error) {
      throw new PluginError('WHITEBOX_PACKAGE_JSON_INVALID', `Cannot read package.json in ${projectRoot}.`, (error as Error).message);
    }
    const scripts = packageJson.scripts && typeof packageJson.scripts === 'object' ? packageJson.scripts : {};
    if (typeof scripts[scriptName] !== 'string') {
      const available = Object.keys(scripts).sort().join(', ') || '<none>';
      throw new PluginError(
        'WHITEBOX_SCRIPT_NOT_FOUND',
        `Script "${scriptName}" is not defined in package.json. Available scripts: ${available}.`,
      );
    }
    const extraArgs = input.args ?? [];
    for (const arg of extraArgs) {
      if (typeof arg !== 'string' || !SAFE_ARG.test(arg)) {
        throw new PluginError(
          'WHITEBOX_INVALID_ARG',
          `Unsafe or unsupported test argument: ${JSON.stringify(arg)}. Use only letters, numbers and _./:=,@+-[].`,
        );
      }
    }

    const packageManager = await detectPackageManager(projectRoot);
    const commandArgs = ['run', scriptName, ...(extraArgs.length > 0 ? ['--', ...extraArgs] : [])];
    const commandText = `${packageManager} run ${scriptName}${extraArgs.length > 0 ? ` -- ${extraArgs.join(' ')}` : ''}`;
    const projectName = input.projectName?.trim() || await deriveProjectName(projectRoot);
    const startedAt = new Date().toISOString();
    const started = Date.now();
    const output = await runProcess(packageManager, commandArgs, projectRoot, timeoutMs, input.signal);
    const durationMs = Date.now() - started;

    const warnings: string[] = [];
    let coverageSnapshot: CoverageSnapshot | undefined;
    if (input.coverage !== false) {
      if (output.exitCode === 0) {
        try {
          coverageSnapshot = await this.coverage.importSummary({
            projectRoot,
            ...(input.summaryFile ? { summaryFile: input.summaryFile } : {}),
            projectName,
          });
        } catch (error) {
          warnings.push(`Coverage was not imported: ${(error as Error).message}`);
        }
      } else {
        warnings.push(`Coverage was not imported because the test command exited with code ${output.exitCode ?? 'unknown'}.`);
      }
    }

    const store = await this.runApi.getStore();
    const run = await store.createProjectTestRun({
      projectName,
      projectRoot,
      scriptName,
      args: extraArgs,
      command: commandText,
      exitCode: output.exitCode,
      durationMs,
      startedAt,
      stdoutTail: output.stdout.slice(-12_000),
      stderrTail: output.stderr.slice(-12_000),
      ...(coverageSnapshot ? { coverageSnapshotId: coverageSnapshot.id } : {}),
    });
    return {
      run,
      ...(coverageSnapshot ? { coverage: coverageSnapshot } : {}),
      warnings,
    };
  }

  async listRuns(filter: ProjectTestRunFilter = {}): Promise<ProjectTestRun[]> {
    const store = await this.runApi.getStore();
    return await store.listProjectTestRuns(filter);
  }
}
