# 多设备执行报告

日期：2026-12-18  
版本：`dsh-plugin-ai-phone-qa@0.10.0`

## 完成范围

### 1. MultiDeviceRunService

新增 `src/multi-device.ts`：

- 接收一个用例路径和设备 serial 数组。
- 先调用现有 `RunService.validateCase` 验证用例。
- 对 serial 去重、去空，最多支持 8 台设备。
- 对每个设备并发调用现有 `RunService.runCase`。
- 单台设备抛错不会阻断其他设备，错误以 `ToolError` 形式返回。
- 每台设备保留独立 runId、Run 记录、步骤和证据。
- 汇总 `passed`、`failed` 和 `allPassed`。

### 2. 工具

新增：

- `phone_run_case_multi`

插件工具总数达到 **46 个**。

调用：

```text
phone_run_case_multi({
  casePath: "calculator-7x8.yaml",
  serials: ["192.168.1.20:5555", "192.168.1.21:5555"]
})
```

### 3. 与现有调度器兼容

现有 `TestRunner` 使用 `busySerials` 防止同一设备并发执行。多设备服务只是并发调用不同的 serial，因此：

- 不同设备可以并行执行。
- 同一设备上的重复运行仍会被 `DEVICE_BUSY` 拒绝。
- 运行取消、证据和交付包格式不需要改变。

## 验证

新增 `test/multi-device.test.ts`：

- 同一用例在多个设备上并发调用。
- 重复 serial 去重。
- 单设备失败被隔离，其他设备结果不受影响。
- 通过/失败计数和 `allPassed` 汇总。
- 空用例路径、空 serial 列表和超过 8 台设备时在运行前拒绝。
- 用例路径使用 `validateCase` 返回的解析路径。

测试结果：

```text
Test Files  21 passed (21)
Tests       67 passed (67)
```

## 当前限制

- 仅验证了单设备参数路径和模拟多设备执行；当前真机环境只有一台 Android 设备，未完成两台真实设备同时运行。
- 同一用例只能分发到多台设备，暂不支持不同设备运行不同用例或设备矩阵配置。
- 没有 UI 上的多设备启动按钮。
- 多设备总并发上限固定为 8。
- 没有自动把多设备结果合并成一个矩阵报告；现有交付包会将每个设备的运行作为独立运行记录。

## 下一步

1. 在至少两台真实 Android 设备上验证并发执行和证据收集。
2. 增加设备矩阵（不同设备执行不同用例/参数）和设备标签。
3. 在任务中心增加多设备启动入口。
4. 增加 iOS 设备节点和 OCR 能力。
