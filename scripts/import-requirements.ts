import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AdbClient } from '../src/adb.js';
import { resolveConfig } from '../src/config.js';
import { RequirementService } from '../src/requirements.js';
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
  requirementsDir: path.join(root, 'requirements'),
  deliverablesDir: path.join(root, 'data', 'deliverables'),
});

const runService = new RunService(new AdbClient(config), config);
const requirements = new RequirementService(runService, config.requirementsDir);

async function main() {
  const result = await requirements.importFile(
    process.argv[2] ?? 'calculator-requirements.yaml',
  );
  console.log(JSON.stringify(result, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => runService.dispose());
