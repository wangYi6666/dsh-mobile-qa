# DSH Mobile QA

> DeepSeek Harness（DSH）的 AI 自动化测试插件：Android 真机 · 微信小程序 · Web（Playwright + Lighthouse）· 白盒覆盖率 · 测试交付包

[中文](README.md) | [English](README.en.md)

**关键词 / Keywords**：DeepSeek Harness 插件 · DSH 插件 · AI 自动化测试 · AI 测试 · 手机自动化测试 · Android 真机测试 · ADB · 微信小程序自动化 · 小程序白盒覆盖率 · Web 自动化测试 · Playwright · Lighthouse · 性能测试 · 阈值断言 · 视觉回归 · YAML 测试用例 · 测试报告 · 缺陷管理 · 需求追踪 · 交付文档生成

**DSH Mobile QA** 是 DeepSeek Harness（DSH）的 AI 自动化测试插件，把 **Android 真机**（ADB + UI dump/OCR 回退）、**微信小程序**（微信开发者工具自动化）与 **Web 页面**（Chrome/Edge + Playwright）三类被测对象的黑盒操作与断言、YAML 用例执行与探索录制、白盒覆盖率（小程序源码插桩 / Web V8 JS 覆盖率）、性能测试（页面指标 + Lighthouse 评分与阈值断言）、视觉回归、录屏与日志证据、缺陷与需求追踪、多设备并发执行，以及 Word/Excel/ZIP 客户交付包生成，整合到 DSH 原生工具机制和 Web 设置页中。测试团队可以通过自然语言驱动 Harness Agent 连接设备/浏览器、执行用例、留存失败证据、沉淀缺陷并生成交付物。

插件本身**不内置大模型**，而是复用 DSH 的 Agent、模型、会话和工具机制；使用前需要在 DSH profile 中配置可用的模型。

当前状态：

- Android 真机链路已在 Xiaomi 18（Android 17 / HyperOS 4.0.6）上完成真实设备验证。
- Windows OCR 已在真实 Android 截图上验证，并接入 `tapText` 的自动回退链。
- 微信小程序链路（开发者工具自动化、源码插桩覆盖率、录屏）已在真实项目上验证；Web 链路（Playwright 黑盒、V8 JS 覆盖率、Lighthouse 性能与阈值断言）已在 Grace 官网（gracedesktop.com）上实测通过。
- iOS 已实现 WebDriverAgent 客户端和状态/截图/点击工具，尚未在真实 iOS 设备上验证。
- 仓库持续维护中；当前插件版本为 `0.19.1`。

基本信息：

- 插件包名：`dsh-mobile-qa`
- Cordis 插件 id：`ai-phone-qa`（为兼容已有 profile 配置保持不变）
- 仓库：Gitee <https://gitee.com/wangYi66666/dsh-mobile-qa> / GitHub <https://github.com/wangYi6666/dsh-mobile-qa>
- 许可证：[Apache-2.0](LICENSE)
- 工具数量：65 个

## 项目简介

DSH Mobile QA 面向需要使用 AI 辅助完成移动端测试的 QA、测试开发、交付工程师和项目团队，主要解决以下问题：

- 让 AI 能直接操作真实 Android 设备，并保留每一步的截图、UI XML 和 logcat 证据。
- 让探索过程可以自动沉淀为可重复执行的 YAML 测试用例。
- 让测试执行、缺陷、需求、性能、覆盖率和客户交付物形成一条可追踪的链路。
- 通过 DSH 客户端设置页提供设备连接、任务中心、配对/断开、取消运行等可视化操作。
- 在 UI dump 不稳定时，通过视觉缓存、`resourceId` 自愈和 Windows OCR 回退提高真机自动化稳定性。

它不是一个独立的测试平台，也不是一个内置 AI 模型的产品：**它是 DSH 的插件包**，依赖 DSH 提供模型、会话和工具运行时。当前 iOS 部分属于 WebDriverAgent 客户端基础能力，尚未接入统一运行数据库和交付包。

## 前置条件

| 前置条件 | 要求 |
|---|---|
| DeepSeek Harness | 已安装 DSH，并且对应 profile 能正常使用模型 |
| DSH 版本 | 当前开发和验证版本为 `0.2.1-rc.5`，包声明 `engines.dsh` 为 `>=0.2.1-rc.5 <0.3.0` |
| 模型 | 插件不包含模型；必须由 DSH profile 提供可用的模型和凭据 |
| Node.js | Node.js 20 或更新版本；源码开发和打包还需要 pnpm |
| Android | Android 真机，已开启开发者选项和 USB/无线调试，并授权测试电脑 |
| ADB | Google 官方 Android Platform Tools；开发环境使用 ADB 37.0.3 |
| Windows OCR（可选） | Windows 10/11，系统已安装 OCR 语言包；当前验证语言为 `zh-Hans-CN` |
| iOS（可选） | 自行启动并签名 WebDriverAgent，且插件可访问其 HTTP 端口 |
| 白盒覆盖率（可选） | 被测试项目已安装覆盖率工具并生成 `coverage-summary.json` |
| 测试账号 | 仅使用授权测试设备和测试账号，避免在含真实支付或私人数据的设备上运行 |

## 环境要求

| 组件 | 开发/验证环境 |
|---|---|
| 操作系统 | Windows 10/11；当前核心和 ADB 逻辑基于 Node，但 OCR 依赖 Windows，iOS 依赖 WebDriverAgent |
| Node.js | 开发环境使用 Node 20+，DSH 运行时自带 Node |
| DSH | `0.2.1-rc.5` |
| Android | Android 17 / HyperOS 4.0.6 真机验证通过 |
| ADB | Google Platform Tools 37.0.3 |
| OCR | Windows 内置 OCR，`zh-Hans-CN` 语言包 |
| iOS | WebDriverAgent HTTP 服务；尚未真机验证 |
| 存储 | 截图、UI XML、日志、运行数据库和交付包默认保存在 `dataDir` |

> 下面的报告和脚本示例中出现的 `D:\ai-phone-qa` 是开发机工作区路径；部署时请替换为你自己的项目目录。

## 功能清单

### 设备控制与证据

- 原生 DSH 插件，通过 Cordis 工具机制注册 52 个工具。
- 自动查找 Google ADB Platform Tools；支持列出设备、发现 mDNS 无线调试服务、连接/断开设备。
- 读取设备型号、系统、SDK、分辨率、密度。
- 截取真机屏幕保存为 PNG；导出 UI 层级 XML，提取文本、描述、ID、边界和中心点。
- 坐标点击、按文本/描述点击、滑动、按键、ASCII 文本输入。
- 启动应用、读取当前前台应用和 Activity、采集 logcat。
- iOS 通过外部 WebDriverAgent 提供状态、截图和按文本点击。

### 用例与执行

- YAML 用例解析和 Zod 校验，支持变量插值。
- 执行启动应用、点击、文本点击、滑动、输入、按键、等待、文本断言、前台应用断言和截图。
- 步骤重试；失败时自动保存截图、UI XML、logcat 证据。
- SQLite（sql.js/WASM）持久化 Run、步骤结果、证据、缺陷、性能样本、需求和覆盖率快照。
- 支持同步运行、后台运行、运行状态查询、运行列表、取消请求和最多 8 台设备的并发执行。

### 录制与用例生成

- 探索录制：开始草稿后，成功操作和断言自动追加到草稿，结束时可生成 YAML 用例。
- 录制草稿要求至少一个文本或应用断言，避免产生没有预期结果的用例。
- 可从需求文件生成未覆盖需求的用例草稿，支持后续编辑。
- 支持 YAML、JSON、Markdown、文本、DOCX 和 PDF 需求导入。

### 缺陷、需求、性能与覆盖率

- 缺陷管理：手建、从失败运行生成、指纹去重、失败证据关联、P0–P3 严重等级、生命周期状态和交付包集成。
- 性能采集：通过 dumpsys 获取包级 PSS/RSS/Swap、CPU、帧/Janky 和帧/GPU 百分位，并持久化样本。
- 白盒覆盖率：导入 `coverage-summary.json`；可选执行被测试项目 `package.json` 中的白名单脚本，成功后自动导入覆盖率。
- 需求追踪矩阵和覆盖率报告整合到交付包。

### 客户交付与客户端

- 生成 Word 测试计划/总结报告、Excel 测试用例/执行记录/缺陷清单/需求矩阵/性能/覆盖率数据、YAML 自动化脚本、证据附件和 ZIP。
- 客户端设置页：任务中心、设备状态、最近运行、缺陷、交付物、ADB 设备信息。
- 无线调试配对/连接/断开、运行取消和设备操作表单。
- 配对码只通过浏览器本地表单或终端脚本输入，不进入模型上下文。

### 稳定性与自愈

- `tapText` 视觉缓存：基于前台 Activity 和截图平均哈希，避免重复执行相同点击。
- 缓存 `resourceId` 自愈：文本标签消失时，可在唯一匹配节点上恢复点击。
- Windows OCR 文本定位：按 OCR 词/行边界点击。
- UI dump 失败或文本缺失时自动走 OCR 回退，并保留原始错误根因。

### 真机验证记录

已在 Xiaomi 18（Android 17 / HyperOS 4.0.6）上通过 WiFi 真机验证：

- 设备信息、截图、UI 层级、`phone_tap_text`、滑动、按键、文本输入、应用启动、当前应用读取和 logcat 采集。
- 用例 `TC-CALC-001`（7×8=56）9 步全部通过。
- 录制生成的 `TC-REC-CALC-001` 可重新执行并通过。
- Windows OCR 在真实截图上识别并定位“计算”和“56”。

## 注意事项

- **只在授权测试设备上运行**；不要在主用手机、真实支付、私人消息或重要数据上运行自动化。
- **配对码不要发给模型或粘贴到聊天**。请使用 DSH 设置页的本地配对表单，或本地 `pnpm pair:device` 脚本。
- **插件不包含模型**。没有可用的 DSH 模型时，AI 无法自动规划并调用这些工具；只能在人工或脚本层直接调用。
- **不要自动修改设备输入法**。无论当前是九键、全拼还是其他输入法，都直接使用；不要自动安装、启用、切换或重置输入法。`phone_input_text` 仅发送可打印 ASCII；中文/Unicode 优先在当前输入法上点击按键和候选词。
- **OCR 仅支持 Windows**，依赖系统 OCR 语言包；屏幕分辨率、缩放、模糊和复杂背景会影响识别准确率。
- **iOS 需要用户自行安装、签名和启动 WebDriverAgent**。当前 iOS 仅覆盖 WDA 基础工具，尚未接入统一 RunStore、交付包和真机验证。
- **白盒测试会执行被测试项目 `package.json` 中的白名单脚本**；只对你信任的项目开启，并确认脚本不会执行危险操作。
- **自动化结果需要人工复核**。截图、UI XML、logcat 和性能数据应结合业务场景判断，不应把识别或断言结果直接当作最终质量结论。
- 测试数据、截图和交付包会写入 `dataDir`；提交代码前请清理或忽略真实设备地址、账号、证据和交付物。
- 许可证为 Apache-2.0；分发时请保留 `LICENSE` 和版权/归属声明。

## 使用教程

### 1. 获取插件

**方式 A：使用发布包（推荐给测试使用者）**

维护者执行 `pnpm pack --pack-destination dist` 生成 `dsh-mobile-qa-0.19.1.tgz`，并将其上传到 Gitee 或 GitHub Release。使用者从 Release 下载 tgz 后直接安装；如果当前 Release 还没有附件，请使用方式 B。

**方式 B：从源码构建**

```powershell
git clone git@gitee.com:wangYi66666/dsh-mobile-qa.git
# 或
git clone git@github.com:wangYi6666/dsh-mobile-qa.git

cd dsh-mobile-qa
pnpm install
pnpm build
pnpm pack --pack-destination dist
```

然后安装到 DSH profile：

```powershell
dsh plugin --profile my-phone-qa add -w .\dist\dsh-mobile-qa-0.19.1.tgz
```

> `my-phone-qa` 请替换为你的 profile 名称，例如 `desktop`。某些 pnpm 版本会提示 `ERR_PNPM_ADDING_TO_ROOT`，此时需要使用 `-w`。安装完成后，DSH 会把 `dsh-mobile-qa` 追加到该 profile 的 bundle 列表。要在 Web 界面显示“AI 真机测试”设置页，profile 需要包含 `@deepseek-ai/dsh-web-app`；若要在当前桌面 DSH 中使用，请安装到 `desktop` profile 并重启 DSH。`desktop` profile 由 Electron 桌面端独占管理，普通 `dsh plugin` CLI 可能被拒绝（`profile "desktop" is managed exclusively by the Electron application`）；此时请使用桌面端 **Plugins** 页面安装本地 tgz，或使用桌面端自带的 CLI。

### 2. 配置插件

在对应 profile 的 `cordis.patch.yml` 中添加：

```yaml
- id: ai-phone-qa
  name: dsh-mobile-qa
  config:
    adbPath: 'C:\Android\platform-tools\adb.exe'
    dataDir: 'C:\ai-phone-qa-data'
    casesDir: 'C:\ai-phone-qa-data\cases'
    deliverablesDir: 'C:\ai-phone-qa-data\deliverables'
    requirementsDir: 'C:\ai-phone-qa-data\requirements'
    tapTextCache: true
    iosWdaBaseUrl: 'http://127.0.0.1:8100'
```

只使用 Android 时，最少需要正确配置 `adbPath`；其余配置会使用默认值。Windows OCR 不需要单独配置，截图回退时会自动调用系统 OCR。

### 3. 启动 DSH

```powershell
dsh --profile my-phone-qa
```

如果使用 DSH Web profile，也可以启动一个带 token 的本地 Web 实例：

```powershell
dsh --profile my-phone-qa --no-open --port 0
```

> 对应 profile 必须已经配置可用的 DSH 模型/凭据；插件不会提供模型。若使用桌面 DSH，安装到 `desktop` profile 后需要重启客户端。

打开输出的本地 URL，在 **设置 → AI 真机测试** 查看插件设置页和任务中心。

### 4. 连接 Android 设备

1. 手机开启开发者选项和 USB 调试或无线调试。
2. 如果使用 USB，连接数据线并在手机上授权测试电脑。
3. 如果使用无线调试，在手机设置里打开“使用配对码配对”，通过设置页的配对表单输入地址和配对码，再连接设备。
4. 在测试会话中先用只读工具确认状态：

```text
phone_health_check
phone_list_devices
```

如需查看活动窗口或设备画面，可继续调用：

```text
phone_current_app
phone_screenshot
```

### 5. 准备测试用例

仓库提供示例用例：

```text
cases/calculator-7x8.yaml
```

该示例针对小米计算器 `com.miui.calculator`，其他品牌请复制后修改包名和文本定位条件。也可以使用探索录制功能，从零生成自己的 YAML：

```text
phone_case_draft_start
phone_tap_text
phone_case_draft_finish
```

录制期间只记录成功操作；结束时至少需要一个文本或应用断言。

### 6. 运行第一个用例

```text
phone_validate_case({ "casePath": "calculator-7x8.yaml" })
phone_run_case({ "casePath": "calculator-7x8.yaml" })
```

运行完成后可以查询：

```text
phone_get_run_status({ "runId": "..." })
phone_list_runs
```

后台运行可使用 `phone_start_run`，取消可使用 `phone_cancel_run`。客户端任务中心也提供最近运行和取消按钮。

### 7. 查看证据和生成交付包

每次运行会留下步骤结果、截图、UI XML、logcat 等证据。生成交付包：

```text
phone_generate_deliverables
```

交付包包含测试计划/总结 Word、用例/执行记录/缺陷/需求/性能/覆盖率 Excel、YAML 脚本、证据附件和 ZIP。生成后会返回本机路径。

### 8. 可选能力

- **OCR**：先调用 `phone_ocr_screenshot` 查看识别结果，再调用 `phone_ocr_tap_text` 按识别文本点击。
- **多设备**：`phone_run_case_multi` 在相同用例上并发运行最多 8 台 Android 设备。
- **白盒**：`phone_import_coverage` 导入覆盖率；`phone_run_project_tests` 执行项目白名单测试脚本。
- **iOS**：启动 WebDriverAgent 并配置 `iosWdaBaseUrl` 后，使用 `ios_wda_status`、`ios_wda_screenshot`、`ios_wda_tap_text`。

## 当前限制

当前 Android 测试链路已经可以实际使用；以下能力仍在持续完善：

- 客户端任务启动/停止按钮和实时日志流。
- AI 自动设计完整测试用例集（当前支持探索录制和需求草稿生成）。
- 页面关系图、选择器沉淀和完整的点击失败撤销/重试自愈状态机。
- 后台运行断点恢复、暂停/继续的完整协作式状态机。
- 缺陷状态转换的强制规则、去重人工审核和修复后自动回归关联。
- 小程序内部 `wx.getPerformance`/自定义埋点（当前性能数据为 Android 包级，不是小程序级归因）。
- 覆盖率阈值、增量覆盖率和按需求追踪覆盖率。
- 真实 iOS 设备验证和 iOS 统一运行数据库/交付包集成。
- 真机视频录制（当前提供截图、UI XML 和 logcat）。

## 报告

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

> 某些 pnpm 版本会提示 `ERR_PNPM_ADDING_TO_ROOT`，此时需要使用 `-w`。安装完成后，DSH 会把 `dsh-mobile-qa` 追加到该 profile 的 bundle 列表。

安装后检查组合配置：

```powershell
dsh --profile ai-phone-qa-test --dump-config
```

确认输出中包含 `# == dsh-mobile-qa` 和 `id: ai-phone-qa`。重启/启动对应 DSH profile 后，工具会出现在 AI 的工具列表中。

### 配置示例

可以在 profile 的 `cordis.patch.yml` 中覆盖插件配置：

```yaml
- id: ai-phone-qa
  name: dsh-mobile-qa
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
    devtoolsCliPath: ''
    devtoolsAutoPort: 9420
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
| `allowUnicodeViaAdbKeyboard` | `false` | 仅在当前输入法已经是 ADBKeyboard 时允许通过它输入中文/Unicode；插件不会安装或切换输入法 |
| `adbKeyboardPackage` | `com.android.adbkeyboard` | 已激活的 ADBKeyboard 兼容输入法包名 |
| `tapTextCache` | `true` | 是否复用经过前景页面和截图指纹校验的 `tapText` 坐标 |
| `tapTextCacheTtlMs` | `1800000` | 缓存最大年龄，默认 30 分钟 |
| `iosWdaBaseUrl` | `http://127.0.0.1:8100` | 外部启动的 WebDriverAgent HTTP 地址 |
| `iosWdaTimeoutMs` | `30000` | WebDriverAgent 请求超时时间 |
| `devtoolsCliPath` | 空 | 微信开发者工具 CLI 路径（Windows 为 `cli.bat`，macOS 为 `cli`）；为空时自动查找常见安装路径和各磁盘根目录 |
| `devtoolsAutoPort` | `9420` | 微信开发者工具自动化端口默认值 |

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

### 4. 输入法与 Unicode 输入

**优先直接使用设备当前输入法**，不要为了方便输入而安装、启用、切换、重置或修改输入法/键盘布局。无论当前是九键、全拼还是其他输入法，都应直接操作当前键盘。

插件通过 DSH 的 `systemPrompt` 系统提示节注册这条设备操作规则，使模型在会话中始终看到“使用当前输入法、不要自动修改输入法”的要求。

- `phone_input_text` 只发送可打印 ASCII，空格会转换为 Android `input text` 所需的 `%s`。
- 中文/Unicode 输入时，先观察当前键盘，再通过 `phone_screenshot` / `phone_dump_ui` 查看按键和候选词，使用 `phone_tap_text` / `phone_ocr_tap_text` / `phone_tap` 点击按键和候选词，必要时用 `phone_keyevent`。
- 如果当前输入法已经本身就是 ADBKeyboard，并且配置中 `allowUnicodeViaAdbKeyboard=true`，才可以通过它发送 Unicode。
- 如果当前输入法无法完成输入，先向用户说明并取得明确许可，再考虑任何键盘设置变更；插件不会自动修改设备输入法。
- 非 ASCII 且当前没有可用输入路径时，工具返回 `UNICODE_INPUT_UNSUPPORTED`，不会偷偷改变设备输入法。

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
| `phone_input_text` | 输入可打印 ASCII 文本；不会切换输入法 |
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

微信开发者工具（小程序自动化）工具：

| 工具 | 用途 |
|---|---|
| `devtools_status` | 查看开发者工具 CLI 检测、自动化连接、项目和页面状态 |
| `devtools_launch` | 启动/复用小程序自动化会话并连接 |
| `devtools_connect` | 连接已开启的自动化端口（WebSocket 端点） |
| `devtools_remote` | 真机调试：默认自动连接手机（自动真机调试），可回退二维码并等待扫码连接 |
| `devtools_coverage_prepare` | 为小程序源码生成插桩副本（Istanbul，行/分支级覆盖率） |
| `devtools_coverage_collect` | 采集插桩副本运行时覆盖率并保存快照（含按文件明细与原始覆盖率） |
| `devtools_coverage_merge` | 合并多次覆盖率快照并可选校验阈值 |
| `devtools_disconnect` | 断开自动化连接 |
| `devtools_action` | 操作小程序页面：查询元素、点击/长按/滚动/输入、导航、读页面数据、求值、mock wx API、截图/WXML、采集 console/异常/网络日志、性能指标、录屏等 |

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

步骤通用字段：`description`、`expected`、`timeoutMs`、`retry`、`retryDelayMs`。`description` 和 `expected` 用于生成面向人的测试用例文档：`description` 作为测试步骤，`expected` 作为该步骤的预期结果；未填写 `expected` 时，测试用例文档的预期结果取自 `assertText` 步骤。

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

## 微信开发者工具自动化（小程序白盒）

通过官方 `miniprogram-automator` 驱动 PC 微信开发者工具，在模拟器里直接操作小程序页面：能读取 WXML 元素、页面数据和页面栈，执行源码函数，调用或 mock `wx` API，并截图留证。

前置条件：

- 安装并登录微信开发者工具，在「设置 → 安全设置」中打开服务端口。
- 小程序源码可在开发者工具中正常编译打开（项目目录需包含 `project.config.json`）。
- 启动自动化时会执行 `cli.bat auto --project <源码目录> --auto-port <端口>`；首次可能需要信任项目/登录。

使用方式：

```text
devtools_status({})
devtools_launch({ projectPath: "D:/mini-YiDao", autoPort: 9420 })
devtools_action({ action: "currentPage", includeData: true })
devtools_action({ action: "query", selector: "button" })
devtools_action({ action: "tap", selector: ".agreement .link" })
devtools_action({ action: "pageData", dataPath: "loading" })
devtools_action({ action: "evaluate", script: "function(){ return getCurrentPages().length }" })
devtools_action({ action: "screenshot" })
devtools_disconnect({})
```

真机调试（remote debug，默认自动真机调试）：

```text
devtools_remote({ mode: "enable" })     // 自动真机调试：复位旧房间并自动连接 USB/ADB 手机（无需扫码）
devtools_remote({ mode: "wait", timeoutMs: 120000 })   // 等待手机连接，成功后自动化操作转到真机
// 自动模式失败时可退回二维码：devtools_remote({ mode: "enable", auto: false })
// 二维码图片保存到 dataDir/evidence/<日期>/devtools/remote-debug-*.jpg，用微信扫码后 mode=wait
```

自动真机调试需要：手机通过 USB（或已连接 ADB）接入电脑、WeChat 登录与开发者工具相同账号且微信处于可用状态。启用前会调用 `Tool.resetRemoteDebug` 清理上一次的真机调试房间；若自动连接超时，可重试或改用 `auto: false` 走二维码。

`devtools_action` 支持：`currentPage`、`pageStack`、`navigate`（navigateTo/redirectTo/reLaunch/switchTab/navigateBack）、`waitFor`、`query`、`tap`、`input`、`pageData`、`evaluate`、`callWx`、`mockWx`、`restoreWx`、`screenshot`。选择器使用小程序语法（如 `#id`、`.class`、`view.search`、`text=搜索`）。

### YAML 用例中的 devtools 步骤

用例可包含 `action: devtools` 步骤，由真机执行器直接运行；纯 devtools 用例无需连接 Android 设备（run 的 serial 记为 `devtools`）。命令与 `devtools_action` 一致，另支持 `launch`、`connect`、`disconnect`、真机调试 `remote`（默认 `auto: true` 自动连接手机，`auto: false` 生成二维码）/`waitRemote`（等待手机连接）以及断言命令 `assertPage`（`url`）、`assertText`（`selector` + `text`）、`assertData`（`dataPath` + `value`）。示例：

```yaml
variables:
  projectPath: D:\mini-YiDao
steps:
  - action: devtools
    command: launch
    projectPath: "${projectPath}"
    timeoutMs: 120000
  - action: devtools
    command: assertPage
    url: pages/login/login
  - action: devtools
    command: assertText
    selector: .actions button
    text: 手机号快捷登录
  - action: devtools
    command: tap
    selector: .agreement .link
  - action: devtools
    command: navigate
    navigateType: navigateBack
  - action: devtools
    command: disconnect
```

断言命令会按 `timeoutMs`（默认 5000ms）轮询；断言失败时保存小程序截图作为失败证据，通过时保存最终截图。

### 扩展断言、交互与诊断

`devtools` 步骤还支持：

| 命令 | 说明 |
|---|---|
| `assertConsole` | 断言控制台日志包含 `text`（可用 `value` 限定级别如 warn/error） |
| `assertNetwork` | 断言网络请求 URL 包含 `text`（可用 `value` 断言 HTTP 状态码） |
| `assertNoException` | 断言没有未捕获异常 |
| `assertExists` / `assertNotExists` | 断言元素存在 / 不存在（`selector`） |
| `waitForFunction` | 轮询 `script` 返回值；给定 `value` 时比较字符串结果，否则要求为真值 |
| `assertWxml` | 与 WXML 结构基线比较（`baseline`；首次运行自动创建基线） |
| `assertScreenshot` | 与截图基线比较（`baseline`、`threshold` 默认 0.001；首次运行自动创建基线） |
| `longPress` | 长按元素（`selector`、`index`） |
| `scroll` | 页面滚动到指定位置（`value` 为 scrollTop） |
| `callMethod` | 调用页面方法（`method`、`argsJson`） |
| `wxml` | 读取当前页面 WXML 并保存快照 |
| `performance` | 读取 `wx.getPerformance()` 条目（route/firstRender/firstPaint 等）、系统信息与可用时的内存指标 |
| `consoleLog` / `exceptionLog` / `networkLog` | 读取已采集的控制台日志、异常、网络请求 |
| `clearLogs` | 清空已采集的日志与网络记录 |
| `startCapture` | 重新挂载日志/网络采集钩子 |
| `recordStart` / `recordStop` | 录屏。`mode: screen`（Windows）：ffmpeg gdigrab 屏幕区域捕获，`region: "x,y,w,h"`、`fps`（默认 20）→ 流畅 MP4；`mode: frames`（默认）：按 `ms` 间隔逐帧截图 → MP4（GIF 回退） |

`assertData` 新增 `operator` 字段：`eq`（默认）、`ne`、`contains`、`gt`、`lt`、`gte`、`lte`、`regex`。

日志与网络采集会在连接时自动挂载：`console`/`exception` 来自 automator 事件，网络请求通过对 `wx.request`/`wx.uploadFile` 的运行时包装记录（URL、方法、入参、状态码、响应、耗时、错误）。失败证据仍会保存截图。

### 运行时变量提取（extract）

任何步骤都可以通过 `extract` 从执行结果中提取变量，供后续步骤用 `${name}` 引用，路径相对于步骤结果对象（`message` / `details` / `evidence`）：

```yaml
  - action: devtools
    command: evaluate
    script: "function(){ var p = getCurrentPages().slice(-1)[0]; return { patientCount: (p.data.patients || []).length }; }"
    extract:
      patientCount: details.patientCount
  - action: devtools
    command: assertData
    dataPath: patients
    operator: regex
    value: "^\\["
```

- 对象/数组值会以 JSON 字符串写入变量；提取路径不存在时该步骤失败（`CASE_EXTRACT_MISSING`）。
- 用例的静态 `variables` 仍然可用；运行时变量会覆盖同名静态变量。

### 用小例自动采集覆盖率（用例级）

在用例顶层加 `coverage` 后，执行器会自动插桩、把 `devtools launch` 的 `projectPath` 改到插桩副本、运行结束后重新连接并采集覆盖率，写入 `coverage` 证据并校验阈值：

```yaml
coverage:
  projectPath: D:/mini-YiDao
  minLines: 30
  minBranches: 20
  # collect: false 可关闭（默认 true）
steps:
  - action: devtools
    command: launch
    projectPath: "${projectPath}"
```

- 阈值不满足时该次运行标记为失败（`COVERAGE_THRESHOLD`），步骤本身的执行记录保留。
- 仅支持纯 devtools 用例；混合用例会跳过自动采集。
- 多次运行的覆盖率可用 `devtools_coverage_merge({ snapshotIds: [3, 6], minLines: 40 })` 合并（基于采集时保存的原始覆盖率，按项目相对路径对齐文件）。

### 页面数据快照脱敏

步骤执行后的页面数据快照会自动屏蔽敏感字段（姓名、手机号、证件号、地址、头像地址、token 等）为 `***`；断言读取的仍是实时页面数据，不受脱敏影响。脱敏后的快照用于执行记录与 `12_小程序白盒记录.xlsx`。

### 小程序源码插桩覆盖率（行/分支级）

插件通过 Istanbul 对小程序源码插桩，在开发者工具运行时采集 `globalThis.__coverage__`，得到行、语句、函数、分支覆盖率及按文件明细；原始源码不被修改。

```text
devtools_coverage_prepare({ projectPath: "D:/mini-YiDao" })
  → 返回 instrumentedPath（插桩副本，默认在 dataDir/mp-instrumented/<名称>-<时间>/）
devtools_launch({ projectPath: "<instrumentedPath>", autoPort: 9420 })
... 运行 devtools_action 或 YAML 用例 ...
devtools_coverage_collect({ sourcePath: "D:/mini-YiDao", instrumentedPath: "<instrumentedPath>", projectName: "mini-YiDao" })
  → 采集并保存覆盖率快照（含按文件明细）
```

说明：

- 覆盖率来自 `globalThis.__coverage__`，覆盖当前已加载/执行的小程序 JS 文件。
- 插桩副本只用于覆盖率运行；日常调试与普通 devtools 用例仍可运行原始源码。
- 纯原生 JS 小程序按源码原始文件映射；TS/编译型小程序需要使用编译前的源码，暂不做 sourcemap 还原。
- 快照写入覆盖率存储，可用于 `10_白盒覆盖率报告.docx`、`11_白盒覆盖率数据.xlsx`（`文件覆盖率明细` 工作表）和交付包。

实现说明：

- `devtools_status`：返回检测到的 CLI 路径、连接状态、项目路径、自动化端口和页面栈。
- `devtools_launch`：复用已开启的自动化端口，否则用 CLI 启动并在超时内等待端口就绪；支持信任项目、自动化账号和 ticket。
- `devtools_connect`：连接已经开启的自动化 WebSocket 端点（如 `ws://127.0.0.1:9420`）。
- `devtools_remote`：默认自动真机调试（`auto=true`）：先 `Tool.resetRemoteDebug` 复位房间，再触发 `Tool.enableRemoteDebug {auto:true}` 并监听 `Tool.onRemoteDebugConnected`；`auto=false` 时调用 `Tool.enableRemoteDebug {auto:false}` 获取二维码（JPEG）并保存。`mode=enable` 触发，`mode=wait` 等待手机连接（超时返回 `timedOut`）。
- `devtools_coverage_prepare` / `devtools_coverage_collect` / `devtools_coverage_merge`：小程序源码插桩副本、运行时覆盖率采集（含原始覆盖率文件）与多次快照合并/阈值校验。
- `devtools_disconnect`：断开自动化连接，开发者工具中的项目窗口保持打开。
- 截图、WXML 快照、录制帧/GIF/MP4 与真机调试二维码保存到 `dataDir/evidence/<日期>/devtools/`；视觉基线保存在 `dataDir/visual-baselines/`。
- 日志与网络采集在连接时自动挂载；`console`/`exception` 通过 automator 事件，网络请求通过运行时包装 `wx.request` / `wx.uploadFile`（需可写，DevTools 模拟器已实测）。

限制：

- 需要自有小程序源码；第三方小程序（如东证繁微）无法用该方式跑白盒。
- 使用开发者工具模拟器环境；真机调试已支持自动真机调试（`devtools_remote` 默认 `auto=true`，实测可自动连接手机）与二维码（`auto=false`）两种方式；连续多次自动连接可能因手机端调试会话未释放而超时，此时可先复位（工具已内置）或重新 `cli auto`/扫描二维码；小程序云测（Minium）尚未接入。
- 启用真机调试后自动化会话会进入等待手机连接状态；未扫码前若需恢复模拟器自动化，可重新执行 `cli auto` 或重新 `devtools_launch`。
- 行/分支级覆盖率通过源码插桩获得（Istanbul + `globalThis.__coverage__`），需要在插桩副本上运行；automator 的 CDP 协议本身不含 V8 Profiler/Debugger。
- 交付包已提供 `12_小程序白盒记录.xlsx` 与测试总结报告“小程序白盒”章节（运行记录、步骤与断言、页面数据快照、性能快照）；暂不做 sourcemap 还原。
- 内存指标：`wx.getPerformance().memory` 在开发者工具模拟器不可用（返回中缺少 memory），支持该 API 的真机/基础库会自动记录。
- 录屏两种模式：`mode: screen` 在 Windows 上用 ffmpeg `gdigrab` 捕获指定屏幕区域（`region: "x,y,w,h"`，`fps` 默认 20），输出流畅的 H.264 MP4，需要开发者工具窗口可见且未被遮挡；`mode: frames` 为逐帧截图（间隔 `ms`），帧率受截图耗时限制（实测约 1 帧/秒），编码为 MP4，仅在没有 ffmpeg 时回退 GIF。
- 插件依赖内置 `ffmpeg-static`（可用环境变量 `FFMPEG_PATH` 覆盖）；`ffmpeg-static` 在安装时下载平台二进制，离线安装可能需要预先放置 ffmpeg 并设置 `FFMPEG_PATH`。屏幕捕获模式的 `region` 需要按当前显示器布局填写（可用 Windows 截图/工具获取），暂不支持自动识别窗口区域。

## 本地网页测试（Playwright）

插件通过 `playwright-core` 驱动本机已安装的 Chrome / Edge（自动检测路径，可用环境变量 `WEB_BROWSER_PATH` / `CHROME_PATH` 或配置 `webBrowserPath` 指定，`webHeadless` 默认 `true`），支持本机或远程网页的黑盒操作与 JS 覆盖率白盒采集。

| 工具 | 用途 |
|---|---|
| `web_status` | 查看浏览器会话状态、当前 URL/标题、日志数量与覆盖率状态 |
| `web_open` | 启动 Chrome/Edge 并打开 URL（可设 viewport、headless） |
| `web_action` | 执行网页动作：点击、填写、等待、断言、截图、求值、日志、覆盖率等 |
| `web_close` | 关闭浏览器 |

`web_action` 支持：`title`、`url`、`text`、`content`、`html`、`evaluate`、`click`、`dblclick`、`hover`、`fill`、`type`、`press`、`check`、`uncheck`、`select`、`setViewport`、`scroll`、`goBack`、`reload`、`waitForSelector`、`isVisible`、`count`、`waitForFunction`、`screenshot`、`consoleLog`、`exceptionLog`、`networkLog`、`clearLogs`、`coverageStart`、`coverageStop`。选择器使用 Playwright 语法：CSS `#id`、`.class`、`a[href="..."]`、`text=下载`、`role=button[name=...]` 等。

### YAML 网页步骤（action: web）

```yaml
id: TC-WEB-001
name: 官网首页冒烟
variables:
  baseUrl: https://www.gracedesktop.com/zh/
steps:
  - action: web
    command: launch
    url: "${baseUrl}"
    timeoutMs: 60000
  - action: web
    command: assertTitle
    value: Grace
  - action: web
    command: assertText
    text: Windows 底部快捷栏，常用软件一眼点到
  - action: web
    command: click
    selector: a[href="/zh/download/"]
  - action: web
    command: assertUrl
    value: /zh/download/
  - action: web
    command: assertNetwork
    text: /v1/public/latest-release
    value: "200"
    timeoutMs: 15000
  - action: web
    command: waitForFunction
    script: "function(){ var el = document.querySelector('#release-card'); return el && el.dataset.state === 'ready'; }"
    timeoutMs: 15000
  - action: web
    command: screenshot
  - action: web
    command: close
```

命令：`launch`、`goto`、`close`、`click`、`dblclick`、`hover`、`fill`、`type`、`press`、`check`、`uncheck`、`select`、`setViewport`（`value: "1440x900"`）、`scroll`（`value` 为像素）、`goBack`、`reload`、`waitForSelector`、`waitForFunction`、`evaluate`、`html`、`text`、`title`、`url`、`content`、`screenshot`、`consoleLog`、`exceptionLog`、`networkLog`、`clearLogs`、`coverageStart`、`coverageStop`（`projectName` 可选）、`performance`、`lighthouse`、`assertPerformance`（`thresholds`）、`assertLighthouse`（`thresholds`、`url` 可选）、`keyDown`/`keyUp`（`value` 键名，如 `Space`、`Control`）、`mouseMove`（`x`、`y`，可选 `steps`）、`mouseDown`/`mouseUp`（`button`）、`drag`（`x`、`y`、`x2`、`y2`，可选 `steps`、`button`、`modifiers`、`holdKey`）、`wheel`（`dx`、`dy`，可选 `modifiers`、`x`、`y`），以及断言：`assertTitle`、`assertUrl`、`assertText`（`selector` 可选）、`assertVisible`、`assertHidden`、`assertExists`、`assertNotExists`、`assertCount`、`assertData`（`script` 求值后与 `value` 比较，可用 `operator`：eq/ne/contains/gt/lt/gte/lte/regex）、`assertConsole`、`assertNetwork`、`assertNoException`、`assertScreenshot`（`baseline`、`threshold`，基线保存在 `dataDir/visual-baselines/web/`）。纯 web 用例不需要安卓设备，运行 serial 记为 `web`。

- **证据**：网页截图（`web-screenshot`）、DOM 快照（`web-html`）与覆盖率报告（`web-coverage`）保存到 `dataDir/evidence/<日期>/web/`；失败时自动截图。
- **日志**：console、未捕获异常（pageerror）、网络请求（URL/方法/状态码/资源类型/失败原因）自动采集并保留最近 1000 条，可用 `consoleLog`/`exceptionLog`/`networkLog` 读取、`clearLogs` 清空。
- **JS 覆盖率（白盒）**：`coverageStart` 开启 Chromium V8 覆盖率，`coverageStop` 汇总并写入覆盖率快照（`projectName` 默认取当前主机名），进入现有覆盖率报告与 `11_白盒覆盖率数据.xlsx`；指标包括行（=语句）、函数与 V8 block 近似分支覆盖率，按脚本 URL 给出文件明细。**注意**：Playwright 的 JS 覆盖率只保留最近一次导航的脚本，跨页面采集时请在离开页面前先 `coverageStop` 保存，再 `coverageStart` 开始下一页（见 `testFile/grace-网页-黑盒与白盒.yaml` 示例）。
- **`evaluate`/`waitForFunction` 的脚本**：可写 `function(){ ... }`（会自动调用）或表达式；`extract` 同样可用（`details.result.<字段>`）。

### 键盘/鼠标输入原语（组合操作）

除常规的 `click`/`fill` 外，还支持“按住 → 操作 → 松开”的底层真实输入（Playwright CDP 输入，事件 `isTrusted=true`，能触发画布/图表/地图类应用自己的监听器）：

| 命令 | 参数 | 说明 |
|---|---|---|
| `keyDown` / `keyUp` | `value`（键名：`Control`、`Shift`、`Alt`、`Meta`、`Space`、`ArrowLeft`…） | 按住 / 松开一个键（成对使用） |
| `mouseMove` | `x`、`y`（视口 CSS 像素），可选 `steps` | 移动鼠标 |
| `mouseDown` / `mouseUp` | `button`：`left`（默认）/ `right` / `middle` | 按下 / 抬起（成对使用） |
| `drag` | `x`、`y` → `x2`、`y2`，可选 `steps`（默认 10）、`button`、`modifiers`、`holdKey` | 按住左键从起点拖到终点；`holdKey: Space` 即拖动全程按住空格（空格+左键拖动） |
| `wheel` | `dx` / `dy`（至少一个非零），可选 `modifiers`（如 `["Control"]`）、`x`、`y` | 发送滚轮事件；`modifiers: ["Control"]` 即 Ctrl+滚轮 |

```yaml
# Ctrl + 滚轮（网页/图表缩放）
- action: web
  command: wheel
  dx: 0
  dy: -300
  modifiers: [Control]
  x: 1008
  y: 475

# 也可以手动按住/松开（等价）
- action: web
  command: keyDown
  value: Control
- action: web
  command: mouseMove
  x: 1008
  y: 475
- action: web
  command: wheel
  dx: 0
  dy: -300
- action: web
  command: keyUp
  value: Control

# 空格 + 左键拖动（画布/图表平移）
- action: web
  command: drag
  x: 1008
  y: 475
  x2: 1188
  y2: 535
  steps: 15
  holdKey: Space
```

> 已在 Apache ECharts 示例编辑器（`https://echarts.apache.org/examples/zh/editor.html?c=bar-large`）实测：`wheel` + `modifiers: ["Control"]` 触发 `wheel` 事件（`ctrlKey=true`、`isTrusted=true`、target=CANVAS），图表 `dataZoom` 从 0–100 缩放到 4.24–95.15；`drag` + `holdKey: "Space"` 过程中捕获到 `keydown Space` → `pointerdown/mousedown`（button=0, buttons=1）→ 16 次 `pointermove/mousemove` → `pointerup/mouseup` → `keyup Space`（全部 `isTrusted=true`），`dataZoom` 从 4.24–95.15 平移到 0–90.91。无头模式下 Ctrl+滚轮没有改变浏览器缩放（DPR 始终 1）；有界面的 Chrome 里 Ctrl+滚轮可能同时触发浏览器自身缩放，属浏览器行为。坐标是视口 CSS 像素（iframe 内的元素按主页面坐标计算）。

### Web 性能测试（指标 + Lighthouse + 阈值）

- `performance`：读取当前页面的 Navigation Timing / Paint / LCP / CLS / TBT / JS 堆 / 资源数与传输大小 / DOM 节点数（LCP、CLS、long task 通过 context 注入的 PerformanceObserver 采集）。
- `lighthouse`：对当前页面（或 `url` 指定页面）运行 Lighthouse（12.x，桌面 1440×900，类别 performance/accessibility/best-practices/seo），返回四项评分及 FCP/LCP/CLS/TBT/SpeedIndex/TTI/TTFB/资源总大小等指标，并在 `dataDir/evidence/<日期>/web/` 写入 `lighthouse-*.html` 与 `.json` 报告。
- `assertPerformance` / `assertLighthouse`：带 `thresholds` 的阈值断言，未达标则以 `WEB_PERFORMANCE_THRESHOLD` / `WEB_LIGHTHOUSE_THRESHOLD` 使步骤失败。

```yaml
  - action: web
    command: performance
  - action: web
    command: assertPerformance
    thresholds: { lcpMs: 5000, fcpMs: 5000, cls: 0.25, tbtMs: 800, ttfbMs: 2000 }
  - action: web
    command: assertLighthouse
    url: "https://www.gracedesktop.com/zh/"
    thresholds: { performanceScore: 50, accessibilityScore: 80, seoScore: 50, lcpMs: 6000 }
```

阈值语义：除 `performanceScore` / `accessibilityScore` / `bestPracticesScore` / `seoScore` 为“不低于”（`>=`）外，其余指标均为“不高于”（`<=`）。缺少的指标视为不通过。工具调用使用 `web_action({ action: 'assertPerformance', thresholdsJson: '{"lcpMs":2500}' })`。

### Web 交付文档

存在 `serial=web` 的运行时，交付包会生成 `13_Web测试记录.xlsx`（`Web运行`、`断言与步骤`、`Web覆盖率`、`Web覆盖率明细`、`Web性能` 五个工作表），并在 `05_测试总结报告.docx` 加入“5. Web 测试”章节（Web 运行/断言统计、网页 JS 覆盖率快照、网页性能指标与 Lighthouse 评分）；原测试结论顺延为第 6 节。

限制：当前仅支持 Chromium 内核（Chrome/Edge）；JS 覆盖率无需插桩、无 sourcemap 还原，无法给出 Istanbul 原始语句/分支明细；Web 性能指标为桌面无节流（默认）结果，未做移动端/弱网/多次采样对比；storageState 登录态复用尚未实现。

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
- 按文件的行、语句、函数、分支覆盖率明细。
- 白盒测试运行记录。

交付包集成：

- 已导入覆盖率快照时，生成 `10_白盒覆盖率报告.docx` 和 `11_白盒覆盖率数据.xlsx`；覆盖率工作簿包含 `覆盖率汇总` 和 `文件覆盖率明细` 工作表。
- 存在 devtools 运行时，生成 `12_小程序白盒记录.xlsx`（`小程序运行`、`断言与步骤`、`页面数据快照`，含性能步骤时追加 `性能快照`），并在 `05_测试总结报告.docx` 中加入“4. 小程序白盒”章节。
- 覆盖率报告中明确标注数据来源与使用限制。

限制：

- 需要项目自己安装覆盖率工具并生成报告。
- 尚未实现覆盖率阈值、增量覆盖率和按需求追踪覆盖率。
- 小程序覆盖率基于 Istanbul 对源码副本插桩，不做 sourcemap 还原。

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
商城小程序_测试交付包_v1.0.0/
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

说明：

- 缺陷清单优先使用数据库中的持久化缺陷（包含手工创建、从失败步骤创建和状态更新）；尚未持久化的失败步骤会补充状态为“待确认”的记录。
- 需求追踪矩阵合并已导入需求和用例的 `requirementIds`；未填写该字段的用例会显示为“未关联需求”。
- 测试用例文档使用步骤的 `description` 生成“测试步骤”，使用 `expected`（或 `assertText`）生成“预期结果”；`sleep`、`screenshot`、`assertApp`、`assertText` 属于执行细节，不出现在“测试步骤”中。文档标题和内容均为面向测试人员的正式表述，不包含工具、生成方式或审核提示。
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
- `v0.14.0`：插件包名改为 `dsh-mobile-qa`，与 Git 仓库名保持一致；Cordis 内部 id 保持 `ai-phone-qa` 以兼容已有 profile。
- `v0.14.1`：新增设备输入法规则：优先直接使用当前九键/全拼等输入法，不自动安装、切换或重置输入法；规则通过 DSH `systemPrompt` 注册。
- `v0.15.0`：新增微信开发者工具小程序自动化与白盒能力：YAML `devtools` 步骤与断言、自动真机调试、Istanbul 源码插桩覆盖率（自动采集/合并/阈值）、交付包“小程序白盒”章节、console/异常/网络采集断言、运行时变量提取、页面快照脱敏、视觉回归、性能指标，以及 MP4 录屏（`mode: screen` 用内置 ffmpeg 屏幕捕获，`mode: frames` 截帧回退）。
- `v0.16.0`：新增本地网页测试（Playwright 驱动 Chrome/Edge）：`web_status`/`web_open`/`web_action`/`web_close` 工具与 YAML `web` 步骤、页面断言/截图/视觉基线、console/异常/网络采集、Chromium V8 JavaScript 覆盖率（行/函数/近似分支）写入覆盖率快照并进入交付包。
- `v0.17.0`：新增 Web 性能测试（Lighthouse 12 + 页面性能指标 + 阈值断言）与 Web 交付章节（13_Web测试记录.xlsx、总结报告“5. Web 测试”）。
- `v0.18.0`：适配 DSH 0.3.0-rc.4：`engines.dsh` 更新为 `^0.3.0-rc.4`，`@deepseek-ai/dsh-tools` / `schemastery` / `cordis` peer 声明同步到运行版本。
- `v0.19.0`：新增 Web 键盘/鼠标输入原语：`keyDown`/`keyUp`、`mouseMove`/`mouseDown`/`mouseUp`、`wheel`（支持 Ctrl 等 modifiers）、`drag`（支持 holdKey，如 Space + 左键拖动）；已在 ECharts 示例编辑器页实测。
- `v0.19.1`：修正 `web_action` 的动作说明：`goto`/`launch`/`close` 属于 YAML 命令或 `web_open`/`web_close`，不是 `web_action` 动作。

## 许可证

本项目采用 [Apache License 2.0](LICENSE) 开源。

- 允许商业使用、修改、分发和私有使用。
- 分发时需要保留许可证文本和相关版权/归属声明。
- 许可证包含明确的专利授权条款。
- 完整条款见 [LICENSE](LICENSE)。
