import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AdbClient } from '../src/adb.js';
import { resolveConfig } from '../src/config.js';
import { DefectService } from '../src/defects.js';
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
  deliverablesDir: path.join(root, 'data', 'deliverables'),
});

const runService = new RunService(new AdbClient(config), config);
const defects = new DefectService(runService);

async function main() {
  const created = await defects.create({
    title: '人工确认演示：计算器结果文案需人工复核',
    description: '用于演示缺陷生命周期和交付包集成的人工缺陷，不是真实产品缺陷。',
    caseId: 'TC-CALC-001',
    severity: 'P3',
    status: 'candidate',
    expected: '计算结果 = 56 且页面文案可读',
    actual: '结果正确，但需人工确认显示是否满足视觉验收',
    steps: '1. 打开计算器\n2. 输入 7 × 8\n3. 查看结果',
    analysis: '人工创建的演示记录，仅用于验证 BUG 存储、状态更新和交付包集成。',
  });
  const confirmed = await defects.update({ id: created.defect.id, status: 'confirmed' });
  console.log(JSON.stringify({ created, confirmed }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => runService.dispose());
