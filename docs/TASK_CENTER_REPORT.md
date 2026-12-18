# 任务中心与客户端数据接入报告

日期：2026-12-18  
版本：`dsh-plugin-ai-phone-qa@0.8.0`

## 完成范围

### 1. DashboardService

新增 `src/dashboard.ts`，提供 `summary()`：

- 用例文件数量（递归扫描 casesDir 下的 YAML 文件）。
- 运行数量、缺陷数量、需求数量、性能样本数量、覆盖率快照数量和白盒运行数量。
- 最近 10 条运行。
- 最近 10 条缺陷。
- 最近 5 个交付包目录。
- 插件名称和版本。
- 数据目录路径。

只返回聚合数据和最近记录，不返回 ADB 密钥、凭据或完整 SQLite 内容。

### 2. Host 任务中心接口

新增 Host 路由：

```text
GET /ai-phone-qa/summary
```

实现：

- 通过可选服务注入 `ctx.inject(['webServer'], ...)` 等待 `webServer` 就绪。
- 在非 Web 环境中不注册该路由，插件仍可用于 CLI/桌面/工具场景。
- 使用 `webServer.register` 注册 `exact` 路径。
- 显式声明 `auth: 'required'`，鉴权策略交由 DSH Connection/WebServer 处理。
- 使用 Node handler 写入 JSON 响应；失败时返回 500 JSON 错误。

### 3. 客户端任务中心

`client.js` 的设置区域增加 `TaskCenter` 组件：

- 通过同源 fetch 读取 `/ai-phone-qa/summary`。
- 显示用例、运行、缺陷、需求、性能样本、覆盖率快照和白盒运行数量。
- 显示最近运行、最近缺陷、最近交付包。
- 提供刷新按钮。
- 加载失败时显示错误信息，保留静态快速开始说明。

### 4. 验证

#### 自动化测试

新增 `test/dashboard.test.ts`：

- 构造运行、缺陷、需求、性能样本、覆盖率快照、白盒运行和交付目录。
- 验证所有计数、最近运行、最近缺陷和最近交付包。
- 验证通过 `ctx.inject(['webServer'])` 注册任务中心路由。
- 验证路由路径、鉴权和 JSON 响应。

客户端测试同时验证客户端 bundle 中使用 `/ai-phone-qa/summary`。

全量测试结果：

```text
Test Files  19 passed (19)
Tests       63 passed (63)
```

#### 真实 Web 实例验证

启动独立 `ai-phone-qa-web` profile 后：

- Web 页面返回 HTTP 200。
- 任务中心路由被 `webServer` 服务注册。
- 携带 Web 会话请求 `GET /ai-phone-qa/summary` 返回 HTTP 200。
- 返回的真实数据：

```json
{
  "plugin": {
    "name": "dsh-plugin-ai-phone-qa",
    "version": "0.8.0"
  },
  "counts": {
    "cases": 2,
    "runs": 2,
    "defects": 1,
    "requirements": 1,
    "performanceSamples": 1
  }
}
```

- 未携带 Web 会话的请求在当前本地测试 profile 中也被 DSH 的回环准入策略授予访问；路由本身声明了 `required`，最终访问策略由 DSH 部署配置决定。
- 客户端启动图包含 `dsh-plugin-ai-phone-qa` 客户端模块，客户端 bundle 返回 HTTP 200。

## 当前限制

- 任务中心当前只读，不能启动/停止运行。
- 已增加无线调试配对/连接表单，见 [PAIRING_REPORT.md](PAIRING_REPORT.md)；尚未增加断开设备按钮。
- 没有实时日志流，需要手动刷新。
- 设备状态来自当前 ADB 查询，不保留历史在线状态。
- 运行列表只显示最近 10 条，缺陷最近 10 条。
- 没有启动任务、取消任务、重跑用例的 UI 操作。

## 下一步

1. 增加设备断开按钮。
2. 增加运行取消、重跑和跳转会话的能力。
3. 增加运行详情、步骤结果和证据预览。
4. 增加设备在线状态和最近性能采样展示。
5. 继续补齐 OCR、iOS/多设备等测试能力。
