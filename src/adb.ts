import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PNG } from 'pngjs';
import type { ResolvedPhoneConfig } from './config.js';
import { AdbError, isAbortError, toToolError, truncate, type ToolError } from './errors.js';
import {
  filterUsefulNodes,
  findTextMatches,
  parseUiNodes,
  type UiNode,
} from './ui-xml.js';

export interface AdbExecResult {
  stdout: Buffer;
  stderr: Buffer;
  exitCode: number;
}

export interface DeviceInfo {
  serial: string;
  state: string;
  product?: string;
  model?: string;
  device?: string;
  transportId?: string;
  connection: 'usb' | 'wifi' | 'emulator' | 'unknown';
}

export interface ScreenSize {
  physical: string;
  override?: string;
  width: number;
  height: number;
}

export interface DeviceDetails {
  serial: string;
  manufacturer: string;
  model: string;
  brand: string;
  device: string;
  androidVersion: string;
  sdk: string;
  buildId: string;
  screen: ScreenSize;
  density: number | null;
}

export interface ScreenshotResult {
  serial: string;
  path: string;
  width: number;
  height: number;
  bytes: number;
  capturedAt: string;
}

export interface PerformanceSnapshot {
  serial: string;
  packageName: string;
  capturedAt: string;
  pssKb?: number;
  rssKb?: number;
  swapPssKb?: number;
  cpuPercent?: number;
  totalFrames?: number;
  jankyFrames?: number;
  jankyPercent?: number;
  frameP50Ms?: number;
  frameP90Ms?: number;
  frameP95Ms?: number;
  frameP99Ms?: number;
  gpuP50Ms?: number;
  gpuP90Ms?: number;
  gpuP95Ms?: number;
  gpuP99Ms?: number;
}

export interface UiDumpResult {
  serial: string;
  xmlPath: string;
  xmlBytes: number;
  elementCount: number;
  nodes: UiNode[];
  elements: UiNode[];
  truncated: boolean;
}

export interface TapTextResult {
  ok: boolean;
  serial?: string;
  text: string;
  xmlPath?: string;
  matchedCount: number;
  tapped?: {
    x: number;
    y: number;
    matchedBy: 'text' | 'description';
    resourceId: string;
    className: string;
    bounds: { left: number; top: number; right: number; bottom: number };
  };
  cache?: {
    hit: boolean;
    score?: number;
    ageMs?: number;
  };
  selfHeal?: {
    strategy: 'cached-resource-id';
    resourceId: string;
    className: string;
  };
  fallback?: {
    strategy: 'ocr';
    lineText: string;
    matchedCount: number;
    screenshotPath?: string;
    engine?: string;
    language?: string;
  };
  error?: ToolError;
}

export interface TapTextFallbackMatch {
  x: number;
  y: number;
  bounds: { left: number; top: number; right: number; bottom: number };
  matchedCount: number;
  lineText: string;
  screenshotPath?: string;
  ocrEngine?: string;
  ocrLanguage?: string;
}

export type TapTextFallback = (
  serial: string,
  text: string,
  options: { exact?: boolean; index?: number },
  signal?: AbortSignal,
) => Promise<TapTextFallbackMatch | undefined>;

export interface TapTextCacheEntry {
  key: string;
  serial: string;
  text: string;
  exact: boolean;
  index: number;
  packageName: string;
  activity: string;
  target: {
    x: number;
    y: number;
    matchedBy: 'text' | 'description';
    resourceId: string;
    className: string;
    bounds: { left: number; top: number; right: number; bottom: number };
  };
  screenWidth: number;
  screenHeight: number;
  screenHash: string;
  regionHash: string;
  capturedAt: string;
}

export interface ConnectResult {
  ok: boolean;
  address: string;
  message: string;
  devices: DeviceInfo[];
  error?: ToolError;
}

export interface HealthCheckResult {
  ok: boolean;
  adbPath: string;
  adbVersion?: string;
  deviceCount: number;
  devices: DeviceInfo[];
  warnings: string[];
  error?: ToolError;
}

export interface InputTextResult {
  serial: string;
  text: string;
  mode: 'input-text' | 'adbkeyboard';
  characters: number;
}

export interface PhoneAdbApi {
  listDevices(signal?: AbortSignal): Promise<DeviceInfo[]>;
  mdnsServices(signal?: AbortSignal): Promise<Array<{ name: string; service: string; address: string }>>;
  resolveSerial(serial: string | undefined, signal?: AbortSignal): Promise<string>;
  healthCheck(signal?: AbortSignal): Promise<HealthCheckResult>;
  connect(address: string, signal?: AbortSignal): Promise<ConnectResult>;
  pairDevice(address: string, code: string, signal?: AbortSignal): Promise<{ ok: boolean; address: string; message: string; error?: ToolError }>;
  disconnect(address: string | undefined, signal?: AbortSignal): Promise<{ ok: boolean; address: string; message: string; error?: ToolError }>;
  getDeviceInfo(serial: string | undefined, signal?: AbortSignal): Promise<DeviceDetails>;
  screenshot(serial: string | undefined, signal?: AbortSignal): Promise<ScreenshotResult>;
  dumpUi(serial: string | undefined, signal?: AbortSignal): Promise<UiDumpResult>;
  tap(serial: string | undefined, x: number, y: number, signal?: AbortSignal): Promise<{ serial: string; x: number; y: number }>;
  tapText(
    serial: string | undefined,
    text: string,
    options: { exact?: boolean; index?: number },
    signal?: AbortSignal,
  ): Promise<TapTextResult>;
  swipe(
    serial: string | undefined,
    options: { x1: number; y1: number; x2: number; y2: number; durationMs?: number },
    signal?: AbortSignal,
  ): Promise<{ serial: string; x1: number; y1: number; x2: number; y2: number; durationMs: number }>;
  inputText(serial: string | undefined, text: string, signal?: AbortSignal): Promise<InputTextResult>;
  keyEvent(serial: string | undefined, key: string, signal?: AbortSignal): Promise<{ serial: string; key: string; keyCode: string }>;
  startApp(
    serial: string | undefined,
    packageName: string,
    activity?: string,
    signal?: AbortSignal,
  ): Promise<{ serial: string; packageName: string; activity: string | null; output: string }>;
  currentApp(
    serial: string | undefined,
    signal?: AbortSignal,
  ): Promise<{ serial: string; packageName: string; activity: string; component: string; raw: string }>;
  collectLogcat(
    serial: string | undefined,
    lines: number,
    signal?: AbortSignal,
  ): Promise<{ serial: string; path: string; bytes: number; lineCount: number }>;
  collectPerformanceSnapshot(
    serial: string | undefined,
    packageName: string,
    signal?: AbortSignal,
  ): Promise<PerformanceSnapshot>;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function parseDevicesOutput(output: string): DeviceInfo[] {
  const devices: DeviceInfo[] = [];

  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('List of devices') || trimmed.startsWith('*')) continue;

    const match = /^(\S+)\s+(\S+)(?:\s+(.*))?$/.exec(trimmed);
    if (!match) continue;

    const serial = match[1];
    const state = match[2];
    if (!serial || !state) continue;

    const attrs: Record<string, string> = {};
    for (const attr of (match[3] ?? '').matchAll(/([a-zA-Z0-9_]+):(\S+)/g)) {
      if (attr[1] && attr[2]) attrs[attr[1]] = attr[2];
    }

    const connection: DeviceInfo['connection'] = serial.includes(':')
      ? 'wifi'
      : serial.startsWith('emulator-')
        ? 'emulator'
        : 'usb';

    devices.push({
      serial,
      state,
      product: attrs.product,
      model: attrs.model,
      device: attrs.device,
      transportId: attrs.transport_id,
      connection,
    });
  }

  return devices;
}

export function parseMdnsServices(output: string): Array<{ name: string; service: string; address: string }> {
  const services: Array<{ name: string; service: string; address: string }> = [];

  for (const line of output.split(/\r?\n/)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length >= 3 && cols[1]?.startsWith('_adb') && /:\d+$/.test(cols[2] ?? '')) {
      services.push({
        name: cols[0] as string,
        service: cols[1] as string,
        address: cols[2] as string,
      });
    }
  }

  return services;
}

export function parseWmSize(output: string): ScreenSize {
  const physicalMatch = /Physical size:\s*(\d+)x(\d+)/.exec(output);
  const overrideMatch = /Override size:\s*(\d+)x(\d+)/.exec(output);
  if (!physicalMatch) {
    throw new AdbError('INVALID_WM_SIZE', 'Could not parse screen size from adb output.', output);
  }

  const physical = `${physicalMatch[1]}x${physicalMatch[2]}`;
  const override = overrideMatch ? `${overrideMatch[1]}x${overrideMatch[2]}` : undefined;
  return {
    physical,
    ...(override ? { override } : {}),
    width: overrideMatch ? Number(overrideMatch[1]) : Number(physicalMatch[1]),
    height: overrideMatch ? Number(overrideMatch[2]) : Number(physicalMatch[2]),
  };
}

export function parseWmDensity(output: string): number | null {
  const overrideMatch = /Override density:\s*(\d+)/.exec(output);
  if (overrideMatch?.[1]) return Number(overrideMatch[1]);
  const physicalMatch = /Physical density:\s*(\d+)/.exec(output);
  if (physicalMatch?.[1]) return Number(physicalMatch[1]);
  return null;
}

export function parsePngDimensions(buffer: Buffer): { width: number; height: number } | null {
  if (buffer.length < 24 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

export function parseMemInfo(output: string): Pick<PerformanceSnapshot, 'pssKb' | 'rssKb' | 'swapPssKb'> {
  const match = /TOTAL PSS:\s*(\d+)\s+TOTAL RSS:\s*(\d+)\s+TOTAL SWAP PSS:\s*(\d+)/.exec(output);
  if (!match?.[1] || !match[2] || !match[3]) return {};
  return {
    pssKb: Number(match[1]),
    rssKb: Number(match[2]),
    swapPssKb: Number(match[3]),
  };
}

function firstNumber(output: string, pattern: RegExp): number | undefined {
  const match = pattern.exec(output);
  if (!match?.[1]) return undefined;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : undefined;
}

export function parseGfxInfo(output: string): Pick<
  PerformanceSnapshot,
  | 'totalFrames'
  | 'jankyFrames'
  | 'jankyPercent'
  | 'frameP50Ms'
  | 'frameP90Ms'
  | 'frameP95Ms'
  | 'frameP99Ms'
  | 'gpuP50Ms'
  | 'gpuP90Ms'
  | 'gpuP95Ms'
  | 'gpuP99Ms'
> {
  const totalFrames = firstNumber(output, /Total frames rendered:\s*(\d+)/);
  const jankyFrames = firstNumber(output, /Janky frames:\s*(\d+)/);
  const jankyPercent = firstNumber(output, /Janky frames:\s*\d+\s*\(([\d.]+)%\)/);
  const frameP50Ms = firstNumber(output, /50th percentile:\s*(\d+)ms/);
  const frameP90Ms = firstNumber(output, /90th percentile:\s*(\d+)ms/);
  const frameP95Ms = firstNumber(output, /95th percentile:\s*(\d+)ms/);
  const frameP99Ms = firstNumber(output, /99th percentile:\s*(\d+)ms/);
  const gpuP50Ms = firstNumber(output, /50th gpu percentile:\s*(\d+)ms/);
  const gpuP90Ms = firstNumber(output, /90th gpu percentile:\s*(\d+)ms/);
  const gpuP95Ms = firstNumber(output, /95th gpu percentile:\s*(\d+)ms/);
  const gpuP99Ms = firstNumber(output, /99th gpu percentile:\s*(\d+)ms/);

  return {
    ...(totalFrames !== undefined ? { totalFrames } : {}),
    ...(jankyFrames !== undefined ? { jankyFrames } : {}),
    ...(jankyPercent !== undefined ? { jankyPercent } : {}),
    ...(frameP50Ms !== undefined ? { frameP50Ms } : {}),
    ...(frameP90Ms !== undefined ? { frameP90Ms } : {}),
    ...(frameP95Ms !== undefined ? { frameP95Ms } : {}),
    ...(frameP99Ms !== undefined ? { frameP99Ms } : {}),
    ...(gpuP50Ms !== undefined ? { gpuP50Ms } : {}),
    ...(gpuP90Ms !== undefined ? { gpuP90Ms } : {}),
    ...(gpuP95Ms !== undefined ? { gpuP95Ms } : {}),
    ...(gpuP99Ms !== undefined ? { gpuP99Ms } : {}),
  };
}

export function parseCpuInfoForPackage(output: string, packageName: string): number | undefined {
  let total = 0;
  let found = false;
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*([\d.]+)%\s+\d+\/([^\s:]+)/.exec(line);
    if (!match?.[1] || !match[2]) continue;
    const processName = match[2];
    if (processName === packageName || processName.startsWith(`${packageName}:`)) {
      total += Number(match[1]);
      found = true;
    }
  }
  return found ? Number(total.toFixed(2)) : undefined;
}

function averageHashForRegion(
  png: PNG,
  region: { x: number; y: number; width: number; height: number },
): string {
  const grid = 16;
  const values: number[] = [];
  for (let row = 0; row < grid; row += 1) {
    const y0 = region.y + Math.floor((row * region.height) / grid);
    const y1 = Math.max(y0 + 1, region.y + Math.floor(((row + 1) * region.height) / grid));
    for (let column = 0; column < grid; column += 1) {
      const x0 = region.x + Math.floor((column * region.width) / grid);
      const x1 = Math.max(x0 + 1, region.x + Math.floor(((column + 1) * region.width) / grid));
      const stepX = Math.max(1, Math.floor((x1 - x0) / 4));
      const stepY = Math.max(1, Math.floor((y1 - y0) / 4));
      let sum = 0;
      let count = 0;
      for (let y = y0; y < y1 && y < png.height; y += stepY) {
        for (let x = x0; x < x1 && x < png.width; x += stepX) {
          const offset = (y * png.width + x) * 4;
          const red = png.data[offset] ?? 0;
          const green = png.data[offset + 1] ?? 0;
          const blue = png.data[offset + 2] ?? 0;
          sum += 0.299 * red + 0.587 * green + 0.114 * blue;
          count += 1;
        }
      }
      values.push(count > 0 ? sum / count : 0);
    }
  }
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  let hex = '';
  let byte = 0;
  let bits = 0;
  for (const value of values) {
    byte = (byte << 1) | (value >= average ? 1 : 0);
    bits += 1;
    if (bits === 8) {
      hex += byte.toString(16).padStart(2, '0');
      byte = 0;
      bits = 0;
    }
  }
  return hex;
}

export function hammingDistanceHex(leftHex: string, rightHex: string): number {
  const left = Buffer.from(leftHex, 'hex');
  const right = Buffer.from(rightHex, 'hex');
  if (left.length === 0 || left.length !== right.length) return 256;
  let distance = 0;
  for (let index = 0; index < left.length; index += 1) {
    let value = (left[index] ?? 0) ^ (right[index] ?? 0);
    while (value > 0) {
      distance += value & 1;
      value >>= 1;
    }
  }
  return distance;
}

export function computeScreenshotHashes(
  data: Buffer,
  bounds?: { left: number; top: number; right: number; bottom: number },
): { width: number; height: number; screenHash: string; regionHash?: string } {
  const png = PNG.sync.read(data);
  const screenHash = averageHashForRegion(png, { x: 0, y: 0, width: png.width, height: png.height });
  let regionHash: string | undefined;
  if (bounds) {
    const paddingX = Math.max(8, Math.round((bounds.right - bounds.left) * 0.2));
    const paddingY = Math.max(8, Math.round((bounds.bottom - bounds.top) * 0.2));
    const x0 = Math.max(0, Math.min(png.width - 1, bounds.left - paddingX));
    const y0 = Math.max(0, Math.min(png.height - 1, bounds.top - paddingY));
    const x1 = Math.max(x0 + 1, Math.min(png.width, bounds.right + paddingX));
    const y1 = Math.max(y0 + 1, Math.min(png.height, bounds.bottom + paddingY));
    regionHash = averageHashForRegion(png, { x: x0, y: y0, width: x1 - x0, height: y1 - y0 });
  }
  return {
    width: png.width,
    height: png.height,
    screenHash,
    ...(regionHash ? { regionHash } : {}),
  };
}

export function parseCurrentAppFromActivityDump(
  output: string,
): { packageName: string; activity: string; component: string; raw: string } | null {
  const lines = output.split(/\r?\n/);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index] ?? '';
    if (!/(?:mResumedActivity|ResumedActivity|topResumedActivity)/.test(line)) continue;

    const match = line.match(/(?:mResumedActivity|ResumedActivity|topResumedActivity):\s+ActivityRecord\{.*?\s+u\d+\s+([^\s/]+)\/([^\s}]+)/);
    if (match?.[1] && match[2]) {
      const activity = match[2].startsWith('.') ? match[2] : match[2];
      return {
        packageName: match[1],
        activity,
        component: `${match[1]}/${match[2]}`,
        raw: line.trim(),
      };
    }
  }
  return null;
}

export function parseCurrentAppFromWindowDump(
  output: string,
): { packageName: string; activity: string; component: string; raw: string } | null {
  for (const line of output.split(/\r?\n/)) {
    if (!line.includes('mCurrentFocus')) continue;
    const match = line.match(/mCurrentFocus=Window\{.*?\s+u\d+\s+([^\s/]+)\/([^\s}]+)/);
    if (match?.[1] && match[2]) {
      return {
        packageName: match[1],
        activity: match[2],
        component: `${match[1]}/${match[2]}`,
        raw: line.trim(),
      };
    }
  }
  return null;
}

const KEY_EVENTS: Record<string, string> = {
  HOME: 'KEYCODE_HOME',
  BACK: 'KEYCODE_BACK',
  ENTER: 'KEYCODE_ENTER',
  DEL: 'KEYCODE_DEL',
  BACKSPACE: 'KEYCODE_DEL',
  TAB: 'KEYCODE_TAB',
  ESCAPE: 'KEYCODE_ESCAPE',
  POWER: 'KEYCODE_POWER',
  WAKEUP: 'KEYCODE_WAKEUP',
  SLEEP: 'KEYCODE_SLEEP',
  VOLUME_UP: 'KEYCODE_VOLUME_UP',
  VOLUME_DOWN: 'KEYCODE_VOLUME_DOWN',
  APP_SWITCH: 'KEYCODE_APP_SWITCH',
  SEARCH: 'KEYCODE_SEARCH',
  DPAD_UP: 'KEYCODE_DPAD_UP',
  DPAD_DOWN: 'KEYCODE_DPAD_DOWN',
  DPAD_LEFT: 'KEYCODE_DPAD_LEFT',
  DPAD_RIGHT: 'KEYCODE_DPAD_RIGHT',
  DPAD_CENTER: 'KEYCODE_DPAD_CENTER',
};

function createAbortError(): Error {
  const error = new Error('The operation was aborted.');
  error.name = 'AbortError';
  return error;
}

function textOf(buffer: Buffer): string {
  return buffer.toString('utf8');
}

function errorText(result: AdbExecResult): string {
  return [textOf(result.stderr), textOf(result.stdout)].filter(Boolean).join('\n').trim();
}

function safeSerial(serial: string): string {
  return serial.replace(/[^a-zA-Z0-9._-]/g, '_');
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export class AdbClient implements PhoneAdbApi {
  private readonly tmpDir: string;
  private tapCache?: Map<string, TapTextCacheEntry>;
  private tapCacheLoaded = false;
  private ocrFallback?: TapTextFallback;

  constructor(private readonly config: ResolvedPhoneConfig) {
    this.tmpDir = path.join(config.dataDir, 'tmp');
    mkdirSync(this.tmpDir, { recursive: true });
  }

  private async run(
    args: string[],
    signal?: AbortSignal,
    options: { timeoutMs?: number; maxOutputBytes?: number } = {},
  ): Promise<AdbExecResult> {
    if (signal?.aborted) throw createAbortError();

    const timeoutMs = options.timeoutMs ?? this.config.commandTimeoutMs;
    const maxOutputBytes = options.maxOutputBytes ?? 32 * 1024 * 1024;

    return await new Promise<AdbExecResult>((resolve, reject) => {
      let child;
      try {
        child = spawn(this.config.adbPath, args, {
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
          env: {
            ...process.env,
            TMP: this.tmpDir,
            TEMP: this.tmpDir,
            TMPDIR: this.tmpDir,
          },
        });
      } catch (error) {
        reject(new AdbError('ADB_SPAWN_FAILED', `Failed to start ADB: ${(error as Error).message}`));
        return;
      }

      let settled = false;
      let outputBytes = 0;
      const stdout: Buffer[] = [];
      const stderr: Buffer[] = [];

      const cleanup = () => {
        clearTimeout(timeout);
        signal?.removeEventListener('abort', onAbort);
      };

      const finishReject = (error: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      };

      const finishResolve = (exitCode: number) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({ stdout: Buffer.concat(stdout), stderr: Buffer.concat(stderr), exitCode });
      };

      const onAbort = () => {
        child.kill();
        finishReject(createAbortError());
      };

      const timeout = setTimeout(() => {
        child.kill();
        finishReject(new AdbError('ADB_TIMEOUT', `ADB command timed out after ${timeoutMs}ms.`, args.join(' ')));
      }, timeoutMs);

      child.stdout?.on('data', (chunk: Buffer) => {
        outputBytes += chunk.length;
        if (outputBytes > maxOutputBytes) {
          child.kill();
          finishReject(new AdbError('ADB_OUTPUT_TOO_LARGE', `ADB output exceeded ${maxOutputBytes} bytes.`));
          return;
        }
        stdout.push(chunk);
      });

      child.stderr?.on('data', (chunk: Buffer) => {
        outputBytes += chunk.length;
        if (outputBytes > maxOutputBytes) {
          child.kill();
          finishReject(new AdbError('ADB_OUTPUT_TOO_LARGE', `ADB output exceeded ${maxOutputBytes} bytes.`));
          return;
        }
        stderr.push(chunk);
      });

      signal?.addEventListener('abort', onAbort, { once: true });

      child.on('error', (error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') {
          finishReject(
            new AdbError(
              'ADB_NOT_FOUND',
              `ADB executable not found: ${this.config.adbPath}. Configure adbPath or install Android Platform Tools.`,
            ),
          );
          return;
        }
        finishReject(new AdbError('ADB_SPAWN_FAILED', `Failed to start ADB: ${error.message}`));
      });

      child.on('close', (code) => {
        finishResolve(code ?? -1);
      });
    });
  }

  private async runChecked(
    args: string[],
    signal?: AbortSignal,
    options?: { timeoutMs?: number; maxOutputBytes?: number },
  ): Promise<AdbExecResult> {
    const result = await this.run(args, signal, options);
    if (result.exitCode !== 0) {
      throw new AdbError(
        'ADB_COMMAND_FAILED',
        `ADB command failed (exit ${result.exitCode}): adb ${args.join(' ')}`,
        errorText(result),
      );
    }
    return result;
  }

  private async shell(serial: string, args: string[], signal?: AbortSignal): Promise<string> {
    const result = await this.runChecked(['-s', serial, 'shell', ...args], signal);
    return textOf(result.stdout).trim();
  }

  private async saveEvidence(serial: string, prefix: string, extension: string, data: Buffer | string): Promise<string> {
    const now = new Date();
    const date = now.toISOString().slice(0, 10);
    const stamp = now.toISOString().replace(/[:.]/g, '-');
    const dir = path.join(this.config.dataDir, 'evidence', date, safeSerial(serial));
    await mkdir(dir, { recursive: true });
    const filePath = path.join(dir, `${prefix}-${stamp}-${randomUUID().slice(0, 8)}.${extension}`);
    await writeFile(filePath, data);
    return filePath;
  }

  setOcrFallback(fallback: TapTextFallback | undefined): void {
    this.ocrFallback = fallback;
  }

  private async tapUsingOcrFallback(
    serial: string,
    text: string,
    exact: boolean,
    index: number,
    signal?: AbortSignal,
  ): Promise<TapTextResult | undefined> {
    if (!this.ocrFallback) return undefined;
    try {
      const match = await this.ocrFallback(serial, text, { exact, index }, signal);
      if (!match) return undefined;
      const tapped = await this.tap(serial, match.x, match.y, signal);
      return {
        ok: true,
        serial,
        text,
        matchedCount: match.matchedCount,
        tapped: {
          x: tapped.x,
          y: tapped.y,
          matchedBy: 'text',
          resourceId: 'ocr',
          className: 'ocr',
          bounds: match.bounds,
        },
        fallback: {
          strategy: 'ocr',
          lineText: match.lineText,
          matchedCount: match.matchedCount,
          ...(match.screenshotPath ? { screenshotPath: match.screenshotPath } : {}),
          ...(match.ocrEngine ? { engine: match.ocrEngine } : {}),
          ...(match.ocrLanguage ? { language: match.ocrLanguage } : {}),
        },
      };
    } catch {
      return undefined;
    }
  }

  private tapCachePath(): string {
    return path.join(this.config.dataDir, 'operation-cache.json');
  }

  private async loadTapCache(): Promise<Map<string, TapTextCacheEntry>> {
    if (this.tapCache && this.tapCacheLoaded) return this.tapCache;
    const entries = new Map<string, TapTextCacheEntry>();
    try {
      const raw = JSON.parse(await readFile(this.tapCachePath(), 'utf8')) as unknown;
      if (Array.isArray(raw)) {
        for (const item of raw) {
          if (
            item
            && typeof item === 'object'
            && typeof (item as TapTextCacheEntry).key === 'string'
            && typeof (item as TapTextCacheEntry).screenHash === 'string'
            && typeof (item as TapTextCacheEntry).regionHash === 'string'
          ) {
            entries.set((item as TapTextCacheEntry).key, item as TapTextCacheEntry);
          }
        }
      }
    } catch {
      // Missing or malformed cache files are treated as a cold cache.
    }
    this.tapCache = entries;
    this.tapCacheLoaded = true;
    return entries;
  }

  private async saveTapCache(): Promise<void> {
    if (!this.tapCache) return;
    const now = Date.now();
    const ttl = this.config.tapTextCacheTtlMs;
    const fresh = [...this.tapCache.values()].filter((entry) => {
      const captured = Date.parse(entry.capturedAt);
      return Number.isFinite(captured) && now - captured <= ttl;
    });
    this.tapCache = new Map(fresh.map((entry) => [entry.key, entry]));
    try {
      await mkdir(this.config.dataDir, { recursive: true });
      await writeFile(this.tapCachePath(), JSON.stringify(fresh, null, 2), 'utf8');
    } catch {
      // A cache write failure must never make the phone action fail.
    }
  }

  private async capturePng(
    serial: string,
    signal?: AbortSignal,
  ): Promise<{ data: Buffer; width: number; height: number }> {
    const result = await this.run(['-s', serial, 'exec-out', 'screencap', '-p'], signal, {
      timeoutMs: Math.max(this.config.commandTimeoutMs, 30000),
    });
    if (result.exitCode !== 0) {
      throw new AdbError('SCREENSHOT_FAILED', 'Failed to capture Android screenshot.', errorText(result));
    }
    const data = result.stdout;
    const dimensions = parsePngDimensions(data);
    if (!dimensions) {
      throw new AdbError('SCREENSHOT_INVALID', 'ADB returned data that is not a valid PNG screenshot.', errorText(result));
    }
    return { data, width: dimensions.width, height: dimensions.height };
  }

  private async captureScreenHashes(
    serial: string,
    bounds: { left: number; top: number; right: number; bottom: number },
    signal?: AbortSignal,
  ): Promise<{ width: number; height: number; screenHash: string; regionHash?: string }> {
    const png = await this.capturePng(serial, signal);
    return computeScreenshotHashes(png.data, bounds);
  }

  async listDevices(signal?: AbortSignal): Promise<DeviceInfo[]> {
    const result = await this.run(['devices', '-l'], signal);
    if (result.exitCode !== 0) {
      throw new AdbError('ADB_LIST_DEVICES_FAILED', 'Failed to list Android devices.', errorText(result));
    }
    return parseDevicesOutput(textOf(result.stdout));
  }

  async mdnsServices(signal?: AbortSignal): Promise<Array<{ name: string; service: string; address: string }>> {
    const result = await this.run(['mdns', 'services'], signal);
    if (result.exitCode !== 0) {
      throw new AdbError('ADB_MDNS_FAILED', 'Failed to discover ADB mDNS services.', errorText(result));
    }
    return parseMdnsServices(`${textOf(result.stdout)}\n${textOf(result.stderr)}`);
  }

  async resolveSerial(serial: string | undefined, signal?: AbortSignal): Promise<string> {
    const requested = serial?.trim();
    if (requested) return requested;
    if (this.config.defaultDevice) return this.config.defaultDevice;

    const devices = (await this.listDevices(signal)).filter((device) => device.state === 'device');
    if (devices.length === 1) return devices[0]!.serial;
    if (devices.length === 0) {
      throw new AdbError('NO_DEVICE', 'No connected Android device was found. Connect a device or set defaultDevice.');
    }
    throw new AdbError(
      'MULTIPLE_DEVICES',
      `Multiple Android devices are connected: ${devices.map((device) => device.serial).join(', ')}.`,
    );
  }

  async healthCheck(signal?: AbortSignal): Promise<HealthCheckResult> {
    const warnings: string[] = [];
    let adbVersion: string | undefined;

    try {
      const version = await this.runChecked(['version'], signal);
      const lines = textOf(version.stdout).split(/\r?\n/).filter(Boolean);
      adbVersion = lines.find((line) => line.startsWith('Version ')) ?? lines[0];
    } catch (error) {
      if (isAbortError(error)) throw error;
      return {
        ok: false,
        adbPath: this.config.adbPath,
        deviceCount: 0,
        devices: [],
        warnings,
        error: toToolError(error),
      };
    }

    try {
      const started = await this.run(['start-server'], signal);
      if (started.exitCode !== 0) {
        warnings.push(`ADB server start returned exit code ${started.exitCode}: ${truncate(errorText(started), 500)}`);
      }
    } catch (error) {
      if (isAbortError(error)) throw error;
      warnings.push(`ADB server start failed: ${toToolError(error).message}`);
    }

    let devices: DeviceInfo[] = [];
    try {
      devices = await this.listDevices(signal);
    } catch (error) {
      if (isAbortError(error)) throw error;
      return {
        ok: false,
        adbPath: this.config.adbPath,
        ...(adbVersion ? { adbVersion } : {}),
        deviceCount: 0,
        devices: [],
        warnings,
        error: toToolError(error),
      };
    }

    if (devices.length === 0) warnings.push('No Android device is currently connected.');

    return {
      ok: true,
      adbPath: this.config.adbPath,
      ...(adbVersion ? { adbVersion } : {}),
      deviceCount: devices.length,
      devices,
      warnings,
    };
  }

  async connect(address: string, signal?: AbortSignal): Promise<ConnectResult> {
    const result = await this.run(['connect', address], signal);
    const message = errorText(result);
    const succeeded = /(?:connected to|already connected to)\s+\S+/i.test(message) && !/failed to connect|cannot connect|unable to connect/i.test(message);

    if (!succeeded) {
      return {
        ok: false,
        address,
        message,
        devices: await this.listDevices(signal).catch(() => []),
        error: {
          code: result.exitCode === 0 ? 'CONNECT_FAILED' : 'ADB_CONNECT_FAILED',
          message: 'ADB could not connect to the requested wireless debugging endpoint.',
          details: truncate(message) || undefined,
        },
      };
    }

    return {
      ok: true,
      address,
      message,
      devices: await this.listDevices(signal).catch(() => []),
    };
  }

  async pairDevice(
    address: string,
    code: string,
    signal?: AbortSignal,
  ): Promise<{ ok: boolean; address: string; message: string; error?: ToolError }> {
    const result = await this.run(['pair', address, code], signal);
    const message = errorText(result);
    if (result.exitCode !== 0 || !/Successfully paired/i.test(message)) {
      return {
        ok: false,
        address,
        message,
        error: {
          code: 'ADB_PAIR_FAILED',
          message: 'ADB could not pair with the Android device. Check the pairing address and six-digit code.',
          details: truncate(message, 2000),
        },
      };
    }
    return { ok: true, address, message };
  }

  async disconnect(
    address: string | undefined,
    signal?: AbortSignal,
  ): Promise<{ ok: boolean; address: string; message: string; error?: ToolError }> {
    const target = address?.trim() || (await this.resolveSerial(undefined, signal));
    const result = await this.run(['disconnect', target], signal);
    const message = errorText(result);
    if (result.exitCode !== 0 || /error:/i.test(message)) {
      return {
        ok: false,
        address: target,
        message,
        error: {
          code: 'DISCONNECT_FAILED',
          message: 'ADB could not disconnect the requested endpoint.',
          details: truncate(message) || undefined,
        },
      };
    }
    return { ok: true, address: target, message };
  }

  async getDeviceInfo(serial: string | undefined, signal?: AbortSignal): Promise<DeviceDetails> {
    const resolved = await this.resolveSerial(serial, signal);
    const prop = async (name: string) => await this.shell(resolved, ['getprop', name], signal);
    const [manufacturer, model, brand, device, androidVersion, sdk, buildId, sizeOutput, densityOutput] = await Promise.all([
      prop('ro.product.manufacturer'),
      prop('ro.product.model'),
      prop('ro.product.brand'),
      prop('ro.product.device'),
      prop('ro.build.version.release'),
      prop('ro.build.version.sdk'),
      prop('ro.build.version.incremental'),
      this.shell(resolved, ['wm', 'size'], signal),
      this.shell(resolved, ['wm', 'density'], signal),
    ]);

    return {
      serial: resolved,
      manufacturer,
      model,
      brand,
      device,
      androidVersion,
      sdk,
      buildId,
      screen: parseWmSize(sizeOutput),
      density: parseWmDensity(densityOutput),
    };
  }

  async screenshot(serial: string | undefined, signal?: AbortSignal): Promise<ScreenshotResult> {
    const resolved = await this.resolveSerial(serial, signal);
    const png = await this.capturePng(resolved, signal);
    const filePath = await this.saveEvidence(resolved, 'screenshot', 'png', png.data);
    return {
      serial: resolved,
      path: filePath,
      width: png.width,
      height: png.height,
      bytes: png.data.length,
      capturedAt: new Date().toISOString(),
    };
  }

  async dumpUi(serial: string | undefined, signal?: AbortSignal): Promise<UiDumpResult> {
    const resolved = await this.resolveSerial(serial, signal);
    const devicePath = `/sdcard/ai_phone_qa_ui_${randomUUID().slice(0, 8)}.xml`;

    const dumpResult = await this.run(
      ['-s', resolved, 'shell', 'uiautomator', 'dump', devicePath],
      signal,
      { timeoutMs: Math.max(this.config.commandTimeoutMs, 30000) },
    );
    const dumpOutput = errorText(dumpResult);
    if (dumpResult.exitCode !== 0 || /^ERROR:/im.test(textOf(dumpResult.stdout)) || !/dumped to|UI hierchary/i.test(dumpOutput)) {
      throw new AdbError('UI_DUMP_FAILED', 'Android uiautomator could not dump the current UI hierarchy.', dumpOutput);
    }

    const xmlResult = await this.run(['-s', resolved, 'exec-out', 'cat', devicePath], signal);
    if (xmlResult.exitCode !== 0) {
      throw new AdbError('UI_DUMP_READ_FAILED', 'Failed to read the UI hierarchy from the device.', errorText(xmlResult));
    }

    const xml = textOf(xmlResult.stdout);
    if (!xml.includes('<hierarchy')) {
      throw new AdbError('UI_DUMP_INVALID', 'The UI dump did not contain a valid hierarchy.', truncate(xml, 1000));
    }

    await this.run(['-s', resolved, 'shell', 'rm', '-f', devicePath], signal, { timeoutMs: 5000 }).catch(() => undefined);

    const filePath = await this.saveEvidence(resolved, 'ui', 'xml', xml);
    const nodes = parseUiNodes(xml);
    const useful = filterUsefulNodes(nodes);
    return {
      serial: resolved,
      xmlPath: filePath,
      xmlBytes: Buffer.byteLength(xml, 'utf8'),
      elementCount: nodes.length,
      nodes,
      elements: useful.nodes,
      truncated: useful.truncated,
    };
  }

  async tap(
    serial: string | undefined,
    x: number,
    y: number,
    signal?: AbortSignal,
  ): Promise<{ serial: string; x: number; y: number }> {
    const resolved = await this.resolveSerial(serial, signal);
    await this.runChecked(['-s', resolved, 'shell', 'input', 'tap', String(x), String(y)], signal);
    return { serial: resolved, x, y };
  }

  async tapText(
    serial: string | undefined,
    text: string,
    options: { exact?: boolean; index?: number } = {},
    signal?: AbortSignal,
  ): Promise<TapTextResult> {
    const resolved = await this.resolveSerial(serial, signal);
    const exact = options.exact ?? false;
    const index = options.index ?? 0;
    const cacheEnabled = this.config.tapTextCache;
    const cacheKey = JSON.stringify([resolved, text, exact, index]);
    let cachedEntry: TapTextCacheEntry | undefined;

    if (cacheEnabled) {
      const cache = await this.loadTapCache();
      const cached = cache.get(cacheKey);
      if (cached) {
        const ageMs = Date.now() - Date.parse(cached.capturedAt);
        if (!Number.isFinite(ageMs) || ageMs > this.config.tapTextCacheTtlMs) {
          cache.delete(cacheKey);
        } else if (cached.serial === resolved) {
          cachedEntry = cached;
          try {
            const app = await this.currentApp(resolved, signal);
            const hashes = await this.captureScreenHashes(resolved, cached.target.bounds, signal);
            if (
              app.packageName === cached.packageName
              && app.activity === cached.activity
              && hashes.width === cached.screenWidth
              && hashes.height === cached.screenHeight
              && hashes.regionHash
            ) {
              const screenDistance = hammingDistanceHex(hashes.screenHash, cached.screenHash);
              const regionDistance = hammingDistanceHex(hashes.regionHash, cached.regionHash);
              if (screenDistance <= 16 && regionDistance <= 8) {
                const tapped = await this.tap(resolved, cached.target.x, cached.target.y, signal);
                return {
                  ok: true,
                  serial: resolved,
                  text,
                  matchedCount: 1,
                  tapped: {
                    x: tapped.x,
                    y: tapped.y,
                    matchedBy: cached.target.matchedBy,
                    resourceId: cached.target.resourceId,
                    className: cached.target.className,
                    bounds: cached.target.bounds,
                  },
                  cache: {
                    hit: true,
                    score: screenDistance + regionDistance,
                    ageMs,
                  },
                };
              }
            }
          } catch {
            // Cache validation is an optimization; fall through to a real UI dump.
          }
        }
      }
    }

    let dump: UiDumpResult;
    try {
      dump = await this.dumpUi(resolved, signal);
    } catch (error) {
      const fallback = await this.tapUsingOcrFallback(resolved, text, exact, index, signal);
      if (fallback) return fallback;
      throw error;
    }
    const matches = findTextMatches(dump.nodes, text, exact);

    if (matches.length === 0) {
      if (cacheEnabled && cachedEntry?.target.resourceId) {
        const healed = dump.nodes.filter(
          (node) => node.resourceId === cachedEntry?.target.resourceId
            && node.className === cachedEntry?.target.className
            && node.center
            && node.bounds,
        );
        const node = healed[0];
        if (healed.length === 1 && node?.center && node.bounds) {
          const tapped = await this.tap(dump.serial, node.center.x, node.center.y, signal);
          return {
            ok: true,
            serial: dump.serial,
            text,
            xmlPath: dump.xmlPath,
            matchedCount: 0,
            tapped: {
              x: tapped.x,
              y: tapped.y,
              matchedBy: cachedEntry.target.matchedBy,
              resourceId: node.resourceId,
              className: node.className,
              bounds: node.bounds,
            },
            selfHeal: {
              strategy: 'cached-resource-id',
              resourceId: node.resourceId,
              className: node.className,
            },
          };
        }
      }
      const fallback = await this.tapUsingOcrFallback(dump.serial, text, exact, index, signal);
      if (fallback) return fallback;
      return {
        ok: false,
        serial: dump.serial,
        text,
        xmlPath: dump.xmlPath,
        matchedCount: 0,
        error: {
          code: 'TEXT_NOT_FOUND',
          message: `No visible element with text or content-description containing "${text}" was found.`,
        },
      };
    }

    const chosen = matches[index];
    if (!chosen?.node.center || !chosen.node.bounds) {
      const fallback = await this.tapUsingOcrFallback(dump.serial, text, exact, index, signal);
      if (fallback) return fallback;
      return {
        ok: false,
        serial: dump.serial,
        text,
        xmlPath: dump.xmlPath,
        matchedCount: matches.length,
        error: {
          code: 'TEXT_INDEX_OUT_OF_RANGE',
          message: `Only ${matches.length} matching element(s) were found; index ${index} is out of range.`,
        },
      };
    }

    let cachePrep:
      | {
          packageName: string;
          activity: string;
          screenWidth: number;
          screenHeight: number;
          screenHash: string;
          regionHash: string;
        }
      | undefined;
    if (cacheEnabled) {
      try {
        const app = await this.currentApp(resolved, signal);
        const hashes = await this.captureScreenHashes(resolved, chosen.node.bounds, signal);
        if (hashes.regionHash) {
          cachePrep = {
            packageName: app.packageName,
            activity: app.activity,
            screenWidth: hashes.width,
            screenHeight: hashes.height,
            screenHash: hashes.screenHash,
            regionHash: hashes.regionHash,
          };
        }
      } catch {
        // Never block a tap because cache preparation failed.
      }
    }

    const tapped = await this.tap(
      dump.serial,
      chosen.node.center.x,
      chosen.node.center.y,
      signal,
    );

    if (cacheEnabled && cachePrep) {
      await this.loadTapCache();
      this.tapCache?.set(cacheKey, {
        key: cacheKey,
        serial: resolved,
        text,
        exact,
        index,
        packageName: cachePrep.packageName,
        activity: cachePrep.activity,
        target: {
          x: tapped.x,
          y: tapped.y,
          matchedBy: chosen.matchedBy,
          resourceId: chosen.node.resourceId,
          className: chosen.node.className,
          bounds: chosen.node.bounds,
        },
        screenWidth: cachePrep.screenWidth,
        screenHeight: cachePrep.screenHeight,
        screenHash: cachePrep.screenHash,
        regionHash: cachePrep.regionHash,
        capturedAt: new Date().toISOString(),
      });
      await this.saveTapCache();
    }

    return {
      ok: true,
      serial: dump.serial,
      text,
      xmlPath: dump.xmlPath,
      matchedCount: matches.length,
      tapped: {
        x: tapped.x,
        y: tapped.y,
        matchedBy: chosen.matchedBy,
        resourceId: chosen.node.resourceId,
        className: chosen.node.className,
        bounds: chosen.node.bounds,
      },
      cache: { hit: false },
    };
  }

  async swipe(
    serial: string | undefined,
    options: { x1: number; y1: number; x2: number; y2: number; durationMs?: number },
    signal?: AbortSignal,
  ): Promise<{ serial: string; x1: number; y1: number; x2: number; y2: number; durationMs: number }> {
    const resolved = await this.resolveSerial(serial, signal);
    const durationMs = options.durationMs ?? 300;
    await this.runChecked(
      [
        '-s',
        resolved,
        'shell',
        'input',
        'swipe',
        String(options.x1),
        String(options.y1),
        String(options.x2),
        String(options.y2),
        String(durationMs),
      ],
      signal,
    );
    return { serial: resolved, ...options, durationMs };
  }

  async inputText(serial: string | undefined, text: string, signal?: AbortSignal): Promise<InputTextResult> {
    const resolved = await this.resolveSerial(serial, signal);

    if (text.length === 0) {
      throw new AdbError('EMPTY_TEXT', 'Text must not be empty.');
    }
    if (/[\r\n\t]/.test(text)) {
      throw new AdbError('UNSUPPORTED_TEXT', 'Newline and tab characters are not supported by the basic input-text mode.');
    }

    if (/^[\x20-\x7E]+$/.test(text)) {
      const encoded = text.replace(/ /g, '%s');
      const command = `input text ${shellQuote(encoded)}`;
      await this.runChecked(['-s', resolved, 'shell', command], signal);
      return { serial: resolved, text, mode: 'input-text', characters: text.length };
    }

    if (this.config.allowUnicodeViaAdbKeyboard) {
      const ime = await this.shell(resolved, ['settings', 'get', 'secure', 'default_input_method'], signal);
      if (ime.includes(this.config.adbKeyboardPackage)) {
        const base64 = Buffer.from(text, 'utf8').toString('base64');
        const result = await this.run(
          ['-s', resolved, 'shell', 'am', 'broadcast', '-a', 'ADB_INPUT_B64', '--es', 'msg', base64],
          signal,
        );
        const output = errorText(result);
        if (result.exitCode === 0 && /Broadcast completed/i.test(output)) {
          return { serial: resolved, text, mode: 'adbkeyboard', characters: text.length };
        }
        throw new AdbError('ADB_KEYBOARD_INPUT_FAILED', 'ADBKeyboard broadcast failed.', output);
      }
    }

    throw new AdbError(
      'UNICODE_INPUT_UNSUPPORTED',
      'Basic ADB input text only supports printable ASCII. This plugin does not install or change the device input method. Use the current 9-key/full-pinyin IME directly for Chinese/Unicode text, or use ADBKeyboard only when it is already the active IME and allowUnicodeViaAdbKeyboard=true.',
    );
  }

  async keyEvent(
    serial: string | undefined,
    key: string,
    signal?: AbortSignal,
  ): Promise<{ serial: string; key: string; keyCode: string }> {
    const resolved = await this.resolveSerial(serial, signal);
    const normalized = key.trim().toUpperCase();
    const withoutPrefix = normalized.startsWith('KEYCODE_') ? normalized.slice('KEYCODE_'.length) : normalized;
    let keyCode = KEY_EVENTS[withoutPrefix];

    if (!keyCode && /^\d{1,3}$/.test(normalized)) {
      const numeric = Number(normalized);
      if (numeric >= 0 && numeric <= 300) keyCode = `KEYCODE_${numeric}`;
    }
    if (!keyCode) {
      throw new AdbError('UNSUPPORTED_KEY', `Unsupported key "${key}". Use a common key name or numeric Android keycode.`);
    }

    await this.runChecked(['-s', resolved, 'shell', 'input', 'keyevent', keyCode], signal);
    return { serial: resolved, key: normalized, keyCode };
  }

  async startApp(
    serial: string | undefined,
    packageName: string,
    activity?: string,
    signal?: AbortSignal,
  ): Promise<{ serial: string; packageName: string; activity: string | null; output: string }> {
    const resolved = await this.resolveSerial(serial, signal);
    const result = activity
      ? await this.run(['-s', resolved, 'shell', 'am', 'start', '-n', activity], signal)
      : await this.run(
          ['-s', resolved, 'shell', 'monkey', '-p', packageName, '-c', 'android.intent.category.LAUNCHER', '1'],
          signal,
        );

    const output = errorText(result);
    if (result.exitCode !== 0 || /No activities found|monkey aborted|Error:/i.test(output)) {
      throw new AdbError('APP_START_FAILED', `Failed to start ${packageName}.`, output);
    }

    return {
      serial: resolved,
      packageName,
      activity: activity ?? null,
      output: truncate(output, 2000),
    };
  }

  async currentApp(
    serial: string | undefined,
    signal?: AbortSignal,
  ): Promise<{ serial: string; packageName: string; activity: string; component: string; raw: string }> {
    const resolved = await this.resolveSerial(serial, signal);
    const activityOutput = await this.shell(resolved, ['dumpsys', 'activity', 'activities'], signal);
    let current = parseCurrentAppFromActivityDump(activityOutput);

    if (!current) {
      const windowOutput = await this.shell(resolved, ['dumpsys', 'window', 'windows'], signal);
      current = parseCurrentAppFromWindowDump(windowOutput);
    }

    if (!current) {
      throw new AdbError('CURRENT_APP_UNKNOWN', 'Could not determine the foreground app from dumpsys output.');
    }

    return { serial: resolved, ...current };
  }

  async collectLogcat(
    serial: string | undefined,
    lines: number,
    signal?: AbortSignal,
  ): Promise<{ serial: string; path: string; bytes: number; lineCount: number }> {
    const resolved = await this.resolveSerial(serial, signal);
    const result = await this.run(['-s', resolved, 'logcat', '-d', '-t', String(lines)], signal, {
      maxOutputBytes: 16 * 1024 * 1024,
    });
    if (result.exitCode !== 0) {
      throw new AdbError('LOGCAT_FAILED', 'Failed to collect Android logcat.', errorText(result));
    }

    const text = textOf(result.stdout);
    const pathOnHost = await this.saveEvidence(resolved, 'logcat', 'log', text);
    return {
      serial: resolved,
      path: pathOnHost,
      bytes: result.stdout.length,
      lineCount: text.length === 0 ? 0 : text.split(/\r?\n/).length,
    };
  }

  async collectPerformanceSnapshot(
    serial: string | undefined,
    packageName: string,
    signal?: AbortSignal,
  ): Promise<PerformanceSnapshot> {
    if (!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/.test(packageName)) {
      throw new AdbError('INVALID_PACKAGE_NAME', `Invalid Android package name: ${packageName}`);
    }
    const resolved = await this.resolveSerial(serial, signal);
    const [memOutput, gfxOutput, cpuOutput] = await Promise.all([
      this.shell(resolved, ['dumpsys', 'meminfo', packageName], signal),
      this.shell(resolved, ['dumpsys', 'gfxinfo', packageName], signal),
      this.shell(resolved, ['dumpsys', 'cpuinfo'], signal),
    ]);
    const memory = parseMemInfo(memOutput);
    const gfx = parseGfxInfo(gfxOutput);
    const cpuPercent = parseCpuInfoForPackage(cpuOutput, packageName);

    return {
      serial: resolved,
      packageName,
      capturedAt: new Date().toISOString(),
      ...memory,
      ...(cpuPercent !== undefined ? { cpuPercent } : {}),
      ...gfx,
    };
  }
}

export function assertNever(value: never): never {
  throw new Error(`Unexpected value: ${String(value)}`);
}
