import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AdbClient } from '../src/adb.js';
import { resolveConfig } from '../src/config.js';
import { CaseRecorder } from '../src/recorder.js';
import { createRecorderTools } from '../src/recorder-tools.js';
import { createPhoneTools } from '../src/tools.js';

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
const recorder = new CaseRecorder(config.casesDir);
const tools = [...createPhoneTools(adb, recorder), ...createRecorderTools(recorder)];
const exec = { signal: new AbortController().signal } as never;

async function call(name: string, args: Record<string, unknown>) {
  const tool = tools.find((candidate) => candidate.name === name) as
    | { execute: (input: unknown, context: never) => Promise<unknown> }
    | undefined;
  if (!tool) throw new Error(`Missing tool ${name}`);
  const result = (await tool.execute(args, exec)) as { ok?: boolean; [key: string]: unknown };
  console.log(name, JSON.stringify({ ok: result.ok, ...(result.error ? { error: result.error } : {}) }));
  if (result.ok === false) throw new Error(`${name} failed: ${JSON.stringify(result.error)}`);
  return result;
}

async function main() {
  await call('phone_health_check', {});
  await call('phone_case_draft_start', {
    id: 'TC-REC-CALC-001',
    name: '录制生成：计算器 7 乘 8',
    description: 'Recorded from a real-device exploration session.',
    module: '计算器',
    requirementIds: ['DEMO-CALC-001'],
    type: 'smoke',
    tags: ['generated', 'calculator'],
    preconditions: ['已连接测试 Android 设备', '设备已安装 com.miui.calculator'],
  });

  await call('phone_start_app', { packageName: 'com.miui.calculator' });
  await call('phone_wait', { ms: 800 });
  await call('phone_assert_app', { packageName: 'com.miui.calculator', timeoutMs: 3000 });
  await call('phone_tap_text', { text: '清除', exact: true });
  await call('phone_tap_text', { text: '7', exact: true });
  await call('phone_tap_text', { text: '乘', exact: true });
  await call('phone_tap_text', { text: '8', exact: true });
  await call('phone_tap_text', { text: '等于', exact: true });
  await call('phone_assert_text', { text: '= 56', exact: true, timeoutMs: 5000, pollMs: 300 });

  console.log('DRAFT_STATUS', JSON.stringify(recorder.status(), null, 2));
  const finished = await call('phone_case_draft_finish', {
    casePath: 'generated/calculator-from-recording.yaml',
    overwrite: true,
  });
  console.log('CASE_FINISHED', JSON.stringify(finished, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
