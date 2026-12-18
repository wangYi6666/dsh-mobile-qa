# 无线调试配对向导报告

日期：2026-12-18  
版本：`dsh-plugin-ai-phone-qa@0.9.0`

## 完成范围

### 1. ADB 配对核心

`AdbClient` 新增 `pairDevice(address, code)`：

- 调用 `adb pair <address> <code>`。
- 成功判断基于 `Successfully paired`。
- 失败返回 `ADB_PAIR_FAILED` 错误码和截断后的 ADB 消息。
- 配对码不作为模型工具参数暴露，也不写入数据库或日志。

### 2. 设备操作服务

新增 `DeviceActionService`：

- `pair`：校验 `host:port` 和六位配对码后调用 ADB 配对。
- `connect`：校验 `host:port` 后调用 ADB 连接。
- `disconnect`：校验地址后调用 ADB 断开；地址可省略。
- 只接受这三种操作。

### 3. Host 设备操作接口

新增：

```text
POST /ai-phone-qa/device-action
Content-Type: application/json
```

示例：

```json
{ "type": "pair", "address": "192.168.1.20:37123", "code": "123456" }
```

```json
{ "type": "connect", "address": "192.168.1.20:5555" }
```

```json
{ "type": "disconnect", "address": "192.168.1.20:5555" }
```

安全边界：

- 只接受 `application/json`。
- 请求体最多 32 KB。
- 路由声明 `auth: 'required'`，最终访问控制由 DSH 部署配置决定。
- 配对码只存在于浏览器请求和 ADB 子进程参数中，不进入模型上下文、SQLite 或应用日志。
- 错误响应不包含配对码。
- 未提供 `phone_pair_device` 工具，避免配对码作为工具参数进入聊天记录。

### 4. 客户端配对与连接表单

`client.js` 的“AI 真机测试”设置区域新增：

- 配对地址输入框。
- 配对码输入框（type=password，仅保存在组件内存）。
- 六位配对码校验后调用 Host 设备操作接口。
- 配对成功后清空配对码并刷新任务中心。
- 连接地址输入框和连接按钮。
- 配对/连接结果和错误提示。

### 5. 任务中心设备状态

任务中心 summary 现在包含：

- ADB 设备列表：serial、state、connection、model、product。
- mDNS 发现服务列表。
- 设备查询失败时的 `deviceWarnings`。

## 测试

新增 `test/device-actions.test.ts`：

- pair/connect/disconnect 路由到 ADB。
- 无效地址和无效配对码在调用 ADB 前被拒绝。
- 错误信息不回显配对码。
- 未知操作被拒绝。

新增 `test/adb.test.ts` 用例：

- 解析 ADB 配对成功输出。
- 解析 ADB 配对失败输出。

任务中心路由测试还验证：

- 注册摘要与设备操作两个路由。
- JSON 请求体解析。
- 无效配对码返回 400 和错误码 `DEVICE_ACTION_INVALID_CODE`。
- 请求体不包含配对码的原样回显。

全量测试结果：

```text
Test Files  19 passed (19)
Tests       63 passed (63)
```

## 当前限制

- 尚未用真实配对码完成一次成功的无线调试配对验证；当前使用单元测试和错误路径验证。
- 客户端尚未提供断开设备按钮。
- 配对/连接表单没有 QR 扫描或自动发现配对服务端点。
- 仅支持 Android ADB 无线调试，不支持 iOS。

## 下一步

1. 在真实设备上验证配对、连接和断开完整流程。
2. 增加设备断开按钮和连接状态刷新。
3. 增加设备在线状态、默认设备选择和任务启动/停止按钮。
4. 继续补齐 OCR、iOS/多设备等能力。
