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

async function main() {
  const health = await adb.healthCheck();
  console.log('HEALTH:', JSON.stringify(health, null, 2));
  if (!health.ok) process.exitCode = 1;

  const device = health.devices.find((candidate) => candidate.state === 'device');
  if (!device) {
    console.log('No connected device; skipping device smoke checks.');
    return;
  }

  const info = await adb.getDeviceInfo(device.serial);
  console.log('DEVICE:', JSON.stringify(info, null, 2));

  const screenshot = await adb.screenshot(device.serial);
  console.log('SCREENSHOT:', JSON.stringify(screenshot, null, 2));

  const ui = await adb.dumpUi(device.serial);
  console.log('UI:', JSON.stringify({
    serial: ui.serial,
    xmlPath: ui.xmlPath,
    elementCount: ui.elementCount,
    truncated: ui.truncated,
    elements: ui.elements.slice(0, 10),
  }, null, 2));

  const current = await adb.currentApp(device.serial);
  console.log('CURRENT_APP:', JSON.stringify(current, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
