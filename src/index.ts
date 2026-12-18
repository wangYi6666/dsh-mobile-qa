import type { Context } from '@deepseek-ai/cordis';
import { AdbClient } from './adb.js';
import { Config, resolveConfig } from './config.js';
import { createPhoneTools } from './tools.js';

export const name = 'ai-phone-qa';

/** Cordis waits for the tool registry before apply() runs. */
export const inject = ['tools'];

export { Config };
export { AdbClient, parseDevicesOutput, parseMdnsServices, parseWmSize, parseWmDensity, parsePngDimensions } from './adb.js';
export { createPhoneTools };
export { parseUiNodes, findTextMatches, filterUsefulNodes } from './ui-xml.js';

export function apply(ctx: Context, config: Config) {
  const adb = new AdbClient(resolveConfig(config));
  const tools = createPhoneTools(adb);

  for (const tool of tools) {
    ctx.tools.register(tool);
  }
}
