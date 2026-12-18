import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PluginError } from './errors.js';

export interface IosWdaOptions {
  baseUrl: string;
  dataDir: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface IosWdaElement {
  ELEMENT?: string;
  'element-6066-11e4-a52e-4f735466cecf'?: string;
  label?: string;
  name?: string;
  value?: string;
}

export interface IosWdaTapResult {
  sessionId: string;
  matchedCount: number;
  index: number;
  label?: string;
}

export interface IosWdaScreenshotResult {
  path: string;
  bytes: number;
  capturedAt: string;
}

function wdaErrorText(error: unknown): string {
  if (!error || typeof error !== 'object') return String(error);
  const record = error as { message?: unknown; error?: unknown };
  return typeof record.message === 'string'
    ? record.message
    : typeof record.error === 'string'
      ? record.error
      : JSON.stringify(error);
}

function predicateForText(text: string, exact: boolean): string {
  const escaped = text.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return ['label', 'name', 'value']
    .map((field) => exact ? `${field} == "${escaped}"` : `${field} CONTAINS "${escaped}"`)
    .join(' OR ');
}

export class IosWdaClient {
  private readonly baseUrl: string;
  private readonly dataDir: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private sessionId?: string;

  constructor(options: IosWdaOptions) {
    this.baseUrl = options.baseUrl.trim() || 'http://127.0.0.1:8100';
    this.dataDir = options.dataDir;
    this.timeoutMs = options.timeoutMs ?? 30000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async request(
    pathName: string,
    method: 'GET' | 'POST',
    body: unknown | undefined,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let response: Response;
    try {
      response = await this.fetchImpl(new URL(pathName, this.baseUrl).toString(), {
        method,
        headers: { 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: combined,
      });
    } catch (error) {
      throw new PluginError(
        'IOS_WDA_UNREACHABLE',
        `WebDriverAgent is not reachable at ${this.baseUrl}. Start WDA and forward its HTTP port before using iOS tools.`,
        error instanceof Error ? error.message : String(error),
      );
    }
    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch {
      parsed = undefined;
    }
    if (!response.ok) {
      throw new PluginError(
        'IOS_WDA_HTTP_ERROR',
        `WebDriverAgent returned HTTP ${response.status}.`,
        typeof parsed === 'object' && parsed !== null ? JSON.stringify(parsed).slice(0, 2000) : undefined,
      );
    }
    if (parsed && typeof parsed === 'object' && 'value' in parsed) {
      const value = (parsed as { value?: unknown }).value;
      if (value && typeof value === 'object' && 'error' in value) {
        throw new PluginError('IOS_WDA_COMMAND_FAILED', wdaErrorText(value));
      }
    }
    return parsed;
  }

  async status(signal?: AbortSignal): Promise<unknown> {
    return await this.request('/status', 'GET', undefined, signal);
  }

  async ensureSession(signal?: AbortSignal): Promise<string> {
    if (this.sessionId) return this.sessionId;
    const response = await this.request('/session', 'POST', {
      capabilities: {
        alwaysMatch: {
          platformName: 'iOS',
          'appium:automationName': 'XCUITest',
        },
      },
    }, signal) as { sessionId?: unknown; value?: { sessionId?: unknown } };
    const sessionId = typeof response.sessionId === 'string'
      ? response.sessionId
      : typeof response.value?.sessionId === 'string'
        ? response.value.sessionId
        : undefined;
    if (!sessionId) {
      throw new PluginError('IOS_WDA_SESSION_FAILED', 'WebDriverAgent did not return a WebDriver session id.');
    }
    this.sessionId = sessionId;
    return sessionId;
  }

  async findElements(text: string, exact = false, signal?: AbortSignal): Promise<IosWdaElement[]> {
    const sessionId = await this.ensureSession(signal);
    const response = await this.request(`/session/${sessionId}/elements`, 'POST', {
      using: 'predicate string',
      value: predicateForText(text, exact),
    }, signal) as { value?: unknown };
    return Array.isArray(response.value) ? response.value as IosWdaElement[] : [];
  }

  async tapText(
    text: string,
    options: { exact?: boolean; index?: number } = {},
    signal?: AbortSignal,
  ): Promise<IosWdaTapResult> {
    const index = options.index ?? 0;
    const elements = await this.findElements(text, options.exact ?? false, signal);
    const element = elements[index];
    const elementId = element?.ELEMENT ?? element?.['element-6066-11e4-a52e-4f735466cecf'];
    if (!element || !elementId) {
      throw new PluginError(
        'IOS_TEXT_NOT_FOUND',
        elements.length === 0
          ? `No iOS element with label/name/value containing "${text}" was found.`
          : `Only ${elements.length} iOS element(s) matched; index ${index} is out of range.`,
      );
    }
    const sessionId = await this.ensureSession(signal);
    await this.request(`/session/${sessionId}/element/${elementId}/click`, 'POST', {}, signal);
    return {
      sessionId,
      matchedCount: elements.length,
      index,
      ...(element.label ? { label: element.label } : {}),
    };
  }

  async screenshot(signal?: AbortSignal): Promise<IosWdaScreenshotResult> {
    const sessionId = await this.ensureSession(signal);
    const response = await this.request(`/session/${sessionId}/screenshot`, 'GET', undefined, signal) as { value?: unknown };
    if (typeof response.value !== 'string' || response.value.length === 0) {
      throw new PluginError('IOS_SCREENSHOT_FAILED', 'WebDriverAgent did not return screenshot data.');
    }
    const data = Buffer.from(response.value, 'base64');
    if (data.length === 0) {
      throw new PluginError('IOS_SCREENSHOT_FAILED', 'WebDriverAgent returned an empty screenshot.');
    }
    const directory = path.join(this.dataDir, 'evidence', 'ios');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filePath = path.join(directory, `ios-screenshot-${stamp}-${randomUUID().slice(0, 8)}.png`);
    await mkdir(directory, { recursive: true });
    await writeFile(filePath, data);
    return { path: filePath, bytes: data.length, capturedAt: new Date().toISOString() };
  }
}
