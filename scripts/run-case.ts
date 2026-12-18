import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AdbClient } from '../src/adb.js';
import { resolveConfig } from '../src/config.js';
import { OcrService, createOcrTapFallback } from '../src/ocr.js';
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
  defaultDevice: process.env.DEVICE ?? '',
  commandTimeoutMs: Number(process.env.ADB_TIMEOUT_MS ?? 20000),
});

const adb = new AdbClient(config);
adb.setOcrFallback(createOcrTapFallback(adb, new OcrService()));
const service = new RunService(adb, config);
const casePath = process.argv[2] ?? 'calculator-7x8.yaml';

async function main() {
  const run = await service.runCase(casePath);
  console.log(JSON.stringify({
    runId: run.id,
    caseId: run.caseId,
    caseName: run.caseName,
    serial: run.serial,
    status: run.status,
    executedSteps: run.executedSteps,
    passedSteps: run.passedSteps,
    failedSteps: run.failedSteps,
    error: run.error,
    steps: run.steps.map((step) => ({
      index: step.stepIndex,
      action: step.action,
      status: step.status,
      durationMs: step.durationMs,
      message: step.message,
      evidence: step.evidence,
    })),
    evidence: run.evidence.map((entry) => ({ kind: entry.kind, path: entry.path })),
  }, null, 2));
  if (run.status !== 'passed') process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => service.dispose());
