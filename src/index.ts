import type { Context } from '@deepseek-ai/cordis';
import { AdbClient } from './adb.js';
import { CaseDraftService } from './case-drafts.js';
import { createCaseDraftTools } from './case-draft-tools.js';
import { Config, resolveConfig } from './config.js';
import { CoverageService } from './coverage.js';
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
