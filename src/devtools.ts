import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import automator from 'miniprogram-automator';
import type { CaseStep } from './cases.js';
import { PluginError } from './errors.js';

type MiniProgramInstance = Awaited<ReturnType<typeof automator.connect>>;
type PageInstance = NonNullable<Awaited<ReturnType<MiniProgramInstance['currentPage']>>>;
type ElementInstance = NonNullable<Awaited<ReturnType<PageInstance['$']>>>;

export interface DevtoolsConfig {
  /** Explicit path to the WeChat DevTools cli (.bat on Windows, cli on macOS). */
  cliPath?: string;
  /** Default automation port used when launching the DevTools. */
  autoPort?: number;
  /** Directory for screenshots and temporary files. */
  dataDir: string;
  /** Default timeout waiting for the automation port. */
  timeoutMs?: number;
}

export interface DevtoolsCliResolution {
  cliPath: string;
  source: 'config' | 'env' | 'detected' | 'none';
  candidates: string[];
}

export type DevtoolsCliSource = DevtoolsCliResolution['source'];

export interface DevtoolsConnectionInfo {
  projectPath: string;
  autoPort: number;
  cliPath: string;
  currentPage: string | null;
  pageStack: string[];
  alreadyRunning?: boolean;
}

export interface DevtoolsStatus {
  platform: string;
  cliPath: string | null;
  cliSource: DevtoolsCliSource;
  candidates: string[];
  connected: boolean;
  projectPath: string | null;
  autoPort: number | null;
  currentPage: string | null;
  pageStack: string[] | null;
}

export interface DevtoolsLaunchInput {
  projectPath: string;
  autoPort?: number;
  cliPath?: string;
  timeoutMs?: number;
  trustProject?: boolean;
  account?: string;
  ticket?: string;
}

export interface DevtoolsRemoteDebugInput {
  auto?: boolean;
  wait?: boolean;
  timeoutMs?: number;
}

export interface DevtoolsRemoteDebugResult {
  qrCodePath?: string;
  connected: boolean;
  timedOut?: boolean;
  currentPage?: string | null;
  auto?: boolean;
}

export interface DevtoolsActionInput {
  action: string;
  selector?: string;
  index?: number;
  value?: string;
  url?: string;
  navigateType?: 'navigateTo' | 'redirectTo' | 'reLaunch' | 'switchTab' | 'navigateBack';
  script?: string;
  argsJson?: string;
  method?: string;
  resultJson?: string;
  dataPath?: string;
  includeWxml?: boolean;
  includeData?: boolean;
  all?: boolean;
  ms?: number;
}

export interface DevtoolsActionOutput {
  action: string;
  result?: unknown;
  evidence?: string;
}

const ENV_CLI_KEYS = ['WECHAT_DEVTOOLS_CLI', 'WECHAT_WEB_DEVTOOLS_CLI'];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function getDevtoolsCliCandidates(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string[] {
  const candidates: string[] = [];
  if (platform === 'darwin') {
    candidates.push('/Applications/wechatwebdevtools.app/Contents/MacOS/cli');
    return candidates;
  }
  if (platform !== 'win32') return candidates;

  const localAppData = env.LOCALAPPDATA?.trim();
  const programFiles = env.ProgramFiles?.trim() || 'C:\\Program Files';
  const programFilesX86 = env['ProgramFiles(x86)']?.trim() || 'C:\\Program Files (x86)';
  candidates.push(
    path.join(programFilesX86, 'Tencent', '微信web开发者工具', 'cli.bat'),
    path.join(programFiles, 'Tencent', '微信web开发者工具', 'cli.bat'),
    ...(localAppData ? [path.join(localAppData, 'Programs', '微信开发者工具', 'cli.bat')] : []),
  );
  for (let code = 65; code <= 90; code += 1) {
    const drive = `${String.fromCharCode(code)}:`;
    candidates.push(path.join(`${drive}\\`, '微信web开发者工具', 'cli.bat'));
    candidates.push(path.join(`${drive}\\`, '微信开发者工具', 'cli.bat'));
  }
  return [...new Set(candidates)];
}

export function resolveDevtoolsCli(
  configuredPath: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  exists: (candidate: string) => boolean = existsSync,
): DevtoolsCliResolution {
  const candidates = getDevtoolsCliCandidates(env, platform);
  const configured = configuredPath?.trim();
  if (configured) {
    return { cliPath: configured, source: 'config', candidates };
  }
  for (const key of ENV_CLI_KEYS) {
    const value = env[key]?.trim();
    if (value) return { cliPath: value, source: 'env', candidates };
  }
  for (const candidate of candidates) {
    if (exists(candidate)) return { cliPath: candidate, source: 'detected', candidates };
  }
  return { cliPath: '', source: 'none', candidates };
}

export async function resolveDevtoolsProjectPath(input: string): Promise<string> {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new PluginError('DEVTOOLS_PROJECT_REQUIRED', 'projectPath must not be empty.');
  }
  const resolved = path.resolve(trimmed);
  let info;
  try {
    info = await stat(resolved);
  } catch {
    throw new PluginError('DEVTOOLS_PROJECT_NOT_FOUND', `Mini program project not found: ${resolved}`);
  }
  if (!info.isDirectory()) {
    throw new PluginError('DEVTOOLS_PROJECT_INVALID', `Mini program project is not a directory: ${resolved}`);
  }
  if (!existsSync(path.join(resolved, 'project.config.json'))) {
    throw new PluginError(
      'DEVTOOLS_PROJECT_INVALID',
      `No project.config.json found in ${resolved}. Open the mini program source directory, not a sub folder.`,
    );
  }
  return resolved;
}

export function buildAutoCliArgs(
  projectPath: string,
  autoPort: number,
  options: { trustProject?: boolean; account?: string; ticket?: string } = {},
): string[] {
  const args = ['auto', '--project', projectPath, '--auto-port', String(autoPort)];
  if (options.trustProject !== false) args.push('--trust-project');
  if (options.account?.trim()) args.push('--auto-account', options.account.trim());
  if (options.ticket?.trim()) args.push('--ticket', options.ticket.trim());
  return args;
}

function quoteWindowsArgument(value: string): string {
  if (/^[A-Za-z0-9_./:=@+-]+$/.test(value)) return value;
  return `"${value.replace(/"/g, '\\"')}"`;
}

function formatCliOutput(output: string): string {
  const trimmed = output.trim();
  return trimmed.length > 2000 ? `${trimmed.slice(-2000)}` : trimmed;
}

function parseArgsArray(argsJson: string | undefined): unknown[] {
  if (!argsJson?.trim()) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(argsJson);
  } catch {
    throw new PluginError('DEVTOOLS_INVALID_ARGS', 'argsJson must be valid JSON.');
  }
  if (!Array.isArray(parsed)) {
    throw new PluginError('DEVTOOLS_INVALID_ARGS', 'argsJson must be a JSON array.');
  }
  return parsed;
}

export class DevtoolsService {
  private connection: MiniProgramInstance | null = null;
  private connectionInfo: { projectPath: string; autoPort: number; cliPath: string } | null = null;
  private lastOutput = '';
  private lastChild: ChildProcess | null = null;
  private remoteConnected = false;
  private remoteWaiters: Array<() => void> = [];
  private remoteListenerAttached = false;

  constructor(private readonly config: DevtoolsConfig) {}

  getDefaultAutoPort(): number {
    const port = this.config.autoPort;
    return Number.isInteger(port) && port ? port : 9420;
  }

  resolveCli(override?: string): DevtoolsCliResolution {
    if (override?.trim()) {
      const candidates = getDevtoolsCliCandidates();
      return { cliPath: override.trim(), source: 'config', candidates };
    }
    return resolveDevtoolsCli(this.config.cliPath);
  }

  async status(): Promise<DevtoolsStatus> {
    const cli = this.resolveCli();
    let currentPage: string | null = null;
    let pageStack: string[] | null = null;
    if (this.connection) {
      try {
        const page = await this.connection.currentPage();
        currentPage = page?.path ?? null;
        pageStack = (await this.connection.pageStack()).map((item) => item.path);
      } catch {
        // Keep the status useful even when the connection is stale.
      }
    }
    return {
      platform: process.platform,
      cliPath: cli.cliPath || null,
      cliSource: cli.source,
      candidates: cli.candidates,
      connected: Boolean(this.connection),
      projectPath: this.connectionInfo?.projectPath ?? null,
      autoPort: this.connectionInfo?.autoPort ?? this.getDefaultAutoPort(),
      currentPage,
      pageStack,
    };
  }

  async connect(wsEndpoint: string): Promise<DevtoolsConnectionInfo> {
    const endpoint = wsEndpoint.trim();
    if (!endpoint) {
      throw new PluginError('DEVTOOLS_ENDPOINT_REQUIRED', 'wsEndpoint must not be empty.');
    }
    await this.disconnect();
    let mini: MiniProgramInstance;
    try {
      mini = await automator.connect({ wsEndpoint: endpoint });
    } catch (error) {
      throw new PluginError(
        'DEVTOOLS_CONNECT_FAILED',
        `Failed to connect to ${endpoint}. Make sure the DevTools project is open with automation enabled.`,
        (error as Error).message,
      );
    }
    const portMatch = /:(\d+)(?:\/|$)/.exec(endpoint);
    const autoPort = portMatch?.[1] ? Number(portMatch[1]) : 0;
    this.connection = mini;
    this.connectionInfo = { projectPath: '', autoPort, cliPath: '' };
    return await this.describeConnection();
  }

  private async describeConnection(alreadyRunning = false): Promise<DevtoolsConnectionInfo> {
    const mini = this.requireConnection();
    const page = await mini.currentPage();
    const stack = await mini.pageStack();
    return {
      projectPath: this.connectionInfo?.projectPath ?? '',
      autoPort: this.connectionInfo?.autoPort ?? 0,
      cliPath: this.connectionInfo?.cliPath ?? '',
      currentPage: page?.path ?? null,
      pageStack: stack.map((item) => item.path),
      ...(alreadyRunning ? { alreadyRunning: true } : {}),
    };
  }

  async launch(input: DevtoolsLaunchInput): Promise<DevtoolsConnectionInfo> {
    const projectPath = await resolveDevtoolsProjectPath(input.projectPath);
    const autoPort = Number.isInteger(input.autoPort) && input.autoPort ? input.autoPort : this.getDefaultAutoPort();
    const cli = this.resolveCli(input.cliPath);
    if (!cli.cliPath) {
      throw new PluginError(
        'DEVTOOLS_CLI_NOT_FOUND',
        'WeChat DevTools CLI was not found. Install the DevTools, enable its service port, or configure devtoolsCliPath.',
      );
    }
    await this.disconnect();

    // Reuse an automation endpoint that is already listening on this port.
    try {
      const existing = await automator.connect({ wsEndpoint: `ws://127.0.0.1:${autoPort}` });
      this.connection = existing;
      this.connectionInfo = { projectPath, autoPort, cliPath: cli.cliPath };
      return await this.describeConnection(true);
    } catch {
      // Not running yet; launch it below.
    }

    const args = buildAutoCliArgs(projectPath, autoPort, {
      ...(input.trustProject !== undefined ? { trustProject: input.trustProject } : {}),
      ...(input.account ? { account: input.account } : {}),
      ...(input.ticket ? { ticket: input.ticket } : {}),
    });
    this.lastOutput = '';
    const child = process.platform === 'win32'
      ? spawn(
          `"${cli.cliPath}" ${args.map(quoteWindowsArgument).join(' ')}`,
          { shell: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
        )
      : spawn(cli.cliPath, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    this.lastChild = child;
    const append = (chunk: unknown) => {
      const next = this.lastOutput + String(chunk);
      this.lastOutput = next.length > 8000 ? next.slice(-8000) : next;
    };
    child.stdout?.on('data', append);
    child.stderr?.on('data', append);
    let exitCode: number | null = null;
    child.on('exit', (code) => {
      exitCode = code;
    });

    const timeoutMs = input.timeoutMs ?? this.config.timeoutMs ?? 120_000;
    const deadline = Date.now() + timeoutMs;
    let mini: MiniProgramInstance | null = null;
    while (Date.now() < deadline) {
      try {
        mini = await automator.connect({ wsEndpoint: `ws://127.0.0.1:${autoPort}` });
        break;
      } catch {
        if (exitCode !== null && exitCode !== 0) {
          throw new PluginError(
            'DEVTOOLS_LAUNCH_FAILED',
            `WeChat DevTools CLI exited with code ${exitCode} while enabling automation.`,
            formatCliOutput(this.lastOutput),
          );
        }
        await sleep(1500);
      }
    }
    if (!mini) {
      throw new PluginError(
        'DEVTOOLS_LAUNCH_FAILED',
        `Timed out after ${timeoutMs}ms waiting for the automation port ${autoPort}. `
          + 'Make sure the DevTools is logged in, the service port is enabled, and the project can be opened.',
        formatCliOutput(this.lastOutput),
      );
    }
    this.connection = mini;
    this.connectionInfo = { projectPath, autoPort, cliPath: cli.cliPath };
    return await this.describeConnection();
  }

  async disconnect(): Promise<void> {
    const connection = this.connection;
    this.connection = null;
    this.connectionInfo = null;
    this.remoteConnected = false;
    this.remoteWaiters = [];
    this.remoteListenerAttached = false;
    if (connection) {
      try {
        await connection.disconnect();
      } catch {
        // The underlying socket may already be closed.
      }
    }
  }

  async dispose(): Promise<void> {
    await this.disconnect();
    this.lastChild = null;
  }

  private requireConnection(): MiniProgramInstance {
    if (!this.connection) {
      throw new PluginError(
        'DEVTOOLS_NOT_CONNECTED',
        'WeChat DevTools automation is not connected. Call devtools_launch first.',
      );
    }
    return this.connection;
  }

  private async currentPage(): Promise<PageInstance> {
    const page = await this.requireConnection().currentPage();
    if (!page) {
      throw new PluginError('DEVTOOLS_NO_PAGE', 'No current mini program page is available.');
    }
    return page;
  }

  private async findElement(selector: string, index = 0): Promise<ElementInstance> {
    if (!selector.trim()) {
      throw new PluginError('DEVTOOLS_SELECTOR_REQUIRED', 'selector must not be empty.');
    }
    const page = await this.currentPage();
    if (index === 0) {
      const element = await page.$(selector);
      if (!element) {
        throw new PluginError('DEVTOOLS_ELEMENT_NOT_FOUND', `No element matches selector "${selector}" on ${page.path}.`);
      }
      return element;
    }
    const elements = await page.$$(selector);
    const element = elements[index];
    if (!element) {
      throw new PluginError(
        'DEVTOOLS_ELEMENT_NOT_FOUND',
        `Selector "${selector}" matched ${elements.length} element(s) on ${page.path}; index ${index} is out of range.`,
      );
    }
    return element as ElementInstance;
  }

  private async saveScreenshot(): Promise<string> {
    const mini = this.requireConnection();
    const now = new Date();
    const dir = path.join(
      this.config.dataDir,
      'evidence',
      now.toISOString().slice(0, 10),
      'devtools',
    );
    await mkdir(dir, { recursive: true });
    const filePath = path.join(
      dir,
      `miniprogram-${now.toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}.png`,
    );
    await mini.screenshot({ path: filePath });
    if (!existsSync(filePath)) {
      throw new PluginError('DEVTOOLS_SCREENSHOT_FAILED', 'WeChat DevTools did not write a screenshot file.');
    }
    return filePath;
  }

  private attachRemoteListener(): void {
    if (this.remoteListenerAttached) return;
    const mini = this.connection;
    const connection = (mini as unknown as {
      connection?: { on?: (event: string, listener: () => void) => void };
    } | null)?.connection;
    if (!connection?.on) return;
    connection.on('Tool.onRemoteDebugConnected', () => {
      this.remoteConnected = true;
      const waiters = this.remoteWaiters.splice(0);
      for (const resolve of waiters) resolve();
    });
    this.remoteListenerAttached = true;
  }

  async enableRemoteDebug(input: DevtoolsRemoteDebugInput = {}): Promise<DevtoolsRemoteDebugResult> {
    const mini = this.requireConnection();
    this.attachRemoteListener();
    this.remoteConnected = false;
    if (input.auto === true) {
      // 自动真机调试：先清理上一次的真机调试房间，再触发自动连接并等待 Tool.onRemoteDebugConnected。
      // 请求本身可能超过 automator 的 10 秒请求超时，因此不 await 它，而是监听连接事件。
      await mini.send('Tool.resetRemoteDebug', {}).catch(() => undefined);
      await sleep(800);
      void mini.send('Tool.enableRemoteDebug', { auto: true }).catch(() => undefined);
      if (input.wait !== true) {
        return { connected: this.remoteConnected, auto: true };
      }
      const waited = await this.waitForRemoteDebug(input.timeoutMs ?? 120_000);
      return { ...waited, auto: true };
    }
    let response: { qrCode?: string } | undefined;
    try {
      response = await mini.send('Tool.enableRemoteDebug', { auto: false }) as { qrCode?: string } | undefined;
    } catch (error) {
      throw new PluginError(
        'DEVTOOLS_REMOTE_DEBUG_FAILED',
        'WeChat DevTools did not enable remote debug mode.',
        (error as Error).message,
      );
    }
    const qrCode = response?.qrCode;
    if (!qrCode) {
      throw new PluginError('DEVTOOLS_REMOTE_QR_MISSING', 'WeChat DevTools did not return a remote debug QR code.');
    }
    const now = new Date();
    const dir = path.join(this.config.dataDir, 'evidence', now.toISOString().slice(0, 10), 'devtools');
    await mkdir(dir, { recursive: true });
    const qrCodePath = path.join(
      dir,
      `remote-debug-${now.toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}.jpg`,
    );
    await writeFile(qrCodePath, Buffer.from(qrCode, 'base64'));
    if (input.wait === false) {
      return { qrCodePath, connected: false };
    }
    const waited = await this.waitForRemoteDebug(input.timeoutMs ?? 120_000);
    return { qrCodePath, ...waited };
  }

  async waitForRemoteDebug(timeoutMs = 120_000): Promise<Omit<DevtoolsRemoteDebugResult, 'qrCodePath' | 'auto'>> {
    const mini = this.requireConnection();
    this.attachRemoteListener();
    if (!this.remoteConnected) {
      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(finish, timeoutMs);
        this.remoteWaiters.push(finish);
      });
    }
    if (!this.remoteConnected) {
      return { connected: false, timedOut: true };
    }
    await sleep(1000);
    let currentPage: string | null = null;
    try {
      const page = await mini.currentPage();
      currentPage = page?.path ?? null;
    } catch {
      currentPage = null;
    }
    return { connected: true, currentPage };
  }

  async runAction(input: DevtoolsActionInput): Promise<DevtoolsActionOutput> {
    const action = input.action.trim();
    const mini = this.requireConnection();
    switch (action) {
      case 'currentPage': {
        const page = await mini.currentPage();
        if (!page) {
          return { action, result: null };
        }
        const result: Record<string, unknown> = { path: page.path, query: page.query };
        if (input.includeData) result.data = await page.data();
        return { action, result };
      }
      case 'pageStack': {
        const stack = await mini.pageStack();
        return { action, result: { pages: stack.map((page) => page.path) } };
      }
      case 'navigate': {
        if (!input.url?.trim() && input.navigateType !== 'navigateBack') {
          throw new PluginError('DEVTOOLS_URL_REQUIRED', 'url is required for navigation.');
        }
        const navigateType = input.navigateType ?? 'navigateTo';
        let page: PageInstance | undefined;
        if (navigateType === 'navigateTo') page = await mini.navigateTo(input.url as string);
        else if (navigateType === 'redirectTo') page = await mini.redirectTo(input.url as string);
        else if (navigateType === 'reLaunch') page = await mini.reLaunch(input.url as string);
        else if (navigateType === 'switchTab') page = await mini.switchTab(input.url as string);
        else if (navigateType === 'navigateBack') page = await mini.navigateBack();
        else {
          throw new PluginError('DEVTOOLS_INVALID_NAVIGATE_TYPE', `Unsupported navigateType: ${String(input.navigateType)}`);
        }
        const stack = await mini.pageStack();
        return { action, result: { navigateType, page: page?.path ?? null, pages: stack.map((item) => item.path) } };
      }
      case 'waitFor': {
        if (input.selector?.trim()) {
          const page = await this.currentPage();
          await page.waitFor(input.selector);
          return { action, result: { selector: input.selector, appeared: true, page: page.path } };
        }
        const ms = Number.isInteger(input.ms) && input.ms && input.ms >= 0 ? input.ms : 1000;
        await sleep(ms);
        return { action, result: { waitedMs: ms } };
      }
      case 'query': {
        if (!input.selector?.trim()) {
          throw new PluginError('DEVTOOLS_SELECTOR_REQUIRED', 'selector must not be empty.');
        }
        const page = await this.currentPage();
        const rawElements: unknown[] = input.all === false ? [await page.$(input.selector)] : await page.$$(input.selector);
        const visible = rawElements.filter((element): element is ElementInstance => Boolean(element));
        const described = [];
        for (const element of visible) {
          const item: Record<string, unknown> = { tagName: element.tagName };
          try {
            item.text = await element.text();
          } catch {
            // Element types without text are still useful by tag name.
          }
          try {
            item.value = await element.value();
          } catch {
            // Non-input elements do not expose value.
          }
          if (input.includeWxml) {
            try {
              item.wxml = await element.wxml();
            } catch {
              // Unsupported on some component types.
            }
          }
          described.push(item);
        }
        return { action, result: { count: described.length, elements: described } };
      }
      case 'tap': {
        const index = input.index ?? 0;
        const element = await this.findElement(input.selector ?? '', index);
        await element.tap();
        const page = await mini.currentPage();
        return { action, result: { selector: input.selector, index, tapped: true, page: page?.path ?? null } };
      }
      case 'input': {
        if (input.value === undefined) {
          throw new PluginError('DEVTOOLS_VALUE_REQUIRED', 'value is required for the input action.');
        }
        const element = await this.findElement(input.selector ?? '', input.index ?? 0);
        const inputter = (element as unknown as { input?: (value: string) => Promise<void> }).input;
        if (typeof inputter !== 'function') {
          throw new PluginError(
            'DEVTOOLS_NOT_INPUT',
            `Element ${input.selector} (${element.tagName}) does not support input().`,
          );
        }
        await inputter.call(element, input.value);
        return { action, result: { selector: input.selector, index: input.index ?? 0, value: input.value } };
      }
      case 'pageData': {
        const page = await this.currentPage();
        const data = input.dataPath?.trim() ? await page.data(input.dataPath) : await page.data();
        return { action, result: data };
      }
      case 'evaluate': {
        if (!input.script?.trim()) {
          throw new PluginError('DEVTOOLS_SCRIPT_REQUIRED', 'script is required for the evaluate action.');
        }
        const args = parseArgsArray(input.argsJson);
        const result = await mini.evaluate(input.script, ...args);
        return { action, result };
      }
      case 'callWx': {
        if (!input.method?.trim()) {
          throw new PluginError('DEVTOOLS_METHOD_REQUIRED', 'method is required for the callWx action.');
        }
        const args = parseArgsArray(input.argsJson);
        const result = await mini.callWxMethod(input.method, ...args);
        return { action, result };
      }
      case 'mockWx': {
        if (!input.method?.trim()) {
          throw new PluginError('DEVTOOLS_METHOD_REQUIRED', 'method is required for the mockWx action.');
        }
        let mockResult: unknown = undefined;
        if (input.resultJson?.trim()) {
          try {
            mockResult = JSON.parse(input.resultJson);
          } catch {
            throw new PluginError('DEVTOOLS_INVALID_RESULT', 'resultJson must be valid JSON.');
          }
        }
        const args = parseArgsArray(input.argsJson);
        await mini.mockWxMethod(input.method, mockResult, ...args);
        return { action, result: { method: input.method, mocked: true } };
      }
      case 'restoreWx': {
        if (!input.method?.trim()) {
          throw new PluginError('DEVTOOLS_METHOD_REQUIRED', 'method is required for the restoreWx action.');
        }
        await mini.restoreWxMethod(input.method);
        return { action, result: { method: input.method, restored: true } };
      }
      case 'screenshot': {
        const filePath = await this.saveScreenshot();
        return { action, result: { path: filePath }, evidence: filePath };
      }
      default:
        throw new PluginError(
          'DEVTOOLS_UNKNOWN_ACTION',
          `Unsupported action "${action}". Supported: currentPage, pageStack, navigate, waitFor, query, tap, input, pageData, evaluate, callWx, mockWx, restoreWx, screenshot.`,
        );
    }
  }
}

export type DevtoolsCaseStep = Extract<CaseStep, { action: 'devtools' }>;

export interface DevtoolsServiceApi {
  launch(input: DevtoolsLaunchInput): Promise<DevtoolsConnectionInfo>;
  connect(wsEndpoint: string): Promise<DevtoolsConnectionInfo>;
  disconnect(): Promise<void>;
  runAction(input: DevtoolsActionInput): Promise<DevtoolsActionOutput>;
  enableRemoteDebug?(input?: DevtoolsRemoteDebugInput): Promise<DevtoolsRemoteDebugResult>;
  waitForRemoteDebug?(timeoutMs?: number): Promise<Omit<DevtoolsRemoteDebugResult, 'qrCodePath'>>;
}

export interface DevtoolsCaseStepOutcome {
  message: string;
  details?: Record<string, unknown>;
  evidence?: Array<{ kind: string; path: string }>;
}

function stripLeadingSlash(value: string): string {
  return value.replace(/^\/+/, '').replace(/[?#].*$/, '');
}

async function pollDevtoolsUntil(
  timeoutMs: number,
  check: () => Promise<
    { ok: true; message: string; details: Record<string, unknown> }
    | { ok: false; detail: string }
  >,
  errorCode: string,
  errorMessage: string,
): Promise<DevtoolsCaseStepOutcome> {
  const deadline = Date.now() + timeoutMs;
  let lastDetail = '';
  for (;;) {
    const result = await check();
    if (result.ok) {
      return { message: result.message, details: result.details };
    }
    lastDetail = result.detail;
    if (Date.now() >= deadline) {
      throw new PluginError(errorCode, `${errorMessage} (waited ${timeoutMs}ms).`, lastDetail);
    }
    await sleep(300);
  }
}

export async function runDevtoolsCaseStep(
  service: DevtoolsServiceApi,
  step: DevtoolsCaseStep,
): Promise<DevtoolsCaseStepOutcome> {
  const command = step.command.trim();
  const timeoutMs = step.timeoutMs ?? 5000;
  switch (command) {
    case 'launch': {
      if (!step.projectPath?.trim()) {
        throw new PluginError('DEVTOOLS_PROJECT_REQUIRED', 'projectPath is required for the devtools launch command.');
      }
      const connection = await service.launch({
        projectPath: step.projectPath,
        ...(step.autoPort !== undefined ? { autoPort: step.autoPort } : {}),
        ...(step.cliPath ? { cliPath: step.cliPath } : {}),
        ...(step.timeoutMs !== undefined ? { timeoutMs: step.timeoutMs } : {}),
        ...(step.trustProject !== undefined ? { trustProject: step.trustProject } : {}),
      });
      return {
        message: `Mini program automation ready on port ${connection.autoPort}; current page: ${connection.currentPage ?? 'unknown'}.`,
        details: { ...connection },
      };
    }
    case 'connect': {
      if (!step.wsEndpoint?.trim()) {
        throw new PluginError('DEVTOOLS_ENDPOINT_REQUIRED', 'wsEndpoint is required for the devtools connect command.');
      }
      const connection = await service.connect(step.wsEndpoint);
      return { message: `Connected to ${step.wsEndpoint}.`, details: { ...connection } };
    }
    case 'disconnect': {
      await service.disconnect();
      return { message: 'Disconnected from WeChat DevTools automation.' };
    }
    case 'remote': {
      if (!service.enableRemoteDebug) {
        throw new PluginError('DEVTOOLS_REMOTE_UNAVAILABLE', 'Remote debug is not supported by this devtools service.');
      }
      const auto = step.auto !== false;
      const result = await service.enableRemoteDebug({ wait: false, auto });
      if (auto) {
        return {
          message: 'Automatic real-device debug requested. Run the waitRemote command to wait for the phone connection.',
          details: { ...result, auto: true },
        };
      }
      return {
        message: `Remote debug QR code saved: ${result.qrCodePath}. Scan it with WeChat on the phone, then run the waitRemote command.`,
        details: { ...result },
        ...(result.qrCodePath ? { evidence: [{ kind: 'devtools-remote-qr', path: result.qrCodePath }] } : {}),
      };
    }
    case 'waitRemote': {
      if (!service.waitForRemoteDebug) {
        throw new PluginError('DEVTOOLS_REMOTE_UNAVAILABLE', 'Remote debug is not supported by this devtools service.');
      }
      const waited = await service.waitForRemoteDebug(step.timeoutMs ?? 120_000);
      if (!waited.connected) {
        throw new PluginError(
          'DEVTOOLS_REMOTE_TIMEOUT',
          `Timed out after ${step.timeoutMs ?? 120_000}ms waiting for the phone to connect for remote debug.`,
        );
      }
      return {
        message: `Real device connected for remote debug; current page: ${waited.currentPage ?? 'unknown'}.`,
        details: { ...waited },
      };
    }
    case 'assertPage': {
      const expected = stripLeadingSlash(step.url?.trim() ?? '');
      if (!expected) {
        throw new PluginError('DEVTOOLS_URL_REQUIRED', 'url is required for the devtools assertPage command.');
      }
      return await pollDevtoolsUntil(
        timeoutMs,
        async () => {
          const page = await service.runAction({ action: 'currentPage' });
          const path = String((page.result as { path?: unknown } | null)?.path ?? '');
          if (stripLeadingSlash(path) === expected) {
            return { ok: true, message: `Current page is ${path}.`, details: { page: path, expected } };
          }
          return { ok: false, detail: `Current page is ${path || '(unknown)'}, expected ${expected}.` };
        },
        'DEVTOOLS_PAGE_MISMATCH',
        `Current mini program page did not become ${expected}`,
      );
    }
    case 'assertText': {
      if (!step.selector?.trim()) {
        throw new PluginError('DEVTOOLS_SELECTOR_REQUIRED', 'selector is required for the devtools assertText command.');
      }
      if (!step.text?.trim()) {
        throw new PluginError('DEVTOOLS_TEXT_REQUIRED', 'text is required for the devtools assertText command.');
      }
      const expectedText = step.text;
      return await pollDevtoolsUntil(
        timeoutMs,
        async () => {
          const query = await service.runAction({ action: 'query', selector: step.selector, all: true });
          const elements = ((query.result as { elements?: Array<{ text?: unknown }> } | null)?.elements ?? []);
          const texts = elements.map((element) => String(element.text ?? ''));
          if (texts.some((value) => value.includes(expectedText))) {
            return { ok: true, message: `Element "${step.selector}" contains text "${expectedText}".`, details: { selector: step.selector, texts } };
          }
          return { ok: false, detail: `Texts on ${step.selector}: ${texts.join(' | ') || '(none)'}` };
        },
        'DEVTOOLS_TEXT_NOT_FOUND',
        `Element text "${expectedText}" was not found under ${step.selector}`,
      );
    }
    case 'assertData': {
      if (!step.dataPath?.trim()) {
        throw new PluginError('DEVTOOLS_DATA_PATH_REQUIRED', 'dataPath is required for the devtools assertData command.');
      }
      if (step.value === undefined) {
        throw new PluginError('DEVTOOLS_VALUE_REQUIRED', 'value is required for the devtools assertData command.');
      }
      const expectedValue = step.value;
      return await pollDevtoolsUntil(
        timeoutMs,
        async () => {
          const data = await service.runAction({ action: 'pageData', dataPath: step.dataPath });
          const actual = data.result === null || data.result === undefined
            ? ''
            : typeof data.result === 'object'
              ? JSON.stringify(data.result)
              : String(data.result);
          if (actual === expectedValue) {
            return { ok: true, message: `Page data ${step.dataPath} equals ${expectedValue}.`, details: { dataPath: step.dataPath, actual } };
          }
          return { ok: false, detail: `Page data ${step.dataPath} is ${actual}, expected ${expectedValue}.` };
        },
        'DEVTOOLS_DATA_MISMATCH',
        `Page data ${step.dataPath} did not equal ${expectedValue}`,
      );
    }
    default: {
      const outcome = await service.runAction({
        action: command,
        ...(step.selector !== undefined ? { selector: step.selector } : {}),
        ...(step.index !== undefined ? { index: step.index } : {}),
        ...(step.value !== undefined ? { value: step.value } : {}),
        ...(step.url !== undefined ? { url: step.url } : {}),
        ...(step.navigateType !== undefined ? { navigateType: step.navigateType } : {}),
        ...(step.script !== undefined ? { script: step.script } : {}),
        ...(step.argsJson !== undefined ? { argsJson: step.argsJson } : {}),
        ...(step.method !== undefined ? { method: step.method } : {}),
        ...(step.resultJson !== undefined ? { resultJson: step.resultJson } : {}),
        ...(step.dataPath !== undefined ? { dataPath: step.dataPath } : {}),
        ...(step.includeWxml !== undefined ? { includeWxml: step.includeWxml } : {}),
        ...(step.includeData !== undefined ? { includeData: step.includeData } : {}),
        ...(step.all !== undefined ? { all: step.all } : {}),
        ...(step.ms !== undefined ? { ms: step.ms } : {}),
      });
      const details = outcome.result && typeof outcome.result === 'object'
        ? { ...(outcome.result as Record<string, unknown>) }
        : { result: outcome.result ?? null };
      return {
        message: `Mini program ${command} completed.`,
        details,
        ...(outcome.evidence ? { evidence: [{ kind: 'devtools-screenshot', path: outcome.evidence }] } : {}),
      };
    }
  }
}

