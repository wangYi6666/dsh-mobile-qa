import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AdbClient } from '../src/adb.js';
import { resolveConfig } from '../src/config.js';
import { DashboardService } from '../src/dashboard.js';
import { RunService } from '../src/runner.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const config = resolveConfig({
  adbPath: path.join(root, '.tools', 'platform-tools', 'adb.exe'),
  dataDir: path.join(root, 'data'),
  casesDir: path.join(root, 'cases'),
  requirementsDir: path.join(root, 'requirements'),
  deliverablesDir: path.join(root, 'data', 'deliverables'),
});
const runService = new RunService(new AdbClient(config), config);
const dashboard = new DashboardService(runService, {
  dataDir: config.dataDir,
  casesDir: config.casesDir,
  deliverablesDir: config.deliverablesDir,
  requirementsDir: config.requirementsDir,
});

async function main() {
  console.log(JSON.stringify(await dashboard.summary(), null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => runService.dispose());
