import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AdbClient } from '../src/adb.js';
import { resolveConfig } from '../src/config.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const adbPath =
  process.env.ADB_PATH ??
  (process.platform === 'win32'
    ? path.join(root, '.tools', 'platform-tools', 'adb.exe')
    : path.join(root, '.tools', 'platform-tools', 'adb'));

const adb = new AdbClient(
  resolveConfig({
    adbPath,
    dataDir: path.join(root, 'data'),
    defaultDevice: process.env.DEVICE ?? '',
    commandTimeoutMs: Number(process.env.ADB_TIMEOUT_MS ?? 20000),
  }),
);

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const health = await adb.healthCheck();
  if (!health.ok) throw new Error('ADB health check failed.');
  const device = health.devices.find((candidate) => candidate.state === 'device');
  if (!device) throw new Error('No connected Android device.');

  await adb.startApp(device.serial, 'com.miui.calculator');
  await sleep(900);
  console.log('APP:', await adb.currentApp(device.serial));
  console.log('START_SCREENSHOT:', await adb.screenshot(device.serial));

  const ui = await adb.dumpUi(device.serial);
  const labels = ui.elements
    .filter((element) => element.text || element.description)
    .map((element) => ({
      text: element.text,
      description: element.description,
      bounds: element.bounds,
      clickable: element.clickable,
    }));
  console.log('CALC_ELEMENTS:', JSON.stringify(labels.slice(0, 80), null, 2));

  await adb.keyEvent(device.serial, 'HOME');
  await sleep(500);
  console.log('APP_AFTER_HOME:', await adb.currentApp(device.serial));

  const logs = await adb.collectLogcat(device.serial, 20);
  console.log('LOGCAT:', logs);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
