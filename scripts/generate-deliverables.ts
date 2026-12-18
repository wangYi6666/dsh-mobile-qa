import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AdbClient } from '../src/adb.js';
import { resolveConfig } from '../src/config.js';
import { CoverageService } from '../src/coverage.js';
import { DefectService } from '../src/defects.js';
import { DeliverableService } from '../src/deliverables.js';
import { PerformanceService } from '../src/performance.js';
import { RequirementService } from '../src/requirements.js';
import { RunService } from '../src/runner.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const adbPath =
  process.env.ADB_PATH ??
  (process.platform === 'win32'
    ? path.join(root, '.tools', 'platform-tools', 'adb.exe')
    : path.join(root, '.tools', 'platform-tools', 'adb'));

const config = resolveConfig({
  adbPath,
  dataDir: path.join(root, 'data'),
  casesDir: path.join(root, 'cases'),
  requirementsDir: path.join(root, 'requirements'),
  deliverablesDir: path.join(root, 'data', 'deliverables'),
  commandTimeoutMs: Number(process.env.ADB_TIMEOUT_MS ?? 20000),
});

const adb = new AdbClient(config);
const runService = new RunService(adb, config);
const defectService = new DefectService(runService);
const performanceService = new PerformanceService(adb, runService);
const requirementService = new RequirementService(runService, config.requirementsDir);
const coverageService = new CoverageService(runService);
const deliverables = new DeliverableService(
  runService,
  {
    casesDir: config.casesDir,
    deliverablesDir: config.deliverablesDir,
  },
  defectService,
  performanceService,
  requirementService,
  coverageService,
);

async function main() {
  const result = await deliverables.generate({
    projectName: process.env.PROJECT_NAME ?? 'AI真机测试示例',
    version: process.env.PROJECT_VERSION ?? 'v0.3.0',
    limit: Number(process.env.RUN_LIMIT ?? 10),
    includeEvidence: process.env.INCLUDE_EVIDENCE !== 'false',
    outputName: process.env.DELIVERY_NAME ?? 'calculator-smoke-delivery',
  });
  console.log(JSON.stringify(result, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => runService.dispose());
