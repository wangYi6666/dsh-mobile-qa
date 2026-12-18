# dsh-plugin-ai-phone-qa

DeepSeek Harness（DSH）的 AI 真机测试插件。当前仓库已完成 **Phase 1 核心**、**Phase 2 运转引擎与探索录制**、**Phase 3 客户交付包与缺陷生命周期**、**Phase 4 包级性能采集**，并实现了 **需求导入、用例草稿生成、白盒覆盖率导入与白盒测试执行**、**客户端快速开始设置页**、**带视觉校验的 tapText 操作缓存**、**缓存 resourceId 的受控自愈**、**客户端任务中心数据接入**、**客户端无线调试配对/连接/断开、任务取消与设备状态展示**、**多设备并发执行同一用例**、**Windows 内置 OCR 文本定位与点击**、**UI 不可用时的自动 OCR 回退**，以及 **基于 WebDriverAgent 的 iOS 节点客户端**。

插件包名：`dsh-plugin-ai-phone-qa`  
Cordis 插件 id：`ai-phone-qa`  
完整开发计划：[docs/DEVELOPMENT_PLAN.md](docs/DEVELOPMENT_PLAN.md)  
Phase 1 实现与真机验证报告：[docs/PHASE1_REPORT.md](docs/PHASE1_REPORT.md)  
Phase 2 进展报告：[docs/PHASE2_REPORT.md](docs/PHASE2_REPORT.md)  
Phase 3 客户交付包报告：[docs/PHASE3_REPORT.md](docs/PHASE3_REPORT.md)  
Phase 4 性能采集报告：[docs/PHASE4_REPORT.md](docs/PHASE4_REPORT.md)  
需求导入与追踪报告：[docs/REQUIREMENTS_REPORT.md](docs/REQUIREMENTS_REPORT.md)  
白盒覆盖率报告：[docs/WHITEBOX_REPORT.md](docs/WHITEBOX_REPORT.md)  
客户端设置页报告：[docs/CLIENT_UI_REPORT.md](docs/CLIENT_UI_REPORT.md)  
操作缓存报告：[docs/OPERATION_CACHE_REPORT.md](docs/OPERATION_CACHE_REPORT.md)  
任务中心报告：[docs/TASK_CENTER_REPORT.md](docs/TASK_CENTER_REPORT.md)  
无线调试配对报告：[docs/PAIRING_REPORT.md](docs/PAIRING_REPORT.md)  
多设备执行报告：[docs/MULTI_DEVICE_REPORT.md](docs/MULTI_DEVICE_REPORT.md)  
OCR 报告：[docs/OCR_REPORT.md](docs/OCR_REPORT.md)  
iOS WebDriverAgent 报告：[docs/IOS_WDA_REPORT.md](docs/IOS_WDA_REPORT.md)

## 当前能力

- 原生 DeepSeek Harness 插件（通过 DSH 的 Cordis 工具机制注册工具，不依赖外部 Web 服务）。
- 自动使用 Google 官方 ADB Platform Tools。
- 列出设备、发现 mDNS 无线调试服务、连接/断开无线设备。
- 读取设备型号、系统、SDK、分辨率、密度。
- 截取真机屏幕并保存为 PNG 证据。
- 导出 UI 层级 XML，提取可点击文本、描述、ID、边界和中心点。
- 按屏幕坐标点击。
- 通过可见文本/描述定位并点击 UI 元素。
- 滑动、按键、ASCII 文本输入。
- 启动应用，读取当前前台应用和 Activity。
- 采集最近 logcat 并保存为日志证据。
- YAML 测试用例解析和 Zod 校验，支持变量插值。
- 顺序执行动作：启动应用、点击、文本点击、滑动、输入、按键、等待、文本断言、前台应用断言、截图。
- 步骤重试、失败截图/UI/logcat 自动取证。
- SQLite（sql.js/WASM）持久化 Run、步骤结果和证据。
- 前台同步运行、后台运行、运行状态查询、运行列表和取消请求。
- 探索录制：调用 `phone_case_draft_start` 后，成功的手机操作和断言会自动追加到草稿，`phone_case_draft_finish` 可校验并生成 YAML 用例。
- 录制草稿强制要求至少一个文本/应用断言，避免生成没有预期结果的用例。
- 客户交付包：读取用例库和运行记录，生成 Word 测试计划/总结报告、Excel 测试用例/执行记录/缺陷清单/需求矩阵、YAML 自动化脚本、证据附件和 ZIP。
- 缺陷管理：手建缺陷、从失败运行生成缺陷、指纹去重、失败证据关联、严重等级、生命周期状态和交付包集成。
- 性能采集：从 dumpsys 采集包级 PSS/RSS/Swap、CPU、帧/Janky 和帧/GPU 百分位，持久化样本并生成交付报告（明确包级归因限制）。

已在 Xiaomi 18（Android 17 / HyperOS 4.0.6）上通过 WiFi 真机验证：设备信息、截图、UI 层级、`phone_tap_text`、滑动、按键、文本输入、应用启动、当前应用读取、logcat 采集，第一条 YAML 用例 `TC-CALC-001`（7×8=56）完整通过（9 步、约 17 秒）；录制探索生成的 `TC-REC-CALC-001` 也通过该用例文件重新执行成功（9 步）。

## 尚未包含

当前已完成无界面核心和首版运行引擎，以下仍属于后续阶段：

- 客户端任务启动/停止按钮和实时日志流。
- AI 自行设计并补充完整测试用例集（当前已将探索操作录制为 YAML）。
- 页面关系图、选择器沉淀和更完整的自愈状态机（当前已实现视觉缓存、resourceId 自愈和 UI dump 回退）。
- 后台运行断点恢复、暂停/继续的完整协作式状态机。
- BUG 状态转换规则校验、缺陷去重的人工审核流程和修复后自动回归关联。
- 小程序内部 `wx.getPerformance`/自定义埋点（当前性能数据为 Android 包级，不是小程序级归因）。
- 由 AI/测试人员完善需求用例草稿（当前已支持生成可编辑骨架和占位断言）。
- 覆盖率阈值、增量覆盖率和按需求追踪覆盖率。
- iOS 真机验证（WebDriverAgent 客户端已实现，尚未在真实 iOS 设备上验证）、任务启动/停止和实时日志。
- 任务启动/停止、实时日志和完整自愈状态机。
- 真机视频录制（当前提供截图、UI XML 和 logcat）。

## 环境要求

- Windows 10/11（当前率先支持 Windows；核心基于 Node，后续扩展 macOS/Linux）。
- Node.js 20 或更新版本。
- DeepSeek Harness 0.2.1-rc.5（开发依赖锁定到本版本）。
- Android 真机，建议使用测试设备和测试账号。
- Google 官方 Android Platform Tools。

## 开发和测试

```powershell
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

### 安装 ADB

```powershell
pnpm bootstrap:adb
```

如果不使用脚本，也可以手工安装 Android Platform Tools，并在插件配置中填写 `adbPath`。

### 安装到 DeepSeek Harness profile

将当前目录作为一个 bundle 安装到独立的测试 profile：

```powershell
dsh plugin --profile ai-phone-qa-test add -w D:\ai-phone-qa
```

> 某些 pnpm 版本会提示 `ERR_PNPM_ADDING_TO_ROOT`，此时需要使用 `-w`。安装完成后，DSH 会把 `dsh-plugin-ai-phone-qa` 追加到该 profile 的 bundle 列表。

安装后检查组合配置：

```powershell
dsh --profile ai-phone-qa-test --dump-config
```

确认输出中包含 `# == dsh-plugin-ai-phone-qa` 和 `id: ai-phone-qa`。重启/启动对应 DSH profile 后，工具会出现在 AI 的工具列表中。

### 配置示例

可以在 profile 的 `cordis.patch.yml` 中覆盖插件配置：

```yaml
- id: ai-phone-qa
  name: dsh-plugin-ai-phone-qa
  config:
    adbPath: 'D:\ai-phone-qa\.tools\platform-tools\adb.exe'
    defaultDevice: ''
    dataDir: 'D:\ai-phone-qa\data'
    casesDir: 'D:\ai-phone-qa\cases'
    deliverablesDir: 'D:\ai-phone-qa\data\deliverables'
    requirementsDir: 'D:\ai-phone-qa\requirements'
    commandTimeoutMs: 20000
    allowUnicodeViaAdbKeyboard: false
    adbKeyboardPackage: 'com.android.adbkeyboard'
    tapTextCache: true
    tapTextCacheTtlMs: 1800000
    iosWdaBaseUrl: 'http://127.0.0.1:8100'
    iosWdaTimeoutMs: 30000
```

所有配置字段：

| 字段 | 默认值 | 说明 |
|---|---|---|
| `adbPath` | 空 | ADB 可执行文件路径；为空时依次查找插件数据目录、Android SDK 环境变量和 PATH |
| `defaultDevice` | 空 | 工具未传入 `serial` 时使用的设备序列号 |
| `dataDir` | `~/.ai-phone-qa` | 截图、UI XML、日志、临时文件、运行数据库和默认用例目录 |
| `casesDir` | `<dataDir>/cases` | YAML 测试用例目录；不传绝对 `casePath` 时按此目录解析 |
| `deliverablesDir` | `<dataDir>/deliverables` | 客户交付包输出目录 |
| `requirementsDir` | `<dataDir>/requirements` | 需求文件目录；相对 `filePath` 按此目录解析 |
| `commandTimeoutMs` | `20000` | 单次 ADB 命令超时时间 |
| `allowUnicodeViaAdbKeyboard` | `false` | 是否允许通过 ADBKeyboard 输入中文/Unicode |
| `adbKeyboardPackage` | `com.android.adbkeyboard` | ADBKeyboard 的包名 |
| `tapTextCache` | `true` | 是否复用经过前景页面和截图指纹校验的 `tapText` 坐标 |
| `tapTextCacheTtlMs` | `1800000` | 缓存最大年龄，默认 30 分钟 |
| `iosWdaBaseUrl` | `http://127.0.0.1:8100` | 外部启动的 WebDriverAgent HTTP 地址 |
| `iosWdaTimeoutMs` | `30000` | WebDriverAgent 请求超时时间 |

## 真机接入

### 1. 开启 Android 无线调试

在测试手机的开发者选项中打开「无线调试」，进入无线调试详情页。

### 2. 本地配对（不要把配对码发给模型）

配对码不作为模型参数传给任何 MCP 工具，避免配对密钥进入聊天记录。可使用：

- Web 设置页的 **AI 真机测试 > 无线调试配对与连接** 表单。配对码通过本机浏览器直接提交给 Host，不进入聊天内容。
- 本地脚本：

```powershell
pnpm pair:device
```

脚本会提示输入配对弹窗中的 `IP:端口` 和 6 位配对码，然后调用 ADB 配对。配对码保留在本地终端，不经过 AI 模型。

### 3. 连接设备

配对完成后，用 `phone_connect_device` 工具连接无线调试详情页显示的 `IP:端口`。例如：

```text
phone_connect_device { "address": "192.168.1.20:37633" }
```

如果 profile 配置了 `defaultDevice`，后续工具可以省略 `serial`；如果只连接了一台设备，也会自动选中。

### 4. Unicode 输入

基础 `phone_input_text` 仅支持可打印 ASCII，空格会被转换为 Android input text 所需的 `%s`。中文/Unicode 输入需要：

1. 在测试设备上安装并启用受信任的 ADBKeyboard 兼容输入法；
2. 将该输入法设为默认输入法；
3. 将配置中的 `allowUnicodeViaAdbKeyboard` 设为 `true`。

否则工具会返回 `UNICODE_INPUT_UNSUPPORTED`，不会偷偷改变设备输入法。

## 工具列表

| 工具 | 用途 |
|---|---|
| `phone_health_check` | 检查 ADB、启动 ADB server、列设备 |
| `phone_list_devices` | 列出设备状态、型号和连接方式 |
| `phone_discover_services` | 发现 mDNS 无线调试端点 |
| `phone_connect_device` | 连接无线调试地址 |
| `phone_disconnect_device` | 断开无线调试地址 |
| `phone_get_device_info` | 读取型号、系统、分辨率、密度 |
| `phone_screenshot` | 截取屏幕并保存 PNG 证据 |
| `phone_dump_ui` | 导出 UI XML 并返回可交互元素 |
| `phone_tap` | 点击原始屏幕坐标 |
| `phone_tap_text` | 根据文本/描述定位并点击元素 |
| `phone_swipe` | 滑动屏幕 |
| `phone_input_text` | 输入文本 |
| `phone_keyevent` | 发送 HOME/BACK/ENTER 等按键 |
| `phone_start_app` | 启动应用 |
| `phone_current_app` | 获取当前前台应用和 Activity |
| `phone_collect_logcat` | 采集并保存 logcat |
| `phone_assert_text` | 轮询等待文本出现；录制时写入 assertText |
| `phone_assert_app` | 轮询等待前台应用；录制时写入 assertApp |
| `phone_wait` | 等待指定毫秒；录制时写入 sleep |
| `phone_ocr_image` | 用 Windows 内置 OCR 识别已有 PNG 图片 |
| `phone_ocr_screenshot` | 截取 Android 屏幕并执行 OCR |
| `phone_ocr_tap_text` | 用 OCR 按文本定位并点击屏幕坐标 |

iOS WebDriverAgent 工具：

| 工具 | 用途 |
|---|---|
| `ios_wda_status` | 读取 WebDriverAgent 的 `/status` 状态 |
| `ios_wda_screenshot` | 通过 WebDriverAgent 拍摄 iOS 截图 |
| `ios_wda_tap_text` | 通过 WebDriverAgent 查找 iOS 元素并按文本点击 |

探索录制工具：

| 工具 | 用途 |
|---|---|
| `phone_case_draft_start` | 开始录制探索过程，设置用例 ID、名称、标签和前置条件 |
| `phone_case_draft_status` | 查看当前草稿、步骤数和断言数 |
| `phone_case_draft_finish` | 校验并保存 YAML 用例，默认要求至少一个断言 |
| `phone_case_draft_cancel` | 放弃当前草稿 |

除 `phone_health_check`、`phone_list_devices`、`phone_discover_services` 外，设备类工具都接受可选的 `serial` 参数。

运行测试用例工具：

| 工具 | 用途 |
|---|---|
| `phone_validate_case` | 加载并校验 YAML 用例，返回解析摘要和解析后的路径 |
| `phone_run_case` | 同步执行用例并等待完成，返回 Run、步骤和证据 |
| `phone_run_case_multi` | 在多个 Android 设备上并发执行同一用例并返回逐设备结果 |
| `phone_start_run` | 后台启动用例，立即返回 `runId` |
| `phone_get_run_status` | 查询运行状态、步骤详情和证据 |
| `phone_list_runs` | 列出最近运行记录 |
| `phone_cancel_run` | 请求取消当前活动的运行 |

### 多设备执行

```text
phone_run_case_multi({
  casePath: "calculator-7x8.yaml",
  serials: ["192.168.1.20:5555", "192.168.1.21:5555"]
})
```

行为：

- 先校验用例，再对设备列表去重。
- 最多同时执行 8 台设备。
- 每个设备拥有独立 runId、步骤和证据。
- 单台设备失败不会阻断其他设备。
- 返回 `passed`、`failed`、`allPassed` 和逐设备结果/错误。
- 同一设备已有活动运行时由现有执行器返回 `DEVICE_BUSY`。

当前多设备能力覆盖同一用例并发执行；尚未实现跨设备用例分配、设备矩阵配置和 UI 上的多设备启动按钮。

交付物生成工具：

| 工具 | 用途 |
|---|---|
| `phone_generate_deliverables` | 根据测试用例和持久化运行生成测试计划、用例库、执行记录、缺陷清单、总结报告、需求矩阵、证据附件和 ZIP 交付包 |

缺陷管理工具：

| 工具 | 用途 |
|---|---|
| `phone_create_defect` | 手动创建缺陷，支持严重等级、状态、预期/实际、步骤和证据 |
| `phone_create_defect_from_run` | 从失败运行的失败步骤生成缺陷，自动关联用例、预期、复现步骤和失败证据 |
| `phone_list_defects` | 按状态、严重等级、用例过滤缺陷 |
| `phone_get_defect` | 查询缺陷详情 |
| `phone_update_defect` | 更新缺陷标题、等级、状态、结果、证据或分析 |

性能工具：

| 工具 | 用途 |
|---|---|
| `phone_collect_performance` | 采集指定 Android 包的 PSS/RSS/Swap、CPU、帧率统计和百分位性能快照 |
| `phone_list_performance` | 按包名、设备、Run、用例查询持久化性能采样 |

需求工具：

| 工具 | 用途 |
|---|---|
| `phone_import_requirements` | 导入 YAML/JSON/Markdown/文本需求文件，按需求 ID 新增或更新 |
| `phone_list_requirements` | 列出已导入需求 |
| `phone_get_requirement` | 查询需求描述和验收标准 |
| `phone_generate_case_drafts` | 为未覆盖需求生成可编辑的 YAML 用例草稿 |

白盒覆盖率工具：

| 工具 | 用途 |
|---|---|
| `phone_import_coverage` | 导入 Istanbul/Jest/Vitest 的 `coverage-summary.json` |
| `phone_list_coverage` | 查询持久化覆盖率快照 |
| `phone_run_project_tests` | 执行项目 `package.json` 中已定义的测试脚本并持久化结果 |
| `phone_list_project_test_runs` | 查询持久化白盒测试运行 |

## 用例示例和运行

仓库包含 [cases/calculator-7x8.yaml](cases/calculator-7x8.yaml)，它使用 Xiaomi 计算器验证 `7 × 8 = 56`。在本地开发环境可以运行：

```powershell
pnpm exec tsx scripts/run-case.ts
```

该命令将：

- 连接当前 Android 设备。
- 加载并解析 YAML 用例。
- 依次执行启动应用、清理、点击数字/运算符、等待、断言。
- 将每一步、截图、UI XML 和最终截图保存到 SQLite 与证据目录。
- 输出 Run 状态、步骤耗时和证据路径。

运行数据保存在：

```text
<dataDir>/state/ai-phone-qa.sqlite
```

YAML 字段说明：

```yaml
id: TC-CALC-001              # 用例唯一 ID
name: 计算器 7 乘 8 等于 56
priority: P2                 # P0/P1/P2/P3
type: smoke                  # functional/smoke/regression/ui/boundary/negative/performance
variables:
  first: "7"
steps:
  - action: startApp
    packageName: com.miui.calculator
  - action: sleep
    ms: 800
  - action: tapText
    text: "${first}"
    exact: true
    retry: 1
  - action: assertText
    text: "= 56"
    timeoutMs: 5000
    pollMs: 300
```

已支持动作：

| action | 参数 | 说明 |
|---|---|---|
| `startApp` | `packageName`、可选 `activity` | 启动应用 |
| `tap` | `x`、`y` | 点击坐标 |
| `tapText` | `text`、可选 `exact`、`index` | 通过 UI 文本/描述定位并点击 |
| `swipe` | `x1`、`y1`、`x2`、`y2`、可选 `durationMs` | 滑动 |
| `inputText` | `text` | 输入文本 |
| `keyEvent` | `key` | 发送按键 |
| `assertText` | `text`、可选 `exact`、`timeoutMs`、`pollMs` | 轮询 UI 文本断言 |
| `assertApp` | `packageName`、可选 `timeoutMs`、`pollMs` | 断言前台应用 |
| `sleep` | `ms` | 等待 |
| `screenshot` | 无 | 截图并保存证据 |

步骤通用字段：`description`、`timeoutMs`、`retry`、`retryDelayMs`。

## 探索录制自动生成 YAML

使用方式：

```text
1. phone_case_draft_start({ id, name, tags, preconditions })
2. phone_start_app / phone_tap_text / phone_input_text / phone_swipe ...
3. phone_assert_app / phone_assert_text 记录并验证预期结果
4. phone_case_draft_finish({ casePath?, overwrite? })
```

录制期间，以下工具成功执行后会自动追加到草稿：

- `phone_start_app`
- `phone_tap`
- `phone_tap_text`
- `phone_swipe`
- `phone_input_text`
- `phone_keyevent`
- `phone_wait`
- `phone_assert_text`
- `phone_assert_app`

不会记录以下观察/环境类工具：健康检查、设备列表、截图、UI dump、当前应用读取、logcat 等。

默认要求草稿中至少有一个 `assertText` 或 `assertApp`，否则 `phone_case_draft_finish` 返回 `DRAFT_NO_ASSERTIONS`。确实需要保存无断言草稿时，必须显式传入 `allowNoAssertions=true`。

示例：

```powershell
pnpm exec tsx scripts/record-case.ts
```

该脚本使用真实工具调用完成一次计算器探索，并生成 [cases/generated/calculator-from-recording.yaml](cases/generated/calculator-from-recording.yaml)。生成的用例已再用 `scripts/run-case.ts` 执行验证通过。

限制：

- 当前每个插件进程同时只支持一个活动草稿。
- 录制时记录成功操作，失败操作不会进入草稿。
- 操作之间的等待需要 AI 主动使用 `phone_wait` 或通过 `assertText`/`assertApp` 轮询；不会自动推断 AI 的思考时间。
- 输入文本会作为本地测试数据写入 YAML；不要把真实密码放入录制草稿。

## 客户端设置页与任务中心

Web GUI 的“设置”中新增 **AI 真机测试** 区域，显示：

- 插件版本。
- 任务中心：用例、运行、缺陷、需求、性能、覆盖率、白盒运行数量和最近数据。
- 最近运行、最近缺陷、最近交付包。
- ADB 设备列表和 mDNS 发现服务。
- Android 真机连接步骤。
- YAML 用例录制和执行入口说明。
- 交付包、缺陷、需求工具说明。
- 当前配置项与限制。

任务中心数据接口：

```text
GET /ai-phone-qa/summary
```

设备操作接口：

```text
POST /ai-phone-qa/device-action
Content-Type: application/json

{ "type": "pair", "address": "192.168.1.20:37123", "code": "123456" }
{ "type": "connect", "address": "192.168.1.20:5555" }
{ "type": "disconnect", "address": "192.168.1.20:5555" }
```

- 只接受 JSON 请求体，限制 32 KB。
- 配对码由浏览器直接提交给本机 Host，不作为模型参数，也不写入日志或数据库。

任务操作接口：

```text
POST /ai-phone-qa/task-action
Content-Type: application/json

{ "type": "cancel", "runId": "run-..." }
```

- 只支持取消当前活动运行。
- 三个接口都通过 `ctx.webServer.register` 注册并声明 `auth: 'required'`；最终访问控制由 DSH 部署配置决定。
- 接口只返回聚合数据、设备操作结果和运行取消结果，不返回 ADB 密钥或凭据。

该页面由根目录 `client.js` 以 DSH 客户端模块格式提供，并在 `package.json` 中声明：

```json
"dsh": {
  "client": {
    "platform": "web",
    "inject": ["@deepseek-ai/dsh-client-ui-settings"]
  }
}
```

当前任务中心已读取 SQLite、本地交付目录和 ADB 设备状态，并提供无线调试配对、连接、设备断开和运行取消按钮；任务启动/停止按钮和实时日志流尚未实现。页面仍保留快速开始说明。

## iOS WebDriverAgent 节点

插件通过外部启动的 WebDriverAgent（WDA）HTTP 接口支持 iOS 节点：

```text
ios_wda_status({})
ios_wda_screenshot({})
ios_wda_tap_text({ text: "登录", exact: true })
```

前置条件：

- 在 Mac 或可运行 WDA 的环境中启动 WebDriverAgent。
- 将 WDA HTTP 端口转发到本机，例如 `http://127.0.0.1:8100`。
- 在插件配置中设置 `iosWdaBaseUrl`。

实现：

- `GET /status`：健康状态。
- `POST /session`：创建 WebDriver 会话，并复用会话。
- `POST /session/{id}/elements`：用 predicate string 按 `label`、`name`、`value` 查找。
- `POST /session/{id}/element/{elementId}/click`：点击元素。
- `GET /session/{id}/screenshot`：保存截图到 `dataDir/evidence/ios`。

限制：

- 需要自行安装、签名和启动 WebDriverAgent；插件不负责 WDA 的构建和启动。
- 当前仅实现状态、截图和按文本点击；尚未实现完整 iOS 用例执行、运行数据库和交付包集成。
- 尚未在真实 iOS 设备上验证；测试使用 simulated WebDriverAgent HTTP 响应。

## OCR 文本定位

当前 OCR 使用 Windows 内置 `Windows.Media.Ocr`，适用于 Android 截图或本地 PNG：

```text
phone_ocr_image({ imagePath: "D:/evidence/screenshot.png" })
phone_ocr_screenshot({ serial: "192.168.1.20:5555" })
phone_ocr_tap_text({ text: "计算", serial: "192.168.1.20:5555" })
```

实现：

- `scripts/ocr-windows.ps1` 调用 Windows OCR。
- OCR 返回文本、逐行文本、每个词的坐标和宽高。
- 匹配时会忽略空白字符，支持中文 OCR 常见的“计 算”这类分词。
- 点击按词级边界计算中心，而不是整行中心。
- 支持 `exact`、`index` 和 `serial` 参数。
- `phone_tap_text` 的自动回退顺序：视觉缓存 → UI dump → 缓存 resourceId 自愈 → OCR 截图回退。
- OCR 回退结果会写入步骤 details，并把 OCR 截图作为 `ocr-screenshot` 证据。

限制：

- 仅在 Windows 上可用，需要系统安装对应的 OCR 语言包（当前机器为 `zh-Hans-CN`）。
- OCR 回退只在 UI dump 失败或文本无法定位时触发，正常 UI 路径不会额外 OCR。
- 不替代 `phone_assert_text` 的等待/轮询断言流程。
- 分辨率、缩放、模糊文字和复杂背景会降低准确率。

本地验证：

```powershell
pnpm exec tsx scripts/ocr-demo.ts [imagePath] [text]
```

## 操作缓存与快速点击

`phone_tap_text` 支持坐标缓存：

1. 首次点击时通过 UI dump 找到目标，并同时记录当前包名/Activity、目标坐标、16×16 平均哈希（全屏 + 目标区域）。
2. 再次点击同一文本目标时，先检查：
   - 缓存未过期；
   - 当前前台包名/Activity 与缓存一致；
   - 截图分辨率一致；
   - 全屏哈希距离不超过 16/256，目标区域哈希距离不超过 8/256。
3. 全部通过后直接点击缓存坐标，不再执行 UI dump。
4. 任一检查失败则回退到正常的 UI dump 查找，并在成功后更新缓存。
5. 如果 UI dump 成功但目标文本已消失，且缓存中存在 resourceId，则会在当前 UI dump 中查找相同 resourceId + className 的唯一节点；唯一匹配时执行自愈点击。

缓存位置：

```text
<dataDir>/operation-cache.json
```

结果字段：

```json
{
  "cache": {
    "hit": true,
    "score": 0,
    "ageMs": 12345
  }
}
```

限制：

- 这是基于视觉相似度的保守缓存，不是页面语义理解；动态页面可能因哈希变化而回退。
- 如果目标文本位置发生变化但整体界面视觉相似度仍在阈值内，存在点击旧坐标的理论风险。
- 缓存不跨设备共享；换设备、分辨率变化或 Activity 变化会失效。
- 首次点击会额外进行一次截图和当前应用读取以写入缓存，因此首次可能更慢。
- 自愈只使用缓存 resourceId + className 的唯一节点，不做模糊文本匹配。
- 可通过 `tapTextCache=false` 完全关闭缓存和选择器自愈。

## 白盒覆盖率与测试执行

支持两条路径：

### 1. 导入已有覆盖率报告

1. 在目标项目中使用 Jest/Vitest 生成 `json-summary` 报告：
   - Vitest：`vitest run --coverage --coverage.reporter=json-summary`
   - Jest：`jest --coverage --coverageReporters=json-summary`
2. 导入：
   ```text
   phone_import_coverage({
     projectRoot: "D:/your-project",
     summaryFile: "coverage/coverage-summary.json"
   })
   phone_list_coverage({ projectName: "你的项目名" })
   ```

### 2. 执行项目测试脚本

```text
phone_run_project_tests({
  projectRoot: "D:/your-project",
  scriptName: "test",
  args: ["--coverage", "--coverage.reporter=json-summary"],
  coverage: true,
  timeoutMs: 120000
})
phone_list_project_test_runs({ projectName: "你的项目名" })
```

行为与安全边界：

- 只允许执行项目 `package.json` 中已经定义的脚本，脚本名必须存在。
- 参数只接受字母、数字和 `_./:=,@+-[]`，不接受 shell 元字符。
- 自动识别 `pnpm-lock.yaml`、`yarn.lock`，否则使用 `npm`。
- 默认超时 120 秒；超时会终止测试进程并返回 `WHITEBOX_TIMEOUT`。
- 测试退出码为 0 时默认导入 `coverage/coverage-summary.json`，也可关闭 `coverage`。
- 每次运行保存项目名、脚本、参数、命令、退出码、耗时、输出尾部和覆盖率快照 ID。
- 该工具会执行本地项目代码；只应对允许执行的项目使用。

存储内容：

- 项目名、项目根目录、摘要文件路径和采集时间。
- 行、语句、函数、分支覆盖率。
- 覆盖文件数量。
- 白盒测试运行记录。

交付包集成：

- 已导入覆盖率快照时，生成 `10_白盒覆盖率报告.docx` 和 `11_白盒覆盖率数据.xlsx`。
- 覆盖率报告中明确标注数据来源与使用限制。

限制：

- 需要项目自己安装覆盖率工具并生成报告。
- 尚未实现覆盖率阈值、增量覆盖率和按需求追踪覆盖率。
- 小程序源码需要确认覆盖率工具使用的是编译前源码或可解释的 source map。

## 需求导入与追踪

支持的格式：

- YAML/JSON：
  - `id`、`title`、可选 `description`、`acceptanceCriteria`、`priority`。
  - 顶层对象包含 `requirements` 数组。
- Markdown/文本：
  - 使用标题，例如 `## REQ-LOGIN-001 登录功能`。
  - 也支持纯文本行，例如 `REQ-LOGIN-001 登录功能`。
  - 标题下普通段落作为描述。
  - “验收标准”/“acceptance criteria”下的 `- ` 列表项作为验收标准。
  - 标题 ID 需包含数字或使用方括号形式，如 `## [REQ-1] 登录`。
- Word `.docx`：使用 mammoth 提取文本后按上述文本规则解析。
- PDF `.pdf`：使用 pdf-parse 提取文本后按上述文本规则解析。
- 旧版 `.doc` 暂不支持，需先转换为 `.docx`、PDF、Markdown 或 YAML。

导入：

```text
phone_import_requirements({ filePath: "calculator-requirements.yaml" })
phone_list_requirements({ limit: 100 })
phone_get_requirement({ requirementId: "DEMO-CALC-001" })
```

示例文件：[requirements/calculator-requirements.yaml](requirements/calculator-requirements.yaml)

本地导入脚本：

```powershell
pnpm exec tsx scripts/import-requirements.ts
```

追踪规则：

- YAML 测试用例通过 `requirementIds` 关联需求。
- 交付包 `06_需求追踪矩阵.xlsx` 同时列出已导入需求（包括无用例覆盖的需求）和用例中引用的需求 ID。
- 未关联任何需求的用例归入“未关联需求”。
- 当前不解析旧版 `.doc` 文件。
- 草稿工具只生成可编辑骨架，不自动编写完整业务步骤；AI/测试人员需要补充步骤和替换占位断言。

用例草稿：

```text
phone_generate_case_drafts({ requirementIds: ["REQ-..."] })
phone_generate_case_drafts({})   # 当 requirementIds 省略时，只处理未被真实用例覆盖的需求
```

- 草稿保存到 `<casesDir>/drafts/TC-<requirementId>.yaml`。
- 草稿包含 requirementIds、screenshot 占位步骤和“待补充预期结果”占位断言。
- 计算覆盖时会忽略草稿用例；不会把草稿误认为真实覆盖。
- 不会覆盖同 ID 的非草稿用例；`overwrite=true` 只用于重新生成草稿文件。

## 性能采集

当前实现的是 **Android 包级性能快照**，数据来自：

- `dumpsys meminfo <package>`：PSS、RSS、Swap PSS。
- `dumpsys gfxinfo <package>`：累计帧数、Janky 比例、帧耗时和 GPU 百分位。
- `dumpsys cpuinfo`：目标包及其子进程的瞬时 CPU 百分比。

调用：

```text
phone_collect_performance({
  packageName: "com.miui.calculator",
  label: "计算器结果页"
})
phone_list_performance({ packageName: "com.tencent.mm", limit: 20 })
```

数据和限制：

- 采样结果写入 SQLite 的 `performance_samples` 表。
- 交付包存在性能样本时，会生成 `08_性能分析报告.docx` 和 `09_性能采样数据.xlsx`。
- 微信整体进程 `com.tencent.mm` 的内存/CPU 不能直接等同于某个小程序。
- `gfxinfo` 是累计统计，样本之间应比较增量或固定场景前后采样。
- 尚未强制建立版本基线和自动阈值回归；需要结合 `wx.getPerformance`/测试构建埋点补充小程序级首屏、启动和接口性能。

本地验证：

```powershell
pnpm exec tsx scripts/performance-demo.ts
```

## 缺陷生命周期管理

缺陷记录存储在同一个 SQLite 数据库中，字段包括：

- 缺陷编号（`BUG-0001` 递增）。
- 标题、描述、严重等级（P0-P3）、状态。
- 用例、运行、步骤、设备、预期结果、实际结果、复现步骤。
- 证据路径、分析、来源（manual/run）、指纹、创建/更新时间。

状态：

```text
candidate -> confirmed -> fixed -> verified -> closed
        \-> rejected / duplicate
```

当前实现：

- 手工创建缺陷。
- 从失败运行和失败步骤自动生成缺陷。
- 使用 fingerprint 防止同一缺陷重复创建，`allowDuplicate=true` 可强制创建。
- 缺陷清单可过滤状态、严重等级和用例。
- 可更新状态、严重等级、结果和分析。
- 交付包会合并持久化缺陷与失败步骤候选；同一 Run + 步骤已有持久化缺陷时不再重复生成候选。

尚未强制状态流转规则（例如 `verified` 只能由 `fixed` 进入），也尚未提供人工确认 UI；状态值会被校验为允许集合。

调用示例：

```text
phone_create_defect({
  title: "提交订单按钮无响应",
  caseId: "TC-ORDER-001",
  severity: "P1",
  expected: "提交后出现支付确认页",
  actual: "点击后页面无变化"
})

phone_create_defect_from_run({ runId: "run-..." })
phone_update_defect({ defectId: "BUG-0001", status: "confirmed" })
phone_list_defects({ status: "confirmed", limit: 50 })
```

## 客户交付包自动生成

调用：

```text
phone_generate_deliverables({
  projectName: "商城小程序",
  version: "v1.0.0",
  runIds: ["run-..."],        // 省略则使用最近 limit 条运行
  limit: 10,
  includeEvidence: true,
  outputName: "商城小程序_测试交付包"
})
```

生成目录示例：

```text
商城小程序_AI真机测试交付包_v1.0.0/
├── 01_测试计划.docx
├── 02_测试用例.xlsx
├── 03_测试执行记录.xlsx
├── 04_缺陷清单.xlsx
├── 05_测试总结报告.docx
├── 06_需求追踪矩阵.xlsx
├── 07_自动化脚本/cases/
├── evidence/<runId>/
├── README.md
├── manifest.json
└── ...
```

同时会生成一个同名 `.zip` 包。

边界说明：

- 缺陷清单优先使用数据库中的持久化缺陷（包含人工创建、从失败步骤创建和状态更新）；对于尚未持久化的失败步骤，会补充状态为“待确认”的自动候选。交付前仍需人工审核和定级。
- 需求追踪矩阵合并已导入需求和用例的 `requirementIds`；未填写该字段的用例会显示为“未关联需求”。
- 测试用例和总结报告是自动生成的交付草稿，仍需测试负责人审核。
- 性能报告和覆盖率报告仅在已导入性能样本/覆盖率快照时生成。
- 当前交付包不包含 iOS 运行结果；iOS WebDriverAgent 工具尚未接入 Android Run 数据库。

本地验证命令：

```powershell
pnpm exec tsx scripts/generate-deliverables.ts
```

## 证据保存

默认保存到 `dataDir/evidence/<日期>/<设备序列号>/`：

- `screenshot-*.png`：屏幕截图。
- `ui-*.xml`：UI 层级。
- `logcat-*.log`：日志。

证据文件不会自动上传；是否使用云端模型查看截图由 DSH 的模型配置和用户决定。

## 真机开发脚本

当前工作区保留了几个仅用于 Phase 1 验证的脚本，它们会操作测试手机，不应当作为产品自动测试流程依赖：

```powershell
pnpm dev                              # 健康检查、设备信息、截图、UI、当前应用
pnpm exec tsx scripts/verify-controls.ts   # 启动计算器、读取页面、HOME、logcat
pnpm exec tsx scripts/verify-tap.ts        # tapText 计算 7×8=56、滑动、HOME
pnpm exec tsx scripts/verify-input.ts      # 设置搜索框输入 WLAN
pnpm exec tsx scripts/probe-settings.ts    # 查看设置页 UI 元素
pnpm exec tsx scripts/run-case.ts          # 执行 cases/calculator-7x8.yaml 并写入 SQLite
pnpm exec tsx scripts/record-case.ts       # 真实探索录制并生成 YAML 用例
pnpm exec tsx scripts/generate-deliverables.ts  # 根据用例与运行记录生成客户交付包
pnpm exec tsx scripts/defect-demo.ts       # 创建并确认一个缺陷生命周期演示记录
pnpm exec tsx scripts/performance-demo.ts  # 真机采集包级性能快照
pnpm exec tsx scripts/import-requirements.ts  # 导入示例需求文件
pnpm exec tsx scripts/dashboard-demo.ts       # 读取真实数据的任务中心汇总
pnpm exec tsx scripts/ocr-demo.ts             # 用真实截图验证 Windows OCR
```

这些脚本默认使用 `.tools/platform-tools/adb`；通过环境变量 `ADB_PATH`、`DEVICE`、`ADB_TIMEOUT_MS` 可以覆盖。

## 安全和边界

- 当前工具只对已授权、已连接的 Android 设备生效。
- 配对码、ADB 密钥、测试账号密码不通过模型工具参数传递。
- 点击/滑动/按键属于设备控制能力，测试时应使用测试设备和测试账号。
- 本阶段尚未实现支付/消息等危险动作的完整业务级门禁；不要在含真实支付、私人消息或重要数据的主用手机上运行自动化。
- 当前 `phone_tap_text` 依赖 Android UI 层级；微信 WebView 或某些自绘页面可能暴露的信息有限，可使用 `phone_ocr_tap_text`，后续再把 OCR 自动接入 `tapText` 回退链。
- `phone_input_text` 的基础模式不要用于敏感密码输入，除非你已确认本地设备与测试环境安全。

## 版本与变更

- `v0.1.0`：Phase 1 核心实现，Android ADB 工具层、证据目录、配置、自动化测试和真机验证。
- `v0.2.0`：Phase 2 首版，YAML 用例模型与校验、SQLite 运行持久化、顺序执行引擎、重试、断言、失败取证、后台运行和运行查询工具。
- `v0.2.1`：新增探索草稿录制、自动追加成功操作和断言、生成并保存 YAML 用例，以及独立断言/等待工具。
- `v0.3.0`：新增客户交付包生成：测试计划/总结 Word、测试用例/执行记录/缺陷清单/需求矩阵 Excel、YAML 自动化脚本、证据附件和 ZIP 打包。
- `v0.3.1`：新增缺陷存储与生命周期工具、指纹去重、从失败运行生成缺陷，并将持久化缺陷集成到交付包。
- `v0.4.0`：新增 Android 包级性能采集、SQLite 性能样本和交付包性能分析报告/采样数据工作簿。
- `v0.4.1`：新增需求文件导入（YAML/JSON/Markdown/文本）、需求注册表和交付包需求追踪矩阵集成。
- `v0.4.2`：新增 DOCX/PDF 需求文本提取和导入。
- `v0.4.3`：新增未覆盖需求用例草稿生成、草稿覆盖隔离和非草稿用例保护。
- `v0.5.0`：新增白盒覆盖率快照导入和交付包覆盖率报告/数据工作簿。
- `v0.5.1`：新增项目测试脚本执行、白盒运行持久化和成功后自动导入覆盖率。
- `v0.6.0`：新增 Web 客户端设置页入口和快速开始说明。
- `v0.7.0`：新增带前景应用与截图指纹校验的 `tapText` 操作缓存。
- `v0.7.1`：新增缓存 resourceId 的 `tapText` 受控自愈。
- `v0.8.0`：新增客户端任务中心数据面板和 Host 任务中心接口。
- `v0.9.0`：新增客户端无线调试配对/连接表单、Host 设备操作接口、任务中心设备列表和 mDNS 发现展示。
- `v0.9.1`：新增客户端设备断开按钮、最近运行取消按钮和 Host 任务取消接口。
- `v0.10.0`：新增 `phone_run_case_multi` 多设备并发执行同一用例。
- `v0.11.0`：新增 Windows 内置 OCR、截图 OCR 和按 OCR 文本点击工具。
- `v0.12.0`：将 OCR 自动接入 `tapText` 的 UI dump/文本缺失回退链，并记录步骤详情和截图证据。
- `v0.13.0`：新增基于 WebDriverAgent 的 iOS 状态、截图和按文本点击工具。

## 许可证

本项目采用 [Apache License 2.0](LICENSE) 开源。

- 允许商业使用、修改、分发和私有使用。
- 分发时需要保留许可证文本和相关版权/归属声明。
- 许可证包含明确的专利授权条款。
- 完整条款见 [LICENSE](LICENSE)。
