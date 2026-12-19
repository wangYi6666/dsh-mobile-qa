import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools';
import { isAbortError, toToolError } from './errors.js';
import type { DevtoolsService } from './devtools.js';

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

export function createDevtoolsTools(service: DevtoolsService) {
  return [
    defineTool({
      name: 'devtools_status',
      description: 'Show WeChat DevTools automation status: detected CLI path, current connection, project path, auto port and page stack. Use this before launching automation.',
      parameters: {},
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            status: { type: 'json' },
          },
        },
        render: renderResult,
      },
      async execute() {
        try {
          const status = await service.status();
          return { ok: true, status: toJsonValue(status) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'devtools_launch',
      description: 'Enable WeChat DevTools automation for a mini program source project and connect to it. Runs the DevTools CLI "auto" mode on the configured auto port. Requires WeChat DevTools installed and logged in with the service port enabled.',
      parameters: {
        projectPath: { type: 'string', required: true, description: 'Path of the mini program source project (directory containing project.config.json).' },
        autoPort: { type: 'integer', description: 'Automation port. Defaults to the configured devtoolsAutoPort (9420).' },
        cliPath: { type: 'string', description: 'Optional path to the DevTools cli (.bat on Windows). Defaults to configured/detected CLI.' },
        timeoutMs: { type: 'integer', description: 'Timeout waiting for the automation port, 1000..600000. Defaults to 120000.' },
        trustProject: { type: 'boolean', description: 'Trust the project while launching. Defaults to true.' },
        account: { type: 'string', description: 'Optional automation account (--auto-account).' },
        ticket: { type: 'string', description: 'Optional devtools automation ticket (--ticket).' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            connection: { type: 'json' },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        if (!args.projectPath?.trim()) throw new ToolArgsError(['projectPath must not be empty.']);
        if (args.timeoutMs !== undefined && (!Number.isInteger(args.timeoutMs) || args.timeoutMs < 1000 || args.timeoutMs > 600000)) {
          throw new ToolArgsError(['timeoutMs must be an integer between 1000 and 600000.']);
        }
        if (args.autoPort !== undefined && (!Number.isInteger(args.autoPort) || args.autoPort < 1 || args.autoPort > 65535)) {
          throw new ToolArgsError(['autoPort must be an integer between 1 and 65535.']);
        }
        try {
          const connection = await service.launch({
            projectPath: args.projectPath,
            ...(args.autoPort !== undefined ? { autoPort: args.autoPort } : {}),
            ...(args.cliPath ? { cliPath: args.cliPath } : {}),
            ...(args.timeoutMs !== undefined ? { timeoutMs: args.timeoutMs } : {}),
            ...(args.trustProject !== undefined ? { trustProject: args.trustProject } : {}),
            ...(args.account ? { account: args.account } : {}),
            ...(args.ticket ? { ticket: args.ticket } : {}),
          });
          return { ok: true, connection: toJsonValue(connection) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'devtools_connect',
      description: 'Connect to an already running WeChat DevTools automation endpoint (ws://127.0.0.1:<autoPort>) without launching the CLI.',
      parameters: {
        wsEndpoint: { type: 'string', required: true, description: 'Automation WebSocket endpoint, for example ws://127.0.0.1:9420.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            connection: { type: 'json' },
          },
        },
        render: renderResult,
      },
      async execute(args) {
        if (!args.wsEndpoint?.trim()) throw new ToolArgsError(['wsEndpoint must not be empty.']);
        try {
          const connection = await service.connect(args.wsEndpoint);
          return { ok: true, connection: toJsonValue(connection) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'devtools_remote',
      description: 'WeChat DevTools real-device remote debug (真机调试). mode=enable with auto=true (default) triggers automatic real-device debugging (自动真机调试): it resets the previous remote-debug room, asks DevTools to auto-connect the USB/ADB connected Android phone logged into the same WeChat account, and requires no QR scan. auto=false generates a QR code image saved to disk for scanning. mode=wait waits for the phone connection (auto connection or scanned QR) and reports the connected device page.',
      parameters: {
        mode: { type: 'string', description: 'enable (default): trigger remote debug; wait: wait for the phone to connect (auto connection or scanned QR).' },
        auto: { type: 'boolean', description: 'For mode=enable: true (default) uses automatic real-device debugging (no QR, needs a USB/ADB connected Android phone); false uses the QR code.' },
        wait: { type: 'boolean', description: 'For mode=enable: also wait for the phone connection. Defaults to false.' },
        timeoutMs: { type: 'integer', description: 'Wait timeout for the phone connection, 1000..600000. Defaults to 120000.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            remoteDebug: { type: 'json' },
          },
        },
        render: renderResult,
      },
      timeoutMs: 240000,
      async execute(args) {
        if (args.timeoutMs !== undefined && (!Number.isInteger(args.timeoutMs) || args.timeoutMs < 1000 || args.timeoutMs > 600000)) {
          throw new ToolArgsError(['timeoutMs must be an integer between 1000 and 600000.']);
        }
        const mode = args.mode?.trim() || 'enable';
        if (mode !== 'enable' && mode !== 'wait') {
          throw new ToolArgsError(['mode must be "enable" or "wait".']);
        }
        try {
          if (mode === 'wait') {
            const waited = await service.waitForRemoteDebug(args.timeoutMs ?? 120000);
            return { ok: true, remoteDebug: toJsonValue(waited) };
          }
          const result = await service.enableRemoteDebug({
            auto: args.auto ?? true,
            ...(args.wait !== undefined ? { wait: args.wait } : {}),
            ...(args.timeoutMs !== undefined ? { timeoutMs: args.timeoutMs } : {}),
          });
          return { ok: true, remoteDebug: toJsonValue(result) };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'devtools_disconnect',
      description: 'Disconnect from WeChat DevTools automation. The DevTools project window stays open.',
      parameters: {},
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...baseOutput,
            disconnected: { type: 'boolean' },
          },
        },
        render: renderResult,
      },
      async execute() {
        try {
          await service.disconnect();
          return { ok: true, disconnected: true };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),

    defineTool({
      name: 'devtools_action',
      description: 'Operate the connected WeChat mini program in the DevTools simulator: read the current page and page data, navigate, query WXML elements, tap or input by selector, evaluate source functions, call/mock wx APIs, capture screenshots, collect console/exception/network logs, read WXML/perf metrics and start/stop screen recording. Selectors use mini program syntax such as "#id", ".class", "view.search input" or "text=搜索".',
      parameters: {
        action: {
          type: 'string',
          required: true,
          description: 'Action: currentPage, pageStack, navigate, waitFor, query, tap, input, pageData, evaluate, callWx, mockWx, restoreWx, screenshot, longPress, scroll, callMethod, consoleLog, exceptionLog, networkLog, clearLogs, startCapture, wxml, performance, recordStart, recordStop.',
        },
        selector: { type: 'string', description: 'WXML selector for query/tap/input/waitFor/longPress.' },
        index: { type: 'integer', description: 'Zero-based match index when a selector matches multiple elements.' },
        value: { type: 'string', description: 'Text value for input; scrollTop for scroll.' },
        url: { type: 'string', description: 'Mini program page path for navigate, for example /pages/index/index.' },
        navigateType: { type: 'string', description: 'navigateTo (default), redirectTo, reLaunch, switchTab or navigateBack.' },
        script: { type: 'string', description: 'JS function source for evaluate, for example "function(){ return getApp().globalData }".' },
        argsJson: { type: 'string', description: 'Optional JSON array of arguments for evaluate/callWx/mockWx/callMethod.' },
        method: { type: 'string', description: 'wx API method name for callWx/mockWx/restoreWx, or page method name for callMethod.' },
        resultJson: { type: 'string', description: 'Mock result JSON for mockWx.' },
        dataPath: { type: 'string', description: 'Optional dotted data path for pageData.' },
        includeWxml: { type: 'boolean', description: 'Include element WXML in query results.' },
        includeData: { type: 'boolean', description: 'Include page data in currentPage results.' },
        all: { type: 'boolean', description: 'For query: default true returns all matches; false returns the first match only.' },
        ms: { type: 'integer', description: 'Wait duration for waitFor when no selector is given; frame interval for recordStart (frames mode).' },
        mode: { type: 'string', description: 'For recordStart: "frames" (screenshot sequence, default) or "screen" (on Windows, ffmpeg gdigrab screen capture at fps).' },
        region: { type: 'string', description: 'For recordStart mode=screen: capture rectangle "x,y,w,h" in screen coordinates.' },
        fps: { type: 'integer', description: 'For recordStart mode=screen: capture frame rate, 1..60. Default 20.' },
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
        if (args.index !== undefined && (!Number.isInteger(args.index) || args.index < 0)) {
          throw new ToolArgsError(['index must be a non-negative integer.']);
        }
        if (args.ms !== undefined && (!Number.isInteger(args.ms) || args.ms < 0 || args.ms > 120000)) {
          throw new ToolArgsError(['ms must be an integer between 0 and 120000.']);
        }
        try {
          const result = await service.runAction({
            action: args.action,
            ...(args.selector !== undefined ? { selector: args.selector } : {}),
            ...(args.index !== undefined ? { index: args.index } : {}),
            ...(args.value !== undefined ? { value: args.value } : {}),
            ...(args.url !== undefined ? { url: args.url } : {}),
            ...(args.navigateType !== undefined ? { navigateType: args.navigateType as never } : {}),
            ...(args.script !== undefined ? { script: args.script } : {}),
            ...(args.argsJson !== undefined ? { argsJson: args.argsJson } : {}),
            ...(args.method !== undefined ? { method: args.method } : {}),
            ...(args.resultJson !== undefined ? { resultJson: args.resultJson } : {}),
            ...(args.dataPath !== undefined ? { dataPath: args.dataPath } : {}),
            ...(args.includeWxml !== undefined ? { includeWxml: args.includeWxml } : {}),
            ...(args.includeData !== undefined ? { includeData: args.includeData } : {}),
            ...(args.all !== undefined ? { all: args.all } : {}),
            ...(args.ms !== undefined ? { ms: args.ms } : {}),
            ...(args.mode !== undefined ? { mode: args.mode } : {}),
            ...(args.region !== undefined ? { region: args.region } : {}),
            ...(args.fps !== undefined ? { fps: args.fps } : {}),
          });
          return {
            ok: true,
            result: toJsonValue(result.result ?? null),
            ...(result.evidence ? { evidence: result.evidence } : {}),
          };
        } catch (error) {
          if (isAbortError(error)) throw error;
          return { ok: false, error: toToolError(error) };
        }
      },
    }),
  ];
}
