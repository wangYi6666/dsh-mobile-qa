import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { PNG } from 'pngjs';
import automator from 'miniprogram-automator';
import type { CaseStep } from './cases.js';
import { PluginError } from './errors.js';
import { diffPng, normalizeWxmlStructure } from './visual.js';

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
  mode?: string;
  region?: string;
  fps?: number;
}

export interface DevtoolsActionOutput {
  action: string;
  result?: unknown;
  evidence?: string;
  evidenceKind?: string;
}

export interface DevtoolsRecordingStart {
  dir: string;
  intervalMs: number;
  mode?: 'frames' | 'screen';
}

export interface DevtoolsRecordingStop {
  dir: string;
  frames?: number;
  videoPath?: string;
  note?: string;
  mode?: 'frames' | 'screen';
}

export interface DevtoolsRecordStartInput {
  intervalMs?: number;
  mode?: 'frames' | 'screen';
  region?: string;
  fps?: number;
}

export function parseScreenRegion(value: string | undefined): { x: number; y: number; w: number; h: number } | null {
  if (!value) return null;
  const parts = value.split(',').map((part) => Number(part.trim()));
  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part))) return null;
  const [x, y, w, h] = parts as [number, number, number, number];
  if (x < 0 || y < 0 || w <= 0 || h <= 0) return null;
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}

export function buildScreenRecordArgs(input: { fps?: number; region?: string; outputPath: string }): string[] {
  const fps = Math.min(60, Math.max(1, Math.round(input.fps ?? 20)));
  const region = parseScreenRegion(input.region);
  if (!region) {
    throw new PluginError(
      'DEVTOOLS_RECORD_REGION_REQUIRED',
      'Screen recording requires region "x,y,w,h" (capture rectangle in screen coordinates).',
    );
  }
  return [
    '-y',
    '-f',
    'gdigrab',
    '-framerate',
    String(fps),
    '-draw_mouse',
    '0',
    '-offset_x',
    String(region.x),
    '-offset_y',
    String(region.y),
    '-video_size',
    `${region.w}x${region.h}`,
    '-i',
    'desktop',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-crf',
    '23',
    '-pix_fmt',
    'yuv420p',
    '-vf',
    'pad=ceil(iw/2)*2:ceil(ih/2)*2',
    '-an',
    input.outputPath,
  ];
}

const ENV_CLI_KEYS = ['WECHAT_DEVTOOLS_CLI', 'WECHAT_WEB_DEVTOOLS_CLI'];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const gifRequire = createRequire(import.meta.url);

let cachedFfmpegStatic: string | null | undefined;

export function resolveFfmpegPath(): string {
  const envPath = process.env.FFMPEG_PATH?.trim();
  if (envPath) return envPath;
  if (cachedFfmpegStatic === undefined) {
    try {
      const mod = gifRequire('ffmpeg-static') as string | null;
      cachedFfmpegStatic = typeof mod === 'string' && mod ? mod : null;
    } catch {
      cachedFfmpegStatic = null;
    }
  }
  return cachedFfmpegStatic ?? 'ffmpeg';
}
const { GIFEncoder, quantize, applyPalette } = gifRequire('gifenc') as {
  GIFEncoder: (options?: { auto?: boolean; initialCapacity?: number }) => {
    writeFrame: (
      index: Uint8Array,
      width: number,
      height: number,
      options?: { palette?: number[][]; delay?: number; first?: boolean; repeat?: number },
    ) => void;
    finish: () => void;
    bytes: () => Uint8Array;
  };
  quantize: (rgba: Uint8Array, maxColors: number, options?: Record<string, unknown>) => number[][];
  applyPalette: (rgba: Uint8Array, palette: number[][], format?: string) => Uint8Array;
};

async function encodeFramesToGif(dir: string, fps: number): Promise<string | null> {
  try {
    const files = (await readdir(dir)).filter((name) => /^frame-\d+\.png$/.test(name)).sort();
    if (files.length === 0) return null;
    const gif = GIFEncoder();
    const delay = Math.max(20, Math.round(1000 / fps));
    let width = 0;
    let height = 0;
    let written = 0;
    for (const file of files) {
      const png = PNG.sync.read(await readFile(path.join(dir, file)));
      if (width === 0) {
        width = png.width;
        height = png.height;
      }
      if (png.width !== width || png.height !== height) continue;
      const palette = quantize(png.data, 256);
      const index = applyPalette(png.data, palette);
      gif.writeFrame(index, png.width, png.height, { palette, delay });
      written += 1;
    }
    if (written === 0) return null;
    gif.finish();
    const out = path.join(dir, 'recording.gif');
    await writeFile(out, Buffer.from(gif.bytes()));
    return existsSync(out) ? out : null;
  } catch {
    return null;
  }
}

function encodeFramesToMp4(dir: string, fps: number): string | null {
  const ffmpegPath = resolveFfmpegPath();
  let hasFfmpeg = false;
  try {
    const probe = spawnSync(ffmpegPath, ['-version'], { stdio: 'ignore', windowsHide: true, timeout: 10_000 });
    hasFfmpeg = probe.status === 0;
  } catch {
    hasFfmpeg = false;
  }
  if (!hasFfmpeg) return null;
  const out = path.join(dir, 'recording.mp4');
  try {
    const result = spawnSync(
      ffmpegPath,
      [
        '-y',
        '-framerate',
        String(fps),
        '-i',
        path.join(dir, 'frame-%04d.png'),
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-vf',
        'pad=ceil(iw/2)*2:ceil(ih/2)*2',
        out,
      ],
      { stdio: 'ignore', windowsHide: true, timeout: 180_000 },
    );
    return result.status === 0 && existsSync(out) ? out : null;
  } catch {
    return null;
  }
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

  private consoleLogs: unknown[] = [];
  private exceptionLogs: unknown[] = [];
  private captureAttached = false;
  private networkHooked = false;
  private recording: {
    timer: NodeJS.Timeout | null;
    dir: string;
    intervalMs: number;
    frames: number;
    stopped: boolean;
    failures: number;
    pending: Promise<void> | null;
    mode: 'frames' | 'screen';
    screen?: {
      child: ChildProcess;
      outputPath: string;
      exited: Promise<number>;
      log: { stderr: string };
    };
  } | null = null;

  constructor(private readonly config: DevtoolsConfig) {}

  private pushLog(target: unknown[], entry: unknown): void {
    let safe: unknown;
    try {
      const text = JSON.stringify(entry ?? null);
      safe = text.length > 8000 ? JSON.parse(JSON.stringify(text.slice(0, 8000))) : JSON.parse(text);
    } catch {
      safe = String(entry);
    }
    target.push(safe);
    if (target.length > 2000) target.shift();
  }

  private async attachRuntimeCapture(): Promise<{ console: boolean; network: boolean }> {
    const mini = this.connection;
    if (!mini) return { console: false, network: false };
    if (!this.captureAttached) {
      const emitter = mini as unknown as {
        on?: (event: string, handler: (entry: unknown) => void) => void;
      };
      try {
        if (typeof emitter.on === 'function') {
          emitter.on('console', (entry) => this.pushLog(this.consoleLogs, entry));
          emitter.on('exception', (entry) => this.pushLog(this.exceptionLogs, entry));
          this.captureAttached = true;
        }
      } catch {
        this.captureAttached = false;
      }
    }
    const hooked = await this.installNetworkHook();
    return { console: this.captureAttached, network: hooked };
  }

  private async installNetworkHook(): Promise<boolean> {
    const mini = this.connection;
    if (!mini) return false;
    const script = `function () {
      var g = globalThis;
      if (g.__dshNetHooked) return { hooked: true, already: true };
      if (typeof wx === 'undefined' || !wx || typeof wx.request !== 'function') {
        return { hooked: false, reason: 'wx.request unavailable' };
      }
      g.__dshNetLog = g.__dshNetLog || [];
      function safe(value) {
        if (value === undefined) return undefined;
        try {
          var text = JSON.stringify(value);
          if (text === undefined) return String(value);
          return text.length > 4000 ? text.slice(0, 4000) : JSON.parse(text);
        } catch (e) { return String(value); }
      }
      function record(entry) { try { var arr = g.__dshNetLog || (g.__dshNetLog = []); arr.push(entry); if (arr.length > 500) arr.shift(); } catch (e) {} }
      function wrap(api, original, options) {
        options = options || {};
        var entry = { api: api, url: String(options.url || ''), method: String(options.method || 'GET').toUpperCase(), data: safe(options.data), startedAt: Date.now(), time: new Date().toISOString() };
        record(entry);
        var success = options.success, fail = options.fail, complete = options.complete, settled = false;
        options.success = function (res) {
          if (!settled) { settled = true; entry.statusCode = res && res.statusCode; entry.response = safe(res && res.data); entry.durationMs = Date.now() - entry.startedAt; }
          if (typeof success === 'function') return success.apply(this, arguments);
        };
        options.fail = function (err) {
          if (!settled) { settled = true; entry.error = (err && (err.errMsg || err.message)) || api + ' failed'; entry.durationMs = Date.now() - entry.startedAt; }
          if (typeof fail === 'function') return fail.apply(this, arguments);
        };
        options.complete = function () { if (typeof complete === 'function') return complete.apply(this, arguments); };
        return original.call(wx, options);
      }
      try {
        var origRequest = wx.request;
        Object.defineProperty(wx, 'request', {
          configurable: true,
          enumerable: true,
          writable: true,
          value: function (options) { return wrap('request', origRequest, options); }
        });
        if (typeof wx.uploadFile === 'function') {
          var origUpload = wx.uploadFile;
          Object.defineProperty(wx, 'uploadFile', {
            configurable: true,
            enumerable: true,
            writable: true,
            value: function (options) { return wrap('uploadFile', origUpload, options); }
          });
        }
        g.__dshNetHooked = true;
        return { hooked: true };
      } catch (e) {
        return { hooked: false, reason: String(e && e.message ? e.message : e) };
      }
    }`;
    try {
      const result = await mini.evaluate(script) as { hooked?: boolean } | undefined;
      this.networkHooked = result?.hooked === true;
      return this.networkHooked;
    } catch {
      this.networkHooked = false;
      return false;
    }
  }

  private async fetchNetworkLog(): Promise<unknown[]> {
    const mini = this.connection;
    if (!mini) return [];
    try {
      const entries = await mini.evaluate('function(){ return (globalThis.__dshNetLog || []).slice(-500); }');
      return Array.isArray(entries) ? entries : [];
    } catch {
      return [];
    }
  }

  getDefaultAutoPort(): number {
    const port = this.config.autoPort;
    return Number.isInteger(port) && port ? port : 9420;
  }

  getDataDir(): string {
    return this.config.dataDir;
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
    this.captureAttached = false;
    this.networkHooked = false;
    await this.attachRuntimeCapture();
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
      this.captureAttached = false;
      this.networkHooked = false;
      await this.attachRuntimeCapture();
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
    this.captureAttached = false;
    this.networkHooked = false;
    await this.attachRuntimeCapture();
    return await this.describeConnection();
  }

  async disconnect(): Promise<void> {
    const connection = this.connection;
    this.connection = null;
    this.connectionInfo = null;
    this.remoteConnected = false;
    this.remoteWaiters = [];
    this.remoteListenerAttached = false;
    this.captureAttached = false;
    this.networkHooked = false;
    if (this.recording && !this.recording.stopped) {
      if (this.recording.timer) clearTimeout(this.recording.timer);
      this.recording.stopped = true;
    }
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

  async startRecording(input: DevtoolsRecordStartInput = {}): Promise<DevtoolsRecordingStart> {
    const mini = this.requireConnection();
    if (this.recording && !this.recording.stopped) {
      return {
        dir: this.recording.dir,
        intervalMs: this.recording.intervalMs,
        mode: this.recording.mode,
      };
    }
    const stamp = new Date();
    const baseDir = path.join(
      this.config.dataDir,
      'evidence',
      stamp.toISOString().slice(0, 10),
      'devtools',
      `recording-${stamp.toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`,
    );
    if (input.mode === 'screen') {
      if (process.platform !== 'win32') {
        throw new PluginError(
          'DEVTOOLS_SCREEN_RECORD_UNSUPPORTED',
          'Screen recording mode is only implemented on Windows (ffmpeg gdigrab).',
        );
      }
      const fps = Math.min(60, Math.max(1, Math.round(input.fps ?? 20)));
      await mkdir(baseDir, { recursive: true });
      const outputPath = path.join(baseDir, 'recording.mp4');
      const args = buildScreenRecordArgs({
        fps,
        ...(input.region ? { region: input.region } : {}),
        outputPath,
      });
      const child = spawn(resolveFfmpegPath(), args, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
      const log = { stderr: '' };
      child.stderr?.on('data', (chunk) => {
        log.stderr = (log.stderr + String(chunk)).slice(-4000);
      });
      const exited = new Promise<number>((resolve) => child.on('exit', (code) => resolve(code ?? -1)));
      child.on('error', () => undefined);
      this.recording = {
        timer: null,
        dir: baseDir,
        intervalMs: Math.round(1000 / fps),
        frames: 0,
        stopped: false,
        failures: 0,
        pending: null,
        mode: 'screen',
        screen: { child, outputPath, exited, log },
      };
      return { dir: baseDir, intervalMs: Math.round(1000 / fps), mode: 'screen' };
    }
    const interval = Math.max(200, Math.min(10_000, Math.round(input.intervalMs ?? 1000)));
    const dir = baseDir;
    await mkdir(dir, { recursive: true });
    const state = {
      timer: null as NodeJS.Timeout | null,
      dir,
      intervalMs: interval,
      frames: 0,
      stopped: false,
      failures: 0,
      pending: null as Promise<void> | null,
      mode: 'frames' as const,
    };
    this.recording = state;
    const tick = () => {
      const task = (async () => {
        if (state.stopped) return;
        try {
          const shot = path.join(dir, `frame-${String(state.frames + 1).padStart(4, '0')}.png`);
          await mini.screenshot({ path: shot });
          if (existsSync(shot)) {
            state.frames += 1;
            state.failures = 0;
          } else {
            state.failures += 1;
          }
        } catch {
          state.failures += 1;
        }
        if (state.stopped) return;
        if (state.failures >= 5) {
          state.stopped = true;
          return;
        }
        state.timer = setTimeout(() => {
          void tick();
        }, state.intervalMs);
      })().finally(() => {
        if (state.pending === task) state.pending = null;
      });
      state.pending = task;
      return task;
    };
    void tick();
    return { dir, intervalMs: interval, mode: 'frames' };
  }

  async stopRecording(): Promise<DevtoolsRecordingStop> {
    const state = this.recording;
    if (!state) {
      throw new PluginError('DEVTOOLS_NOT_RECORDING', 'No mini program recording is in progress.');
    }
    if (state.mode === 'screen' && state.screen) {
      state.stopped = true;
      try {
        state.screen.child.stdin?.write('q');
      } catch {
        // The process may already be gone.
      }
      const exitCode = await Promise.race([state.screen.exited, sleep(15_000).then(() => -2)]);
      if (exitCode === -2) {
        try {
          state.screen.child.kill();
        } catch {
          // ignore
        }
      }
      this.recording = null;
      const produced = existsSync(state.screen.outputPath);
      return {
        dir: state.dir,
        mode: 'screen',
        ...(produced
          ? { videoPath: state.screen.outputPath }
          : {
              note: `Screen recording did not produce a video.${
                state.screen.log.stderr ? ` ${state.screen.log.stderr.slice(-500)}` : ''
              }`,
            }),
      };
    }
    state.stopped = true;
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }
    // A screenshot may still be in flight (DevTools screenshots can take seconds); wait for it
    // so the last frame is written and counted before encoding.
    if (state.pending) {
      await Promise.race([state.pending.catch(() => undefined), sleep(30_000)]);
    }
    await sleep(200);
    this.recording = null;
    const fps = Math.max(1, Math.round(1000 / state.intervalMs));
    let videoPath: string | null = encodeFramesToMp4(state.dir, fps);
    let note: string | undefined;
    if (!videoPath) {
      const gifPath = await encodeFramesToGif(state.dir, fps);
      if (gifPath) {
        videoPath = gifPath;
        note = 'ffmpeg was not found; frames were encoded as an animated GIF instead.';
      } else {
        note = 'ffmpeg was not found on PATH; frames were kept as PNG files.';
      }
    }
    return {
      dir: state.dir,
      frames: state.frames,
      mode: 'frames',
      ...(videoPath ? { videoPath } : {}),
      ...(note ? { note } : {}),
    };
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
      case 'consoleLog': {
        return { action, result: { count: this.consoleLogs.length, entries: [...this.consoleLogs] } };
      }
      case 'exceptionLog': {
        return { action, result: { count: this.exceptionLogs.length, entries: [...this.exceptionLogs] } };
      }
      case 'networkLog': {
        const entries = await this.fetchNetworkLog();
        return { action, result: { count: entries.length, entries } };
      }
      case 'clearLogs': {
        this.consoleLogs = [];
        this.exceptionLogs = [];
        try {
          await mini.evaluate('function(){ globalThis.__dshNetLog = []; return true; }');
        } catch {
          // The runtime may be unavailable after a failed step.
        }
        return { action, result: { cleared: true } };
      }
      case 'startCapture': {
        const capture = await this.attachRuntimeCapture();
        return { action, result: { console: capture.console, network: capture.network } };
      }
      case 'wxml': {
        const page = await this.currentPage();
        const elements = await page.$$('*');
        const root = elements[0];
        let wxml = '';
        if (root) {
          const maybeRoot = root as unknown as {
            outerWxml?: () => Promise<string>;
            wxml?: () => Promise<string>;
          };
          try {
            wxml = maybeRoot.outerWxml
              ? await maybeRoot.outerWxml()
              : (await maybeRoot.wxml?.()) ?? '';
          } catch {
            wxml = '';
          }
        }
        const now = new Date();
        const dir = path.join(this.config.dataDir, 'evidence', now.toISOString().slice(0, 10), 'devtools');
        await mkdir(dir, { recursive: true });
        const filePath = path.join(
          dir,
          `wxml-${now.toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}.wxml`,
        );
        await writeFile(filePath, wxml, 'utf8');
        return {
          action,
          result: { path: filePath, page: page.path, length: wxml.length, normalizedLength: normalizeWxmlStructure(wxml).length },
          evidence: filePath,
          evidenceKind: 'devtools-wxml',
        };
      }
      case 'longPress': {
        const index = input.index ?? 0;
        const element = await this.findElement(input.selector ?? '', index);
        const longpress = (element as unknown as { longpress?: () => Promise<void> }).longpress;
        if (typeof longpress !== 'function') {
          throw new PluginError('DEVTOOLS_NOT_SUPPORTED', `Element ${input.selector} does not support longPress().`);
        }
        await longpress.call(element);
        const page = await mini.currentPage();
        return { action, result: { selector: input.selector, index, longPressed: true, page: page?.path ?? null } };
      }
      case 'scroll': {
        const scrollTop = Number(input.value ?? 0);
        if (!Number.isFinite(scrollTop) || scrollTop < 0) {
          throw new PluginError('DEVTOOLS_INVALID_VALUE', 'scroll requires a non-negative numeric value (scrollTop).');
        }
        await mini.pageScrollTo(scrollTop);
        return { action, result: { scrollTop } };
      }
      case 'callMethod': {
        if (!input.method?.trim()) {
          throw new PluginError('DEVTOOLS_METHOD_REQUIRED', 'method is required for the callMethod action.');
        }
        const page = await this.currentPage();
        const args = parseArgsArray(input.argsJson);
        const result = await page.callMethod(input.method, ...args);
        return { action, result: { method: input.method, result } };
      }
      case 'performance': {
        const perf = await mini.evaluate(`function () {
          var out = { at: Date.now() };
          try {
            var perf = wx.getPerformance ? wx.getPerformance() : null;
            if (perf) {
              out.now = perf.now ? perf.now() : null;
              var entries = perf.getEntries ? perf.getEntries() : [];
              out.entries = (entries || []).map(function (e) { return { name: e.name, entryType: e.entryType || e.type, startTime: e.startTime, duration: e.duration }; });
              if (perf.memory) out.memory = { usedJSHeapSize: perf.memory.usedJSHeapSize, totalJSHeapSize: perf.memory.totalJSHeapSize, jsHeapSizeLimit: perf.memory.jsHeapSizeLimit };
            }
          } catch (e) { out.performanceError = String(e); }
          try {
            var win = wx.getWindowInfo ? wx.getWindowInfo() : {};
            var dev = wx.getDeviceInfo ? wx.getDeviceInfo() : {};
            var app = wx.getAppBaseInfo ? wx.getAppBaseInfo() : {};
            out.system = { platform: dev.platform || win.platform, model: dev.model, brand: dev.brand, system: dev.system, sdkVersion: app.SDKVersion, pixelRatio: win.pixelRatio, screenWidth: win.screenWidth, screenHeight: win.screenHeight };
          } catch (e) { out.systemError = String(e); }
          return out;
        }`);
        return { action, result: perf };
      }
      case 'recordStart': {
        const started = await this.startRecording({
          ...(input.ms !== undefined ? { intervalMs: input.ms } : {}),
          ...(input.mode === 'frames' || input.mode === 'screen' ? { mode: input.mode } : {}),
          ...(input.region !== undefined ? { region: input.region } : {}),
          ...(input.fps !== undefined ? { fps: input.fps } : {}),
        });
        return { action, result: started };
      }
      case 'recordStop': {
        const stopped = await this.stopRecording();
        return {
          action,
          result: stopped,
          ...(stopped.videoPath ? { evidence: stopped.videoPath, evidenceKind: 'devtools-recording' } : {}),
        };
      }
      default:
        throw new PluginError(
          'DEVTOOLS_UNKNOWN_ACTION',
          `Unsupported action "${action}". Supported: currentPage, pageStack, navigate, waitFor, query, tap, input, pageData, evaluate, callWx, mockWx, restoreWx, screenshot, consoleLog, exceptionLog, networkLog, clearLogs, startCapture, wxml, longPress, scroll, callMethod, performance, recordStart, recordStop.`,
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
  getDataDir?(): string;
}

function compareAssertValues(actual: string, expected: string, operator: string): boolean {
  switch (operator) {
    case 'ne':
      return actual !== expected;
    case 'contains':
      return actual.includes(expected);
    case 'gt':
      return Number(actual) > Number(expected);
    case 'lt':
      return Number(actual) < Number(expected);
    case 'gte':
      return Number(actual) >= Number(expected);
    case 'lte':
      return Number(actual) <= Number(expected);
    case 'regex':
      try {
        return new RegExp(expected).test(actual);
      } catch {
        return false;
      }
    case 'eq':
    default:
      return actual === expected;
  }
}

function resolveVisualBaseline(service: DevtoolsServiceApi, name: string, extension: string): string {
  if (path.isAbsolute(name)) return name;
  const baseDir = service.getDataDir?.() ?? process.cwd();
  const safeName = name.trim().replace(/[\\/:*?"<>|]/g, '_') || 'baseline';
  return path.join(baseDir, 'visual-baselines', `${safeName}${extension}`);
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
    case 'assertNoException': {
      const log = await service.runAction({ action: 'exceptionLog' });
      const entries = (log.result as { entries?: unknown[] } | null)?.entries ?? [];
      if (entries.length > 0) {
        const first = entries[0] as { message?: unknown } | undefined;
        throw new PluginError(
          'DEVTOOLS_EXCEPTION_FOUND',
          `Mini program exception captured: ${String(first?.message ?? '').slice(0, 300) || 'unknown error'}`,
          JSON.stringify(entries.slice(0, 3)).slice(0, 2000),
        );
      }
      return { message: 'No mini program exception was captured.', details: { exceptions: 0 } };
    }
    case 'assertConsole': {
      if (!step.text?.trim()) {
        throw new PluginError('DEVTOOLS_TEXT_REQUIRED', 'text is required for the devtools assertConsole command.');
      }
      const expectedText = step.text;
      const level = step.value?.trim().toLowerCase();
      return await pollDevtoolsUntil(
        timeoutMs,
        async () => {
          const log = await service.runAction({ action: 'consoleLog' });
          const entries = (log.result as { entries?: unknown[] } | null)?.entries ?? [];
          const matched = entries.filter((entry) => {
            const record = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {};
            const type = String(record.type ?? record.level ?? '').toLowerCase();
            if (level && type !== level) return false;
            return JSON.stringify(entry ?? null).includes(expectedText);
          });
          if (matched.length > 0) {
            return {
              ok: true,
              message: `Console output matched "${expectedText}"${level ? ` (${level})` : ''}.`,
              details: { expected: expectedText, level: level ?? null, matched: matched.length, sample: matched.slice(-3) },
            };
          }
          return { ok: false, detail: `Captured console entries: ${entries.length}` };
        },
        'DEVTOOLS_CONSOLE_NOT_FOUND',
        `Console output containing "${expectedText}" was not found`,
      );
    }
    case 'assertNetwork': {
      if (!step.text?.trim()) {
        throw new PluginError('DEVTOOLS_TEXT_REQUIRED', 'text is required for the devtools assertNetwork command.');
      }
      const expectedText = step.text;
      const expectedStatus = step.value?.trim();
      return await pollDevtoolsUntil(
        timeoutMs,
        async () => {
          const log = await service.runAction({ action: 'networkLog' });
          const entries = (log.result as { entries?: unknown[] } | null)?.entries ?? [];
          const matched = entries.filter((entry) => {
            const record = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {};
            if (!String(record.url ?? '').includes(expectedText)) return false;
            if (expectedStatus !== undefined && expectedStatus !== '') {
              return String(record.statusCode ?? '') === expectedStatus;
            }
            return true;
          });
          if (matched.length > 0) {
            const last = matched[matched.length - 1] as Record<string, unknown>;
            return {
              ok: true,
              message: `Network request matched "${expectedText}"${expectedStatus ? ` with status ${expectedStatus}` : ''}.`,
              details: {
                expected: expectedText,
                expectedStatus: expectedStatus ?? null,
                url: last.url ?? null,
                statusCode: last.statusCode ?? null,
                matched: matched.length,
              },
            };
          }
          const summary = entries
            .slice(-5)
            .map((entry) => {
              const record = entry as Record<string, unknown>;
              return `${String(record.method ?? 'GET')} ${String(record.url ?? '')}${record.statusCode !== undefined ? ` -> ${String(record.statusCode)}` : ''}`;
            })
            .join(' | ');
          return { ok: false, detail: `Captured network entries: ${summary || '(none)'}` };
        },
        'DEVTOOLS_NETWORK_NOT_FOUND',
        `Network request containing "${expectedText}" was not found`,
      );
    }
    case 'assertExists': {
      if (!step.selector?.trim()) {
        throw new PluginError('DEVTOOLS_SELECTOR_REQUIRED', 'selector is required for the devtools assertExists command.');
      }
      return await pollDevtoolsUntil(
        timeoutMs,
        async () => {
          const query = await service.runAction({ action: 'query', selector: step.selector, all: true });
          const result = query.result as { count?: unknown; elements?: unknown[] } | null;
          const count = Number(result?.count ?? result?.elements?.length ?? 0);
          if (count > 0) {
            return { ok: true, message: `Element "${step.selector}" exists (${count}).`, details: { selector: step.selector, count } };
          }
          return { ok: false, detail: `No element matches ${step.selector}` };
        },
        'DEVTOOLS_ELEMENT_NOT_FOUND',
        `Element "${step.selector}" did not appear`,
      );
    }
    case 'assertNotExists': {
      if (!step.selector?.trim()) {
        throw new PluginError('DEVTOOLS_SELECTOR_REQUIRED', 'selector is required for the devtools assertNotExists command.');
      }
      return await pollDevtoolsUntil(
        timeoutMs,
        async () => {
          const query = await service.runAction({ action: 'query', selector: step.selector, all: true });
          const result = query.result as { count?: unknown; elements?: unknown[] } | null;
          const count = Number(result?.count ?? result?.elements?.length ?? 0);
          if (count === 0) {
            return { ok: true, message: `Element "${step.selector}" is absent.`, details: { selector: step.selector, count: 0 } };
          }
          return { ok: false, detail: `Found ${count} element(s) for ${step.selector}` };
        },
        'DEVTOOLS_ELEMENT_FOUND',
        `Element "${step.selector}" was still present`,
      );
    }
    case 'waitForFunction': {
      if (!step.script?.trim()) {
        throw new PluginError('DEVTOOLS_SCRIPT_REQUIRED', 'script is required for the devtools waitForFunction command.');
      }
      const expected = step.value;
      return await pollDevtoolsUntil(
        timeoutMs,
        async () => {
          const evaluated = await service.runAction({ action: 'evaluate', script: step.script });
          const value = evaluated.result;
          const actual = value === null || value === undefined
            ? ''
            : typeof value === 'object'
              ? JSON.stringify(value)
              : String(value);
          const ok = expected === undefined ? Boolean(value) : actual === expected;
          if (ok) {
            return { ok: true, message: `waitForFunction satisfied (${actual.slice(0, 120)}).`, details: { expected: expected ?? '(truthy)', actual } };
          }
          return { ok: false, detail: `waitForFunction returned ${actual.slice(0, 300)}` };
        },
        'DEVTOOLS_WAIT_FUNCTION_TIMEOUT',
        `waitForFunction condition was not satisfied within ${timeoutMs}ms`,
      );
    }
    case 'assertWxml': {
      const baselineName = step.baseline?.trim();
      if (!baselineName) {
        throw new PluginError('DEVTOOLS_BASELINE_REQUIRED', 'baseline is required for the devtools assertWxml command.');
      }
      const snapshot = await service.runAction({ action: 'wxml' });
      const snapshotPath = (snapshot.result as { path?: string } | null)?.path;
      if (!snapshotPath) {
        throw new PluginError('DEVTOOLS_WXML_FAILED', 'The current page WXML could not be captured.');
      }
      const current = normalizeWxmlStructure(await readFile(snapshotPath, 'utf8'));
      const baselinePath = resolveVisualBaseline(service, baselineName, '.wxml');
      if (!existsSync(baselinePath)) {
        await mkdir(path.dirname(baselinePath), { recursive: true });
        await writeFile(baselinePath, current, 'utf8');
        return {
          message: `WXML baseline created at ${baselinePath}.`,
          details: { baseline: baselinePath, created: true, snapshot: snapshotPath },
          evidence: [{ kind: 'devtools-wxml', path: snapshotPath }],
        };
      }
      const baseline = normalizeWxmlStructure(await readFile(baselinePath, 'utf8'));
      if (baseline === current) {
        return {
          message: `WXML structure matches baseline "${baselineName}".`,
          details: { baseline: baselinePath, snapshot: snapshotPath },
          evidence: [{ kind: 'devtools-wxml', path: snapshotPath }],
        };
      }
      const baselineLines = baseline.split(/(?=<)/);
      const currentLines = current.split(/(?=<)/);
      let firstDiff = 0;
      while (firstDiff < baselineLines.length && firstDiff < currentLines.length && baselineLines[firstDiff] === currentLines[firstDiff]) {
        firstDiff += 1;
      }
      throw new PluginError(
        'DEVTOOLS_WXML_CHANGED',
        `WXML structure differs from baseline "${baselineName}" at node ${firstDiff + 1}.`,
        JSON.stringify({
          baseline: baselinePath,
          snapshot: snapshotPath,
          baselineNode: baselineLines[firstDiff]?.slice(0, 300) ?? '(end)',
          currentNode: currentLines[firstDiff]?.slice(0, 300) ?? '(end)',
        }),
      );
    }
    case 'assertScreenshot': {
      const baselineName = step.baseline?.trim();
      if (!baselineName) {
        throw new PluginError('DEVTOOLS_BASELINE_REQUIRED', 'baseline is required for the devtools assertScreenshot command.');
      }
      const baselinePath = resolveVisualBaseline(service, baselineName, '.png');
      const shot = await service.runAction({ action: 'screenshot' });
      const shotPath = (shot.result as { path?: string } | null)?.path;
      if (!shotPath) {
        throw new PluginError('DEVTOOLS_SCREENSHOT_FAILED', 'Mini program screenshot was not saved.');
      }
      if (!existsSync(baselinePath)) {
        await mkdir(path.dirname(baselinePath), { recursive: true });
        await copyFile(shotPath, baselinePath);
        return {
          message: `Visual baseline created at ${baselinePath}.`,
          details: { baseline: baselinePath, created: true, screenshot: shotPath },
          evidence: [{ kind: 'devtools-screenshot', path: shotPath }, { kind: 'visual-baseline', path: baselinePath }],
        };
      }
      const threshold = step.threshold ?? 0.001;
      const diff = diffPng(await readFile(baselinePath), await readFile(shotPath));
      if (!diff.sizeMismatch && diff.ratio <= threshold) {
        return {
          message: `Screenshot matches baseline (diff ${(diff.ratio * 100).toFixed(3)}% <= ${(threshold * 100).toFixed(3)}%).`,
          details: { baseline: baselinePath, screenshot: shotPath, diffPixels: diff.diffPixels, totalPixels: diff.totalPixels, ratio: diff.ratio, threshold },
          evidence: [{ kind: 'devtools-screenshot', path: shotPath }],
        };
      }
      let diffPath: string | undefined;
      if (diff.diff) {
        diffPath = path.join(path.dirname(shotPath), `visual-diff-${Date.now()}.png`);
        await writeFile(diffPath, diff.diff);
      }
      throw new PluginError(
        'DEVTOOLS_VISUAL_DIFF',
        `Screenshot differs from baseline "${baselineName}" by ${(diff.ratio * 100).toFixed(3)}% (threshold ${(threshold * 100).toFixed(3)}%).`,
        JSON.stringify({
          baseline: baselinePath,
          screenshot: shotPath,
          diff: diffPath ?? null,
          diffPixels: diff.diffPixels,
          totalPixels: diff.totalPixels,
          sizeMismatch: diff.sizeMismatch,
        }),
      );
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
      const operator = step.operator ?? 'eq';
      return await pollDevtoolsUntil(
        timeoutMs,
        async () => {
          const data = await service.runAction({ action: 'pageData', dataPath: step.dataPath });
          const actual = data.result === null || data.result === undefined
            ? ''
            : typeof data.result === 'object'
              ? JSON.stringify(data.result)
              : String(data.result);
          if (compareAssertValues(actual, expectedValue, operator)) {
            return {
              ok: true,
              message: `Page data ${step.dataPath} ${operator} ${expectedValue}.`,
              details: { dataPath: step.dataPath, actual, operator },
            };
          }
          return { ok: false, detail: `Page data ${step.dataPath} is ${actual}, expected ${operator} ${expectedValue}.` };
        },
        'DEVTOOLS_DATA_MISMATCH',
        `Page data ${step.dataPath} did not satisfy ${operator} ${expectedValue}`,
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
        ...(step.mode !== undefined ? { mode: step.mode } : {}),
        ...(step.region !== undefined ? { region: step.region } : {}),
        ...(step.fps !== undefined ? { fps: step.fps } : {}),
      });
      const details = outcome.result && typeof outcome.result === 'object'
        ? { ...(outcome.result as Record<string, unknown>) }
        : { result: outcome.result ?? null };
      return {
        message: `Mini program ${command} completed.`,
        details,
        ...(outcome.evidence
          ? { evidence: [{ kind: outcome.evidenceKind ?? 'devtools-screenshot', path: outcome.evidence }] }
          : {}),
      };
    }
  }
}

