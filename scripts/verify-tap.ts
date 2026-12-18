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

async function tapText(serial: string, text: string) {
  const result = await adb.tapText(serial, text, { exact: true });
  console.log('TAP:', text, JSON.stringify(result));
  if (!result.ok) throw new Error(`Failed to tap ${text}`);
  await sleep(180);
}

async function main() {
  const health = await adb.healthCheck();
  if (!health.ok) throw new Error('ADB health check failed.');
  const device = health.devices.find((candidate) => candidate.state === 'device');
  if (!device) throw new Error('No connected Android device.');

  await adb.startApp(device.serial, 'com.miui.calculator');
  await sleep(900);

  await tapText(device.serial, '清除');
  await tapText(device.serial, '7');
  await tapText(device.serial, '乘');
  await tapText(device.serial, '8');
  await tapText(device.serial, '等于');
  await sleep(400);

  const finalScreenshot = await adb.screenshot(device.serial);
  console.log('FINAL_SCREENSHOT:', finalScreenshot);

  const ui = await adb.dumpUi(device.serial);
  console.log('VISIBLE_TEXT:', JSON.stringify(
    ui.elements.filter((element) => element.text).map((element) => element.text).slice(0, 30),
    null,
    2,
  ));

  // A swipe on the calculator screen is harmless and verifies gesture dispatch.
  const swipe = await adb.swipe(device.serial, { x1: 560, y1: 1800, x2: 560, y2: 1000, durationMs: 250 });
  console.log('SWIPE:', swipe);

  await adb.keyEvent(device.serial, 'HOME');
  await sleep(300);
  console.log('APP_AFTER_HOME:', await adb.currentApp(device.serial));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
