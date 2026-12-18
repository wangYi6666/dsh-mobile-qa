# Phase 1 开发与验证报告

日期：2026-12-18  
仓库：`D:\ai-phone-qa`  
插件包：`dsh-plugin-ai-phone-qa@0.1.0`

## 完成范围

Phase 1 的核心无界面能力已实现：

- DeepSeek Harness（DSH / Cordis）插件入口：`ai-phone-qa`。
- 原生工具注册（`ctx.tools.register`），不依赖独立 Web 服务。
- Android ADB 设备层（TypeScript）。
- 16 个手机控制工具。
- 截图、UI XML、logcat 证据自动落盘。
- 设备连接、坐标映射基础、超时、断线相关错误处理。
- 配置 schema，支持 ADB 路径、默认设备、数据目录、超时和 ADBKeyboard 开关。
- 本地 ADB 安装脚本和本地无线配对脚本（配对码不通过模型传递）。
- 单元测试和真机开发验证脚本。
- 插件 bundle 打包、测试 profile 安装及独立 Web profile 启动验证。

## 代码结构

```text
D:\ai-phone-qa\
├── src\index.ts          # 插件入口、工具注册
├── src\config.ts         # 插件配置与 ADB 自动发现
├── src\adb.ts            # ADB 设备驱动、截图、UI、输入、logcat
├── src\ui-xml.ts         # UI XML 解析、文本匹配与点击目标排序
├── src\tools.ts          # 16 个 DSH 原生工具定义
├── src\errors.ts         # 错误结构、Abort 处理
├── test\                 # Vitest 单元测试
├── scripts\              # ADB 安装、本地配对、真机验证脚本
├── docs\DEVELOPMENT_PLAN.md
├── docs\PHASE1_REPORT.md
├── cordis.patch.yml      # DSH bundle patch
├── package.json          # bundle manifest + dsh.bundle
└── README.md
```

## 已注册工具

1. `phone_health_check`
2. `phone_list_devices`
3. `phone_discover_services`
4. `phone_connect_device`
5. `phone_disconnect_device`
6. `phone_get_device_info`
7. `phone_screenshot`
8. `phone_dump_ui`
9. `phone_tap`
10. `phone_tap_text`
11. `phone_swipe`
12. `phone_input_text`
13. `phone_keyevent`
14. `phone_start_app`
15. `phone_current_app`
16. `phone_collect_logcat`

## 自动化测试

```text
Test Files  3 passed (3)
Tests       16 passed (16)
```

覆盖：

- ADB 输出解析（设备、mDNS、分辨率、密度、PNG 尺寸、当前应用）。
- UI XML 解析、边界计算、文本匹配排序。
- 所有工具参数与输出 schema 编译。
- 插件注册 16 个工具。
- 截图、设备信息、空值清理、参数校验、`tapText` 调用传递。

## 真机验证

设备：Xiaomi 18（型号 M261DB）  
系统：Android 17 / HyperOS 4.0.6.0  
连接：WiFi 无线 ADB（ADB 37.0.3）

已验证：

| 验证项 | 结果 |
|---|---|
| ADB 健康检查 | 通过，设备连接数 1 |
| 设备信息 | Xiaomi 18，SDK 37，1120×2436，密度 480 |
| 截图 | 通过，生成 PNG 证据 |
| UI 层级导出 | 通过，一次导出 43 个节点 |
| 文本定位点击 | 通过，使用 `phone_tap_text` 点击计算器按钮 |
| 真机计算验证 | 通过，`7 × 8 = 56` |
| 滑动 | 通过 |
| HOME 键 | 通过，返回桌面 |
| 当前应用读取 | 通过，com.miui.calculator / com.miui.home |
| 应用启动 | 通过，启动小米计算器 |
| ASCII 文本输入 | 通过，在系统设置搜索框输入 `WLAN` |
| logcat 采集 | 通过，落盘证据 |
| ADB mDNS | 可用于发现无线调试连接端点 |

真机验证脚本位于 `scripts/`。其中 `verify-*` 和 `probe-settings.ts` 是开发用脚本，固定依赖测试设备上的小米计算器和系统设置页面，不属于产品自动化用例。

## DSH 集成验证

已执行：

```text
dsh plugin --profile ai-phone-qa-test add -w D:\ai-phone-qa
dsh --profile ai-phone-qa-test --dump-config
```

结果：

- 测试 profile 的 bundle 列表包含 `dsh-plugin-ai-phone-qa`。
- `--dump-config` 输出了 `# == dsh-plugin-ai-phone-qa` 和 `id: ai-phone-qa`。
- 使用独立 Web profile `ai-phone-qa-web` 安装插件后，启动 DSH Web 测试实例，HTTP 返回 200，插件 bundle 被加载。
- 测试 Web 实例已关闭，未替换当前正在使用的 DSH Web。

测试 profile 配置位于本机 DSH home 下，不属于仓库；仓库中的 README 提供了可迁移的配置方式。

## 安装包

已生成：

```text
D:\ai-phone-qa\dist\dsh-plugin-ai-phone-qa-0.1.0.tgz
```

包内包含编译后的 `lib/`、`cordis.patch.yml`、README、开发计划、ADB 安装脚本、本地配对脚本和模板占位文件。

## 当前限制与后续

Phase 1 的无界面能力已完成核心验证，但仍需进入下一阶段：

- 客户端设置页/设备向导和任务中心尚未实现。
- 无线调试配对目前通过本地脚本完成，尚无常驻 UI 向导。
- 真机录屏（screenrecord）未封装到工具中。
- 测试运行（Run）、用例模型、断言、重试和后台 Runner 属于 Phase 2。
- 测试用例自动生成、BUG 清单、Excel/Word 交付包属于 Phase 3。
- 性能、白盒、iOS/Mac 节点和多设备属于后续阶段。

## 下一步建议

Phase 2 从以下顺序开始：

1. 实现 `Run` 数据模型与 SQLite 持久化。
2. 把当前真机验证用的计算器流程抽成第一个结构化测试用例。
3. 实现执行状态机、页面等待、断言和失败截图。
4. 实现 `create_run` / `get_run_status` 等工具和后台 Runner。
5. 增加“探索路径 → 保存 YAML 用例 → 重复回归”最小闭环。
