import type { Context } from '@deepseek-ai/cordis';
import { AdbClient } from './adb.js';
import { Config, resolveConfig } from './config.js';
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

export function apply(ctx: Context, config: Config) {
  const resolvedConfig = resolveConfig(config);
  const adb = new AdbClient(resolvedConfig);
  const runService = new RunService(adb, resolvedConfig);
  const tools = [...createPhoneTools(adb), ...createRunTools(runService)];

  for (const tool of tools) {
    ctx.tools.register(tool);
  }

  ctx.effect(() => () => runService.dispose());
}
