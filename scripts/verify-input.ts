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
  await sleep(900);
  const tap = await adb.tapText(serial, '搜索系统设置项', { exact: true });
  console.log('TAP_SEARCH:', tap);
  if (!tap.ok) throw new Error('Could not focus settings search');
  await sleep(400);
  const input = await adb.inputText(serial, 'WLAN');
  console.log('INPUT:', input);
  await sleep(700);
  const screenshot = await adb.screenshot(serial);
  console.log('SCREENSHOT:', screenshot);
  const ui = await adb.dumpUi(serial);
  console.log('VISIBLE_TEXT:', JSON.stringify(
    ui.elements.filter((element) => element.text).map((element) => element.text).slice(0, 25),
    null,
    2,
  ));
  await adb.keyEvent(serial, 'HOME');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
