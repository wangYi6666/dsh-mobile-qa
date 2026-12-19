import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools';
import { isAbortError, toToolError } from './errors.js';
import type { WebService } from './web.js';

const errorSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    code: { type: 'string', required: true },
    message: { type: 'string', required: true },
    details: { type: 'string' },
  },
} as const;

const baseOutput = {
  ok: { type: 'boolean', required: true },
  error: errorSchema,
} as const;

type RenderBlock = { type: 'text'; text: string };
type JsonCompatible = string | number | boolean | null | JsonCompatible[] | { [key: string]: JsonCompatible };

function toJsonValue<T>(value: T): JsonCompatible {
  return JSON.parse(JSON.stringify(value ?? null)) as JsonCompatible;
}

function renderResult(_args: unknown, value: unknown): RenderBlock[] {
  const object = value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  if (object && object.ok === false) {
    const error = object.error && typeof object.error === 'object' ? (object.error as Record<string, unknown>) : null;
    const code = typeof error?.code === 'string' ? error.code : 'ERROR';
    const message = typeof error?.message === 'string' ? error.message : 'The operation failed.';
    return [{ type: 'text', text: `${code}: ${message}${object.error ? `\n${JSON.stringify(object.error, null, 2)}` : ''}` }];
  }
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }];
}

export function createWebTools(service: WebService) {
  return [
    defineTool({
      name: 'web_status',
      description: 'Show local web browser automation status: whether a Chromium page is open, current URL/title, console/exception/network log counts and JS coverage state.',
      parameters: {},
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { ...baseOutput, status: { type: 'json' } },
        },
        render: renderResult,
      },
      async execute() {
        try {
          return { ok: true, status: toJsonValue(await service.status()) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'web_open',
      description: 'Open a local/remote web page in a Chromium browser (Chrome or Edge, auto-detected) for black-box and white-box web testing. Optionally navigate to a URL immediately.',
      parameters: {
        url: { type: 'string', description: 'URL to open, for example http://localhost:5173/ or https://www.gracedesktop.com/zh/.' },
        headless: { type: 'boolean', description: 'Run the browser headless. Defaults to true.' },
        browserPath: { type: 'string', description: 'Optional explicit Chrome/Edge executable path.' },
        width: { type: 'integer', description: 'Viewport width. Default 1440.' },
        height: { type: 'integer', description: 'Viewport height. Default 900.' },
        timeoutMs: { type: 'integer', description: 'Navigation timeout in milliseconds.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { ...baseOutput, page: { type: 'json' } },
        },
        render: renderResult,
      },
      async execute(args) {
        try {
          if (args.width !== undefined && (!Number.isInteger(args.width) || args.width < 200 || args.width > 10000)) {
            throw new ToolArgsError(['width must be an integer between 200 and 10000.']);
          }
          if (args.height !== undefined && (!Number.isInteger(args.height) || args.height < 200 || args.height > 10000)) {
            throw new ToolArgsError(['height must be an integer between 200 and 10000.']);
          }
          const page = await service.launch({
            ...(args.url ? { url: args.url } : {}),
            ...(args.headless !== undefined ? { headless: args.headless } : {}),
            ...(args.browserPath ? { browserPath: args.browserPath } : {}),
            ...(args.width !== undefined ? { width: args.width } : {}),
            ...(args.height !== undefined ? { height: args.height } : {}),
            ...(args.timeoutMs !== undefined ? { timeoutMs: args.timeoutMs } : {}),
          });
          return { ok: true, page: toJsonValue(page) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'web_action',
      description: 'Operate the opened web page: navigate, query text/HTML, evaluate JS, click/fill/press/hover/check/select, wait, screenshot, read console/exception/network logs and collect JS coverage (coverageStart/coverageStop). Selectors use Playwright syntax: CSS "#id", ".class", "text=登录", "role=button[name=...]".',
      parameters: {
        action: {
          type: 'string',
          required: true,
          description: 'Action: title, url, text, content, html, evaluate, click, dblclick, hover, fill, type, press, check, uncheck, select, setViewport, scroll, goBack, reload, waitForSelector, isVisible, count, waitForFunction, screenshot, consoleLog, exceptionLog, networkLog, clearLogs, coverageStart, coverageStop, performance, lighthouse, assertPerformance, assertLighthouse, goto, launch, close.',
        },
        selector: { type: 'string', description: 'Playwright selector for click/fill/type/check/select/hover/text/waitForSelector/isVisible/count.' },
        index: { type: 'integer', description: 'Zero-based match index when the selector matches multiple elements.' },
        value: { type: 'string', description: 'Text to fill/type/select, key for press, scrollTop for scroll, "WIDTHxHEIGHT" for setViewport, expected value for assert commands.' },
        url: { type: 'string', description: 'URL for goto/launch.' },
        script: { type: 'string', description: 'JS function source or expression for evaluate/waitForFunction.' },
        text: { type: 'string', description: 'Expected text/path fragment for assertions.' },
        timeoutMs: { type: 'integer', description: 'Timeout in milliseconds.' },
        fullPage: { type: 'boolean', description: 'Capture a full-page screenshot.' },
        projectName: { type: 'string', description: 'Project name recorded with the coverage snapshot.' },
        thresholdsJson: { type: 'string', description: 'JSON object for assertPerformance/assertLighthouse, e.g. {"lcpMs":2500,"cls":0.1,"performanceScore":70}. Non-score metrics require actual <= threshold; score keys require score >= threshold.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            result: { type: 'json' },
            evidence: { type: 'string' },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        if (!args.action?.trim()) throw new ToolArgsError(['action must not be empty.']);
        let thresholds: Record<string, number> | undefined;
        if (args.thresholdsJson?.trim()) {
          try {
            const parsed: unknown = JSON.parse(args.thresholdsJson);
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
              throw new Error('must be a JSON object of numeric thresholds');
            }
            thresholds = {};
            for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
              if (typeof value !== 'number' || !Number.isFinite(value)) {
                throw new Error(`threshold "${key}" must be a number`);
              }
              thresholds[key] = value;
            }
          } catch (error) {
            throw new ToolArgsError([`thresholdsJson is invalid: ${(error as Error).message}`]);
          }
        }
        try {
          const outcome = await service.runAction({
            action: args.action,
            ...(args.selector !== undefined ? { selector: args.selector } : {}),
            ...(args.index !== undefined ? { index: args.index } : {}),
            ...(args.value !== undefined ? { value: args.value } : {}),
            ...(args.url !== undefined ? { url: args.url } : {}),
            ...(args.script !== undefined ? { script: args.script } : {}),
            ...(args.text !== undefined ? { text: args.text } : {}),
            ...(args.timeoutMs !== undefined ? { timeoutMs: args.timeoutMs } : {}),
            ...(args.fullPage !== undefined ? { fullPage: args.fullPage } : {}),
            ...(args.projectName !== undefined ? { projectName: args.projectName } : {}),
            ...(thresholds !== undefined ? { thresholds } : {}),
          });
          return {
            ok: true,
            result: toJsonValue(outcome.result ?? null),
            ...(outcome.evidence ? { evidence: outcome.evidence } : {}),
          };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'web_close',
      description: 'Close the browser opened by web_open.',
      parameters: {},
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { ...baseOutput },
        },
        render: renderResult,
      },
      async execute() {
        try {
          await service.close();
          return { ok: true };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),
  ];
}
