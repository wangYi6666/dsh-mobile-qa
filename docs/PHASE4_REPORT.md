# Phase 4 进展报告：包级性能采集与交付报告

日期：2026-12-18  
版本：`dsh-plugin-ai-phone-qa@0.4.0`

## 完成范围

### 1. Android 性能快照

新增 ADB 性能采集能力，从真实设备执行：

- `dumpsys meminfo <package>`：PSS、RSS、Swap PSS。
- `dumpsys gfxinfo <package>`：累计帧数、Janky frames、Janky 百分比、帧耗时 P50/P90/P95/P99、GPU P50/P90/P95/P99。
- `dumpsys cpuinfo`：目标包及子进程的瞬时 CPU 百分比合计。

新增解析函数：

- `parseMemInfo`
- `parseGfxInfo`
- `parseCpuInfoForPackage`

### 2. 性能数据持久化

SQLite 新增 `performance_samples` 表，保存：

- 设备序列号、包名、采集时间、RunId、CaseId、标签。
- 内存 PSS/RSS/Swap。
- CPU 百分比。
- 帧总数、Janky 帧数量/比例。
- 帧和 GPU 百分位。
- 扩展 metadata。

### 3. 性能工具

新增：

- `phone_collect_performance`
- `phone_list_performance`

插件工具总数达到 **37 个**。

### 4. 交付包集成

当存在性能样本时，交付包新增：

- `08_性能分析报告.docx`
- `09_性能采样数据.xlsx`

交付摘要和 manifest 增加 `performanceSampleCount`。

## 真机实测

设备：Xiaomi 18（`com.miui.calculator`，计算器结果页）

采集到的真实样本：

```json
{
  "id": 1,
  "packageName": "com.miui.calculator",
  "label": "计算器结果页",
  "pssKb": 52207,
  "rssKb": 171056,
  "swapPssKb": 15982,
  "cpuPercent": 0.4,
  "totalFrames": 5611,
  "jankyFrames": 1592,
  "jankyPercent": 28.37,
  "frameP50Ms": 17,
  "frameP90Ms": 19,
  "frameP95Ms": 20,
  "frameP99Ms": 21,
  "gpuP50Ms": 13,
  "gpuP90Ms": 16,
  "gpuP95Ms": 16,
  "gpuP99Ms": 17
}
```

该样本已写入 SQLite，并用于重新生成真实交付包：

```text
D:\ai-phone-qa\data\deliverables\calculator-smoke-delivery_2026-12-18T12-58-10-999Z.zip
```

验证：

- 交付包包含 08 性能分析报告和 09 性能采样数据。
- 性能 Excel 的 `性能采样` 工作表 1 条数据 + 表头，PSS=52207、Janky=28.37。
- 性能报告 Word 包含“性能分析报告”和“PSS 平均值”等内容。
- ZIP 包含 32 个条目。

## 自动化测试

```text
Test Files  11 passed (11)
Tests       40 passed (40)
```

新增覆盖：

- meminfo/gfxinfo/cpuinfo 输出解析。
- 性能快照持久化和过滤查询。
- 性能服务采集和输入校验。
- 交付包生成性能报告和性能采样工作簿。

## 重要限制

- 当前是 **Android 包级**性能数据，不是微信小程序级性能。
- `com.tencent.mm` 的 PSS/CPU 不能直接归因为某个小程序自身资源消耗。
- `gfxinfo` 是累计统计，需要固定场景或对比前后增量。
- 未实现 `wx.getPerformance` 和测试构建埋点，未实现版本基线和阈值回归。
- 未实现应用冷启动耗时、接口耗时和小程序首屏的精确数据采集。

## 下一步

1. 在测试小程序构建中接入 `wx.getPerformance` 与自定义埋点（需要项目源码/测试构建权限）。
2. 增加性能基线、版本对比和自动异常检测。
3. 补齐客户端设置页、配对向导和任务中心。
4. 进入白盒覆盖率、iOS 和多设备阶段。
