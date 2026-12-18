import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AdbClient } from '../src/adb.js';
import { resolveConfig } from '../src/config.js';
import { PerformanceService } from '../src/performance.js';
import { RunService } from '../src/runner.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const config = resolveConfig({
  adbPath:
    process.env.ADB_PATH ??
    (process.platform === 'win32'
      ? path.join(root, '.tools', 'platform-tools', 'adb.exe')
      : path.join(root, '.tools', 'platform-tools', 'adb')),
  dataDir: path.join(root, 'data'),
  casesDir: path.join(root, 'cases'),
  deliverablesDir: path.join(root, 'data', 'deliverables'),
});

const adb = new AdbClient(config);
const runService = new RunService(adb, config);
const performance = new PerformanceService(adb, runService);

async function main() {
  const sample = await performance.capture({
    packageName: process.env.PERF_PACKAGE ?? 'com.miui.calculator',
    label: process.env.PERF_LABEL ?? '计算器结果页',
  });
  console.log(JSON.stringify(sample, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => runService.dispose());
