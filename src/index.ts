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
import { DeliverableService } from './deliverables.js';
import { createDeliverableTools } from './deliverable-tools.js';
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

interface DashboardResponse {
  writeHead(status: number, headers?: Record<string, string>): void;
  end(body?: string): void;
}

interface DashboardWebServer {
  register(route: {
    kind: 'exact';
    path: string;
    handler: (request: unknown, response: DashboardResponse) => void | Promise<void>;
    auth?: 'required' | 'anonymous';
  }): () => void;
}

interface DashboardContext {
  get?: (name: string) => unknown;
  effect?: (callback: () => () => void) => void;
  inject?: (dependencies: string[], callback: (context: DashboardContext) => void) => unknown;
  webServer?: DashboardWebServer;
}

function mountDashboardRoute(context: DashboardContext, dashboard: DashboardService, webServer: DashboardWebServer): void {
  const register = () => webServer.register({
    kind: 'exact',
    path: '/ai-phone-qa/summary',
    auth: 'required',
    handler: async (_request, response) => {
      try {
        const body = JSON.stringify(await dashboard.summary());
        response.writeHead(200, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
        });
        response.end(body);
      } catch (error) {
        response.writeHead(500, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
        });
        response.end(JSON.stringify({
          ok: false,
          error: {
            code: 'DASHBOARD_SUMMARY_FAILED',
            message: error instanceof Error ? error.message : String(error),
          },
        }));
      }
    },
  });
  if (typeof context.effect === 'function') {
    context.effect(register);
  } else {
    register();
  }
}

function registerDashboardRoute(ctx: Context, dashboard: DashboardService): void {
  const context = ctx as unknown as DashboardContext;
  if (typeof context.inject === 'function') {
    context.inject(['webServer'], (child) => {
      const webServer = child.webServer
        ?? (typeof child.get === 'function' ? (child.get('webServer') as DashboardWebServer | undefined) : undefined);
      if (webServer) mountDashboardRoute(child, dashboard, webServer);
    });
    return;
  }
  const webServer = typeof context.get === 'function'
    ? (context.get('webServer') as DashboardWebServer | undefined)
    : undefined;
  if (webServer) mountDashboardRoute(context, dashboard, webServer);
}

export function apply(ctx: Context, config: Config) {
  const resolvedConfig = resolveConfig(config);
  const adb = new AdbClient(resolvedConfig);
  const runService = new RunService(adb, resolvedConfig);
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
  });
  registerDashboardRoute(ctx, dashboard);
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
  ];

  for (const tool of tools) {
    ctx.tools.register(tool);
  }

  ctx.effect(() => () => runService.dispose());
}
