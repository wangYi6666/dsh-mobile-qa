# Phase 2 进展报告

日期：2026-12-18  
版本：`dsh-plugin-ai-phone-qa@0.2.1`

## 本阶段已完成

### 1. YAML 测试用例模型

- 新增 `src/cases.ts`。
- 使用 `yaml` 解析 YAML，使用 `zod` 做严格校验。
- 支持用例元数据、优先级、类型、标签、变量、前置条件和步骤。
- 支持 `${variable}` 变量插值。
- 支持动作：`startApp`、`tap`、`tapText`、`swipe`、`inputText`、`keyEvent`、`assertText`、`assertApp`、`sleep`、`screenshot`。
- 每个步骤支持重试、重试间隔、超时和描述。
- 新增真机示例用例 `cases/calculator-7x8.yaml`。

### 2. SQLite 运行持久化

- 新增 `src/store.ts`。
- 使用纯 WASM 的 `sql.js`，不依赖原生 Node ABI 插件。
- 数据表：`runs`、`step_results`、`evidence`。
- 保存 Run 状态、用例信息、步骤状态、耗时、错误、证据路径。
- 插件重启时，将仍在 `running` 的运行标记为 `interrupted`。
- 数据库位置：`<dataDir>/state/ai-phone-qa.sqlite`。

### 3. 顺序执行引擎

- 新增 `src/runner.ts`。
- 运行前解析 YAML、变量和设备序列号。
- 同一设备同一时间只允许一个活动运行。
- 执行动作、等待、断言和重试。
- 失败步骤自动采集：
  - 失败截图。
  - UI XML。
  - logcat。
- 全部通过后自动保存最终截图证据。
- 支持同步运行、后台运行、取消请求和运行状态查询。
- 后台运行在插件进程内持续，聊天窗口不阻塞；插件卸载或重启后的活动运行将按中断处理。

### 4. 运行工具

新增 6 个运行工具：

- `phone_validate_case`
- `phone_run_case`
- `phone_start_run`
- `phone_get_run_status`
- `phone_list_runs`
- `phone_cancel_run`

### 5. 探索录制与用例自动生成

新增：

- `src/recorder.ts`：`CaseRecorder` 草稿录制器。
- `src/recorder-tools.ts`：草稿开始、状态、完成、取消工具。
- `phone_assert_text`、`phone_assert_app`、`phone_wait` 工具。
- 成功的低层手机操作会自动追加到当前草稿。
- 草稿结束时使用 Zod 校验，并写出 YAML。
- 默认要求至少一个断言；无断言保存必须显式传入 `allowNoAssertions=true`。
- 默认不覆盖已有文件，需显式 `overwrite=true`。
- 默认一个插件进程只允许一个活动草稿。
- 输入文本会作为测试数据写入 YAML，文档中已提示不要用于真实密码。

新增工具：

- `phone_assert_text`：等待文本出现，并可在录制时记录 assertText。
- `phone_assert_app`：等待前台应用，并可在录制时记录 assertApp。
- `phone_wait`：等待毫秒并记录 sleep。
- `phone_case_draft_start`
- `phone_case_draft_status`
- `phone_case_draft_finish`
- `phone_case_draft_cancel`

插件工具总数由 16 个增加到 **29 个**。

### 6. 配置

新增 `casesDir` 配置项：

- 为空时默认 `<dataDir>/cases`。
- 支持在 profile 中指定绝对路径。
- `casePath` 可为绝对路径或相对于 `casesDir` 的路径。

## 自动化测试

```text
Test Files  8 passed (8)
Tests       35 passed (35)
```

新增覆盖：

- YAML 解析、默认值、变量插值、非法用例。
- SQLite 写入、查询、重新打开、运行中断标记、列表限制。
- 顺序执行、步骤重试、失败取证、后台取消、设备占用拒绝。
- 运行工具的参数校验和错误路径。
- 草稿录制、断言要求、YAML 生成、拒绝覆盖、取消状态。
- 低层工具成功操作/断言自动进入草稿。
- 插件 apply() 注册 29 个工具及 schema 编译。

## 真机验证

用例：`TC-CALC-001`，`7 × 8 = 56`

真实运行结果：

- Run ID：`run-1797597568746-15b07b4c`
- 设备：Xiaomi 18（WiFi ADB）
- 状态：`passed`
- 步骤：9/9 通过
- 失败数：0
- 步骤总耗时约 17.5 秒，加最终截图约 18 秒
- 结果截图已人工查看，界面显示 `= 56`
- 最终截图证据已保存到 `data/evidence/.../screenshot-*.png`
- 运行记录和步骤已写入 SQLite

关键步骤耗时：

| 步骤 | 动作 | 耗时 |
|---|---|---:|
| 0 | 启动计算器 | 636 ms |
| 1 | sleep 800ms | 808 ms |
| 2 | 断言前台应用 | 191 ms |
| 3 | 点击「清除」 | 2767 ms |
| 4 | 点击「7」 | 2650 ms |
| 5 | 点击「乘」 | 2604 ms |
| 6 | 点击「8」 | 2725 ms |
| 7 | 点击「等于」 | 2623 ms |
| 8 | 断言 `= 56` | 2531 ms |

首版 `tapText` 每次约 2.6～2.8 秒，瓶颈是 Android `uiautomator dump`。这验证了分层识别的重要性：后续加入 OCR、本地定位和操作缓存后，稳定回归应减少 UI dump 次数。

### 探索录制用例验证

真实执行 `scripts/record-case.ts`，通过低层工具录制计算器探索：

- 草稿阶段记录 9 步、2 个断言。
- 生成用例：`cases/generated/calculator-from-recording.yaml`。
- 用例 ID：`TC-REC-CALC-001`。
- 生成文件已用 `parseCaseYaml` 重新读取验证结构。
- 该生成用例随后由 Runner 重新执行：Run `run-1797597864060-cf49cbc7`，状态 `passed`，9/9 步通过。

这验证了以下链路成立：

```text
低层手机工具调用 + 录制草稿
        ↓
自动生成 YAML 用例
        ↓
Runner 读取并执行该用例
        ↓
SQLite Run + 截图/UI 证据
```

## 运行方式

```powershell
pnpm exec tsx scripts/run-case.ts
```

也可以传入其他用例文件名或绝对路径：

```powershell
pnpm exec tsx scripts/run-case.ts path\to\case.yaml
```

## 尚未完成

Phase 2 仍有以下工作：

- AI 自行设计并补充完整测试用例集（当前已可通过录制生成探索用例）。
- 页面关系图与覆盖率分母。
- 操作缓存、选择器沉淀和受控自愈。
- 后台运行的暂停/继续（当前支持取消）。
- 运行断点恢复（当前重启后标记中断）。
- 客户端任务中心 UI。
- Phase 3 测试用例库管理、BUG 清单和客户交付包。

## 下一步

建议顺序：

1. 增加 OCR/本地文本定位，减少 `tapText` 的 UI dump 耗时。
2. 实现操作缓存和选择器保存，让成熟用例在无 UI 树时也能快速定位。
3. 实现客户端任务中心和用例/运行页面。
4. 进入 Phase 3：测试用例库、BUG 清单和 Excel/Word 客户交付包。
   - 基于录制/运行数据整理标准测试用例。
   - 自动补充边界、异常和回归用例。
   - 生成客户交付用 Excel/Word 文档。
