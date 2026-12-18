# Phase 5 进展报告：白盒覆盖率导入

日期：2026-12-18  
版本：`dsh-plugin-ai-phone-qa@0.5.0`

## 完成范围

### 1. 覆盖率摘要解析

支持导入 Istanbul/Jest/Vitest 生成的 `coverage-summary.json`：

- `total.lines`
- `total.statements`
- `total.functions`
- `total.branches`
- 覆盖文件数量

解析函数：

- `parseCoverageSummary`

### 2. 覆盖率快照存储

SQLite 新增 `coverage_snapshots` 表：

- 项目名称、项目根目录和摘要文件路径。
- 采集时间。
- 行、语句、函数、分支的 total/covered/pct。
- 覆盖文件数量。

项目名称优先取目标项目 `package.json` 的 `name`，否则使用目录名。

### 3. 覆盖率工具

新增：

- `phone_import_coverage`
- `phone_list_coverage`

插件工具总数达到 **43 个**。

调用示意：

```text
phone_import_coverage({
  projectRoot: "D:/your-project",
  summaryFile: "coverage/coverage-summary.json"
})
phone_list_coverage({ projectName: "your-project" })
```

### 4. 交付包集成

当存在覆盖率快照时，交付包新增：

- `10_白盒覆盖率报告.docx`
- `11_白盒覆盖率数据.xlsx`

交付摘要和 manifest 增加 `coverageSnapshotCount`。

## 验证

新增测试：

- 解析 `coverage-summary.json` 的行/语句/函数/分支指标。
- 解析文件数量。
- 拒绝非法 JSON 和缺失必需结构的数据。
- 导入覆盖率并自动读取 `package.json` 项目名。
- 覆盖率快照持久化和项目名过滤。
- 覆盖率文件缺失错误。
- 交付包生成覆盖率报告和数据工作簿。

测试结果：

```text
Test Files  14 passed (14)
Tests       51 passed (51)
```

## 真实项目验证状态

本轮尚未在用户的小程序项目中生成并导入真实覆盖率报告，因为当前工作区没有可执行白盒测试的小程序工程源码。功能通过临时测试工程和真实文件系统解析测试验证。

已有真机/交付链路仍然保留：

- 2 个真实用例
- 2 次真实运行
- 1 条持久化缺陷
- 1 条性能样本
- 1 条需求记录

## 重要限制

- 当前只导入覆盖率摘要，不执行项目测试。
- 不设置覆盖率通过阈值。
- 不计算增量覆盖率。
- 不建立需求到覆盖率文件/行的细粒度追踪。
- 需要用户项目自行安装 Jest/Vitest coverage 并生成 `json-summary` 报告。
- 微信小程序工程需要确认覆盖率映射到源码或提供 source map。

## 下一步

1. 增加白盒测试执行器：安全执行项目 `package.json` 中已定义的测试脚本。
2. 解析 `coverage-final.json` 或 lcov，支持按文件和按行查看。
3. 增加覆盖率基线和失败阈值。
4. 实现客户端界面、OCR/操作缓存/自愈和 iOS 节点。
