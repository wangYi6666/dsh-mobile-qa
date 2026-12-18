# iOS WebDriverAgent 节点报告

日期：2026-12-18  
版本：`dsh-plugin-ai-phone-qa@0.13.0`

## 完成范围

### 1. IosWdaClient

新增 `src/ios-wda.ts`：

- 通过外部 WebDriverAgent HTTP 服务访问 iOS 设备或模拟器。
- 支持：
  - `GET /status`：读取 WDA 健康状态。
  - `POST /session`：创建并复用 WebDriver 会话。
  - `POST /session/{id}/elements`：使用 predicate string 按 `label`、`name`、`value` 查找元素。
  - `POST /session/{id}/element/{elementId}/click`：点击元素。
  - `GET /session/{id}/screenshot`：获取截图并保存到 `dataDir/evidence/ios`。
- 支持 `label`, `name`, `value` 的 substring/exact 匹配。
- 支持零基 `index`。
- HTTP 请求超时、不可达和 WDA 命令错误会转换为结构化错误。

### 2. 工具

新增 3 个 iOS 工具：

- `ios_wda_status`
- `ios_wda_screenshot`
- `ios_wda_tap_text`

插件工具总数达到 **52 个**。

### 3. 配置

新增：

- `iosWdaBaseUrl`：默认 `http://127.0.0.1:8100`。
- `iosWdaTimeoutMs`：默认 30000。

## 测试

新增 `test/ios-wda.test.ts`：

- 读取 `/status`。
- 创建并复用同一个 WebDriver 会话。
- 生成 predicate string 并按 exact 匹配。
- 点击匹配元素。
- 无匹配元素错误。
- 截图解码并写入 `dataDir/evidence/ios`。
- WDA 命令错误与不可达错误。

全量测试结果：

```text
Test Files  24 passed (24)
Tests       77 passed (77)
```

## 当前限制

- 需要用户自行在 Mac/可运行环境中安装、签名和启动 WebDriverAgent，并把 HTTP 端口转发到插件可访问地址。
- 当前仅实现状态、截图和按文本点击；没有 iOS 完整 YAML 执行器、iOS Run 数据库和 iOS 交付包结果。
- 尚未连接真实 iOS 设备或模拟器；所有 HTTP 交互使用模拟响应验证。
- WDA 对 predicate string 和元素 ID 的具体响应格式会随版本变化，需要真机验证。

## 下一步

1. 在真实 iOS 设备/模拟器上验证 WDA 会话、predicate 查找和点击。
2. 将 iOS 运行接入统一 RunStore 和交付包。
3. 增加 iOS 等待断言、应用启动和录屏能力。
4. 继续补齐客户端任务启动/停止、实时日志等能力。
