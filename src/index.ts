import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Context } from '@deepseek-ai/cordis';
import { AdbClient } from './adb.js';
import { CaseDraftService } from './case-drafts.js';
import { createCaseDraftTools } from './case-draft-tools.js';
import { Config, resolveConfig } from './config.js';
import { CoverageService } from './coverage.js';
import { DashboardService } from './dashboard.js';
import { createCoverageTools } from './coverage-tools.js';
import { DefectService } from './defects.js';
import { createDefectTools } from './defect-tools.js';
import { DeviceActionService } from './device-actions.js';
import { DevtoolsService } from './devtools.js';
import { createDevtoolsTools } from './devtools-tools.js';
import { MiniProgramCoverageService } from './mp-coverage.js';
import { createMpCoverageTools } from './mp-coverage-tools.js';
import { WebService } from './web.js';
import { createWebTools } from './web-tools.js';
import { DEVICE_INPUT_METHOD_POLICY, DEVICE_INPUT_METHOD_POLICY_SECTION } from './device-rules.js';
import { PluginError, toToolError } from './errors.js';
import { DeliverableService } from './deliverables.js';
import { createDeliverableTools } from './deliverable-tools.js';
import { MultiDeviceRunService } from './multi-device.js';
import { createMultiDeviceTools } from './multi-device-tools.js';
import { OcrService, createOcrTapFallback } from './ocr.js';
import { createOcrTools } from './ocr-tools.js';
import { IosWdaClient } from './ios-wda.js';
import { createIosTools } from './ios-tools.js';
import { PerformanceService } from './performance.js';
import { createPerformanceTools } from './performance-tools.js';
import { CaseRecorder } from './recorder.js';
import { RequirementService } from './requirements.js';
import { createRequirementTools } from './requirement-tools.js';
import { WhiteboxService } from './whitebox.js';
import { createWhiteboxTools } from './whitebox-tools.js';
import { createRecorderTools } from './recorder-tools.js';
import { createRunTools } from './run-tools.js';
import { RunService } from './runner.js';
import { TaskActionService } from './task-actions.js';
import { createPhoneTools } from './tools.js';

export const name = 'ai-phone-qa';

/** Cordis waits for the tool registry before apply() runs. */
export const inject = ['tools'];

export { Config };
export { AdbClient, parseDevicesOutput, parseMdnsServices, parseWmSize, parseWmDensity, parsePngDimensions } from './adb.js';
export { createPhoneTools };
export { parseUiNodes, findTextMatches, filterUsefulNodes } from './ui-xml.js';
export { parseCaseYaml, loadCaseFile, resolveCasePath, resolveCaseVariables, caseSummary } from './cases.js';
export { RunStore } from './store.js';
export { RunService, TestRunner } from './runner.js';
export { createRunTools } from './run-tools.js';
export { CaseRecorder, type StepRecorder } from './recorder.js';
export { createRecorderTools } from './recorder-tools.js';
export { DeliverableService } from './deliverables.js';
export { createDeliverableTools } from './deliverable-tools.js';
export { DefectService } from './defects.js';
export { createDefectTools } from './defect-tools.js';
export { PerformanceService } from './performance.js';
export { createPerformanceTools } from './performance-tools.js';
export { RequirementService, parseRequirementsContent, resolveRequirementPath, parseTextRequirements } from './requirements.js';
export { createRequirementTools } from './requirement-tools.js';
export { CaseDraftService } from './case-drafts.js';
export { createCaseDraftTools } from './case-draft-tools.js';
export { CoverageService, parseCoverageSummary } from './coverage.js';
export { createCoverageTools } from './coverage-tools.js';
export { WhiteboxService } from './whitebox.js';
export { createWhiteboxTools } from './whitebox-tools.js';
export { DashboardService } from './dashboard.js';
export { DeviceActionService } from './device-actions.js';
export { DEVICE_INPUT_METHOD_POLICY, DEVICE_INPUT_METHOD_POLICY_SECTION } from './device-rules.js';
export { TaskActionService } from './task-actions.js';
export { MultiDeviceRunService } from './multi-device.js';
export { createMultiDeviceTools } from './multi-device-tools.js';
export { OcrService, createOcrTapFallback, findOcrMatches, normalizeOcrText } from './ocr.js';
export { createOcrTools } from './ocr-tools.js';
export { IosWdaClient } from './ios-wda.js';
export { createIosTools } from './ios-tools.js';
export { DevtoolsService } from './devtools.js';
export { createDevtoolsTools } from './devtools-tools.js';
export { WebService, resolveWebBrowserPath, summarizeJsCoverage, runWebCaseStep } from './web.js';
export { createWebTools } from './web-tools.js';
export {
  MiniProgramCoverageService,
  instrumentMiniProgramProject,
  summarizeMiniProgramCoverage,
  evaluateCoverageThresholds,
  normalizeRawCoverage,
} from './mp-coverage.js';
export { createMpCoverageTools } from './mp-coverage-tools.js';
export { diffPng, normalizeWxmlStructure } from './visual.js';
export { isSensitiveKey, redactSensitive } from './privacy.js';

interface DashboardWebServer {
  register(route: {
    kind: 'exact';
    path: string;
    handler: (request: IncomingMessage, response: ServerResponse) => void | Promise<void>;
    auth?: 'required' | 'anonymous';
  }): () => void;
}

function writeJson(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(JSON.stringify(value));
}

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    total += buffer.length;
    if (total > 32 * 1024) {
      throw new PluginError('ACTION_BODY_TOO_LARGE', 'Action body must be at most 32 KB.');
    }
    chunks.push(buffer);
  }
  if (total === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    throw new PluginError('ACTION_INVALID_JSON', 'Action body must be valid JSON.');
  }
}

interface ActionRunner {
  run(input: unknown): Promise<unknown>;
}

function postActionHandler(
  service: ActionRunner,
  failureCode: string,
  contentTypeCode: string,
): (request: IncomingMessage, response: ServerResponse) => Promise<void> {
  return async (request, response) => {
    if (request.method !== 'POST') {
      response.writeHead(405, { allow: 'POST', 'cache-control': 'no-store' });
      response.end();
      return;
    }
    const contentType = String(request.headers['content-type'] ?? '').toLowerCase();
    if (!contentType.startsWith('application/json')) {
      writeJson(response, 415, {
        ok: false,
        error: {
          code: contentTypeCode,
          message: 'Content-Type must be application/json.',
        },
      });
      return;
    }
    try {
      writeJson(response, 200, await service.run(await readJsonBody(request)));
    } catch (error) {
      if (error instanceof PluginError) {
        writeJson(response, 400, { ok: false, error: toToolError(error) });
      } else {
        writeJson(response, 500, {
          ok: false,
          error: {
            code: failureCode,
            message: error instanceof Error ? error.message : String(error),
          },
        });
      }
    }
  };
}

interface DashboardContext {
  get?: (name: string) => unknown;
  effect?: (callback: () => () => void) => void;
  inject?: (dependencies: string[], callback: (context: DashboardContext) => void) => unknown;
  webServer?: DashboardWebServer;
}

interface SystemPromptSection {
  name: string;
  order: number;
  text: string;
  interpolate: false;
  retirement?: string;
}

interface SystemPromptService {
  section(section: SystemPromptSection): () => void;
}

interface SystemPromptContext {
  get?: (name: string) => unknown;
  effect?: (callback: () => () => void) => void;
  inject?: (dependencies: string[], callback: (context: SystemPromptContext) => void) => unknown;
  systemPrompt?: SystemPromptService;
}

function mountDeviceInputMethodPolicy(context: SystemPromptContext, systemPrompt: SystemPromptService): void {
  const register = () => systemPrompt.section({
    name: DEVICE_INPUT_METHOD_POLICY_SECTION,
    order: 200,
    text: DEVICE_INPUT_METHOD_POLICY,
    interpolate: false,
    retirement: 'The DSH Mobile QA device input-method policy no longer applies.',
  });
  if (typeof context.effect === 'function') {
    context.effect(register);
  } else {
    register();
  }
}

export function registerDeviceInputMethodPolicy(ctx: Context): void {
  const context = ctx as unknown as SystemPromptContext;
  const register = (child: SystemPromptContext) => {
    const systemPrompt = child.systemPrompt
      ?? (typeof child.get === 'function' ? (child.get('systemPrompt') as SystemPromptService | undefined) : undefined);
    if (systemPrompt && typeof systemPrompt.section === 'function') {
      mountDeviceInputMethodPolicy(child, systemPrompt);
    }
  };
  if (typeof context.inject === 'function') {
    context.inject(['systemPrompt'], register);
    return;
  }
  register(context);
}

function mountDashboardRoutes(
  context: DashboardContext,
  dashboard: DashboardService,
  deviceActions: DeviceActionService,
  taskActions: TaskActionService,
  webServer: DashboardWebServer,
): void {
  const register = () => {
    const disposeSummary = webServer.register({
      kind: 'exact',
      path: '/ai-phone-qa/summary',
      auth: 'required',
      handler: async (_request, response) => {
        try {
          writeJson(response, 200, await dashboard.summary());
        } catch (error) {
          writeJson(response, 500, {
            ok: false,
            error: {
              code: 'DASHBOARD_SUMMARY_FAILED',
              message: error instanceof Error ? error.message : String(error),
            },
          });
        }
      },
    });
    const disposeDeviceAction = webServer.register({
      kind: 'exact',
      path: '/ai-phone-qa/device-action',
      auth: 'required',
      handler: postActionHandler(deviceActions, 'DEVICE_ACTION_FAILED', 'DEVICE_ACTION_CONTENT_TYPE'),
    });
    const disposeTaskAction = webServer.register({
      kind: 'exact',
      path: '/ai-phone-qa/task-action',
      auth: 'required',
      handler: postActionHandler(taskActions, 'TASK_ACTION_FAILED', 'TASK_ACTION_CONTENT_TYPE'),
    });
    return () => {
      disposeTaskAction();
      disposeDeviceAction();
      disposeSummary();
    };
  };
  if (typeof context.effect === 'function') {
    context.effect(register);
  } else {
    register();
  }
}

function registerDashboardRoutes(
  ctx: Context,
  dashboard: DashboardService,
  deviceActions: DeviceActionService,
  taskActions: TaskActionService,
): void {
  const context = ctx as unknown as DashboardContext;
  if (typeof context.inject === 'function') {
    context.inject(['webServer'], (child) => {
      const webServer = child.webServer
        ?? (typeof child.get === 'function' ? (child.get('webServer') as DashboardWebServer | undefined) : undefined);
      if (webServer) mountDashboardRoutes(child, dashboard, deviceActions, taskActions, webServer);
    });
    return;
  }
  const webServer = typeof context.get === 'function'
    ? (context.get('webServer') as DashboardWebServer | undefined)
    : undefined;
  if (webServer) mountDashboardRoutes(context, dashboard, deviceActions, taskActions, webServer);
}

export function apply(ctx: Context, config: Config) {
  registerDeviceInputMethodPolicy(ctx);
  const resolvedConfig = resolveConfig(config);
  const adb = new AdbClient(resolvedConfig);
  const devtools = new DevtoolsService({
    cliPath: resolvedConfig.devtoolsCliPath,
    autoPort: resolvedConfig.devtoolsAutoPort,
    dataDir: resolvedConfig.dataDir,
  });
  let runService: RunService;
  const mpCoverage = new MiniProgramCoverageService({
    runAction: (input) => devtools.runAction({
      action: input.action,
      ...(input.script !== undefined ? { script: input.script } : {}),
    }),
    getStore: () => runService.getStore(),
    dataDir: resolvedConfig.dataDir,
  });
  const web = new WebService({
    dataDir: resolvedConfig.dataDir,
    browserPath: resolvedConfig.webBrowserPath,
    headless: resolvedConfig.webHeadless,
    getStore: () => runService.getStore(),
  });
  runService = new RunService(adb, resolvedConfig, devtools, mpCoverage, web);
  const recorder = new CaseRecorder(resolvedConfig.casesDir);
  const defects = new DefectService(runService);
  const performance = new PerformanceService(adb, runService);
  const requirements = new RequirementService(runService, resolvedConfig.requirementsDir);
  const caseDrafts = new CaseDraftService(runService, { casesDir: resolvedConfig.casesDir });
  const coverage = new CoverageService(runService);
  const whitebox = new WhiteboxService(runService, coverage);
  const dashboard = new DashboardService(runService, {
    dataDir: resolvedConfig.dataDir,
    casesDir: resolvedConfig.casesDir,
    deliverablesDir: resolvedConfig.deliverablesDir,
    requirementsDir: resolvedConfig.requirementsDir,
  }, adb);
  const deviceActions = new DeviceActionService(adb);
  const taskActions = new TaskActionService(runService);
  const multiDevice = new MultiDeviceRunService(runService);
  const ocr = new OcrService();
  adb.setOcrFallback(createOcrTapFallback(adb, ocr));
  const ios = new IosWdaClient({
    baseUrl: resolvedConfig.iosWdaBaseUrl,
    dataDir: resolvedConfig.dataDir,
    timeoutMs: resolvedConfig.iosWdaTimeoutMs,
  });
  registerDashboardRoutes(ctx, dashboard, deviceActions, taskActions);
  const deliverables = new DeliverableService(
    runService,
    {
      casesDir: resolvedConfig.casesDir,
      deliverablesDir: resolvedConfig.deliverablesDir,
    },
    defects,
    performance,
    requirements,
    coverage,
  );
  const tools = [
    ...createPhoneTools(adb, recorder),
    ...createRecorderTools(recorder),
    ...createRunTools(runService),
    ...createDeliverableTools(deliverables),
    ...createDefectTools(defects),
    ...createPerformanceTools(performance),
    ...createRequirementTools(requirements),
    ...createCaseDraftTools(caseDrafts),
    ...createCoverageTools(coverage),
    ...createWhiteboxTools(whitebox),
    ...createMultiDeviceTools(multiDevice),
    ...createOcrTools(adb, ocr),
    ...createIosTools(ios),
    ...createDevtoolsTools(devtools),
    ...createMpCoverageTools(mpCoverage),
    ...createWebTools(web),
  ];

  for (const tool of tools) {
    ctx.tools.register(tool);
  }

  ctx.effect(() => () => {
    void web.close();
    void devtools.dispose();
    return runService.dispose();
  });
}
