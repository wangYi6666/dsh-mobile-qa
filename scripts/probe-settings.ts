import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AdbClient } from '../src/adb.js';
import { resolveConfig } from '../src/config.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const adb = new AdbClient(resolveConfig({
  adbPath: process.platform === 'win32'
    ? path.join(root, '.tools', 'platform-tools', 'adb.exe')
    : path.join(root, '.tools', 'platform-tools', 'adb'),
  dataDir: path.join(root, 'data'),
}));

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const devices = await adb.listDevices();
  const serial = devices.find((device) => device.state === 'device')?.serial;
  if (!serial) throw new Error('No device');
  await adb.startApp(serial, 'com.android.settings', 'com.android.settings/.Settings');
  await sleep(1000);
  const ui = await adb.dumpUi(serial);
  console.log(JSON.stringify(
    ui.elements.filter((element) => element.text || element.description).slice(0, 60),
    null,
    2,
  ));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
