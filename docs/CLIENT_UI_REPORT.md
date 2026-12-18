# Phase 6 进展报告：客户端设置页入口

日期：2026-12-18  
版本：`dsh-plugin-ai-phone-qa@0.6.0`

## 完成范围

### 1. DSH 客户端模块

新增根目录 `client.js`：

- 使用 DSH 客户端模块的 lazy-CJS 工厂格式。
- 通过 `window.__ModuleLoader__.load({ id, factory })` 注册。
- 客户端 `inject = ["slots"]`。
- `apply(ctx)` 使用 `ctx.slots.inject("settings.section", ...)` 注册设置区域。
- 设置区域 ID：`ai-phone-qa`。
- 设置区域标题：`AI 真机测试`。

### 2. 设置页内容

当前页面是快速开始说明，包含：

- 插件版本。
- Android 真机连接步骤。
- YAML 用例录制和执行入口说明。
- 交付包、缺陷、需求工具说明。
- 配置项与限制说明。

页面使用 React 和 DSH 主题变量，不依赖额外构建工具，也没有引入外部客户端依赖。

### 3. 包清单声明

`package.json` 新增：

- `exports["./client"] = "./client.js"`。
- `dsh.client.platform = "web"`。
- `dsh.client.inject = ["@deepseek-ai/dsh-client-ui-settings"]`。
- `files` 包含 `client.js`。

## 验证

### 单元测试

新增 `test/client.test.ts`：

- 在 `vm` 沙箱中执行客户端 bundle。
- 确认注册 id 和 factory 格式。
- 确认导出的 `apply` 和 `inject`。
- 确认 `apply` 调用 `ctx.slots.inject("settings.section", ...)`。
- 确认注册选项和页面内容包含工具说明。

全量测试结果：

```text
Test Files  16 passed (16)
Tests       54 passed (54)
```

### Web 启动图验证

在独立 `ai-phone-qa-web` profile 启动 Web GUI 后，页面启动图中包含：

```json
{
  "id": "dsh-plugin-ai-phone-qa",
  "url": "plugins/??dsh-plugin-ai-phone-qa/client.js&rev=...",
  "inject": ["@deepseek-ai/dsh-client-ui-settings"]
}
```

并确认：

- Web 页面 HTTP 200。
- 客户端 bundle URL 返回 `text/javascript` 和 200。
- 插件条目出现在 `__DSH_BOOT__` 的 entries 和 application batch 中。
- 客户端模块声明被 Host 的 client-modules 服务识别。

## 尚未完成

- 设置页目前是静态快速开始，不读取 SQLite、运行记录或设备状态。
- 没有配对向导。
- 没有任务中心、后台运行队列和实时日志。
- 没有可视化用例编辑器。
- 没有按钮直接调用 Host 工具。
- 尚未完成浏览器截图级视觉验证；已通过客户端 bundle 单元测试和 Web 启动图/资源请求验证。

## 下一步

1. 接入 DSH 客户端连接/API Gateway，读取运行记录、缺陷和交付包状态。
2. 实现任务中心列表和设备状态。
3. 增加配对向导和 ADB 连接操作。
4. 继续补齐 OCR、操作缓存、受控自愈和 iOS/多设备。
