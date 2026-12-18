# dsh-plugin-ai-phone-qa

DeepSeek Harness（DSH）的 AI 真机测试插件。当前仓库处于 **Phase 1：插件骨架、Android ADB 设备控制、证据保存和真机验证**。

插件包名：`dsh-plugin-ai-phone-qa`  
Cordis 插件 id：`ai-phone-qa`  
完整开发计划：[docs/DEVELOPMENT_PLAN.md](docs/DEVELOPMENT_PLAN.md)  
Phase 1 实现与真机验证报告：[docs/PHASE1_REPORT.md](docs/PHASE1_REPORT.md)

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

已在 Xiaomi 18（Android 17 / HyperOS 4.0.6）上通过 WiFi 真机验证：设备信息、截图、UI 层级、`phone_tap_text`、滑动、按键、文本输入、应用启动、当前应用读取和 logcat 采集。

## 尚未包含

Phase 1 目前提供的是无界面核心与工具层，以下仍属于后续阶段：

- 客户端设置页、安装向导和设备管理可视化页面。
- 持久化测试运行（Run）和长任务后台 Runner。
- 测试用例模型、执行状态机、断言、操作缓存和受控自愈。
- BUG 生命周期、测试用例自动生成、Excel/Word 客户交付包。
- 性能采集、白盒覆盖率、iOS/Mac 节点、多设备。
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
    commandTimeoutMs: 20000
    allowUnicodeViaAdbKeyboard: false
    adbKeyboardPackage: 'com.android.adbkeyboard'
```

所有配置字段：

| 字段 | 默认值 | 说明 |
|---|---|---|
| `adbPath` | 空 | ADB 可执行文件路径；为空时依次查找插件数据目录、Android SDK 环境变量和 PATH |
| `defaultDevice` | 空 | 工具未传入 `serial` 时使用的设备序列号 |
| `dataDir` | `~/.ai-phone-qa` | 截图、UI XML、日志、临时文件和数据目录 |
| `commandTimeoutMs` | `20000` | 单次 ADB 命令超时时间 |
| `allowUnicodeViaAdbKeyboard` | `false` | 是否允许通过 ADBKeyboard 输入中文/Unicode |
| `adbKeyboardPackage` | `com.android.adbkeyboard` | ADBKeyboard 的包名 |

## 真机接入

### 1. 开启 Android 无线调试

在测试手机的开发者选项中打开「无线调试」，进入无线调试详情页。

### 2. 本地配对（不要把配对码发给模型）

插件当前不提供把配对码作为模型参数的 MCP 工具，避免配对密钥进入聊天记录。使用本地脚本：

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

除 `phone_health_check`、`phone_list_devices`、`phone_discover_services` 外，设备类工具都接受可选的 `serial` 参数。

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
```

这些脚本默认使用 `.tools/platform-tools/adb`；通过环境变量 `ADB_PATH`、`DEVICE`、`ADB_TIMEOUT_MS` 可以覆盖。

## 安全和边界

- 当前工具只对已授权、已连接的 Android 设备生效。
- 配对码、ADB 密钥、测试账号密码不通过模型工具参数传递。
- 点击/滑动/按键属于设备控制能力，测试时应使用测试设备和测试账号。
- 本阶段尚未实现支付/消息等危险动作的完整业务级门禁；不要在含真实支付、私人消息或重要数据的主用手机上运行自动化。
- 当前 `phone_tap_text` 依赖 Android UI 层级；微信 WebView 或某些自绘页面可能暴露的信息有限，后续会用视觉模型/OCR/OpenCV 路由补充。
- `phone_input_text` 的基础模式不要用于敏感密码输入，除非你已确认本地设备与测试环境安全。

## 版本与变更

- `v0.1.0`：Phase 1 核心实现，Android ADB 工具层、证据目录、配置、自动化测试和真机验证。
