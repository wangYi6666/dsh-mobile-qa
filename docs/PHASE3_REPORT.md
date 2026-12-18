# Phase 3 进展报告：客户交付包自动生成

日期：2026-12-18  
版本：`dsh-plugin-ai-phone-qa@0.3.0`

## 完成范围

Phase 3 首版实现了一个可重复执行的客户交付包生成器：

- 读取 `casesDir` 下全部 YAML 测试用例。
- 读取 SQLite 中选定 Run 的步骤、状态、耗时、错误和证据。
- 生成测试计划 Word。
- 生成测试用例 Excel。
- 生成测试执行记录 Excel（运行汇总 + 步骤明细）。
- 由失败运行/失败步骤生成缺陷候选 Excel。
- 生成测试总结报告 Word。
- 生成需求追踪矩阵 Excel。
- 复制 YAML 自动化用例。
- 复制运行证据附件。
- 生成 README、manifest 和 ZIP 包。

## 新增代码

- `src/deliverables.ts`：`DeliverableService` 和 Excel/Word/ZIP 生成逻辑。
- `src/deliverable-tools.ts`：`phone_generate_deliverables` 工具。
- `scripts/generate-deliverables.ts`：本地生成交付包脚本。
- `test/deliverables.test.ts`：交付包结构性测试。

依赖：

- `exceljs`：生成 `.xlsx`。
- `docx`：生成 `.docx`。
- `adm-zip`：生成压缩包。

## 新增工具

- `phone_generate_deliverables`

插件工具总数达到 **30 个**。

参数：

| 参数 | 说明 |
|---|---|
| `projectName` | 项目显示名 |
| `version` | 版本号 |
| `runIds` | 指定 Run；省略时使用最近 `limit` 条 |
| `limit` | 默认 10，范围 1..100 |
| `includeEvidence` | 是否复制证据，默认 true |
| `outputName` | 输出目录/压缩包名称 |

## 交付包结构

```text
项目名_AI真机测试交付包_vX.Y.Z/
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
└── 同名 .zip
```

## 数据规则

### 测试用例 Excel

字段包括：

- 用例编号、模块、标题、优先级、类型、来源。
- 前置条件、测试步骤、测试数据、预期结果。
- 最近执行状态、最近 RunId。
- 关联需求、标签、自动化文件。

用例的 `module` 和 `requirementIds` 已加入 YAML schema。缺少 `requirementIds` 时默认为空数组。

### 执行记录 Excel

包含两个工作表：

- `运行汇总`：Run 状态、设备、步骤统计、错误。
- `步骤明细`：每一步动作、状态、耗时、消息、预期结果和证据路径。

### 缺陷候选 Excel

从失败的 Run 和失败步骤生成：

- 候选编号 `BUG-CAND-001` 等。
- 严重等级按用例优先级降级映射为 P0/P1/P2/P3。
- 状态固定为“待确认”。
- 包含用例、Run、设备、预期、实际、复现步骤、证据和初步分析。
- 当前不是人工确认后的缺陷生命周期管理，必须人工复现和定级。

### 需求追踪矩阵

- 按 `requirementIds` 汇总用例。
- 关联最近执行状态。
- 没有关联需求的用例归到“未关联需求”。
- 尚未解析需求文档本身，因此该矩阵目前是“用例-需求 ID”级别的追踪。

### 证据复制

- 默认复制选定 Run 的 `run.evidence` 文件。
- 文件目标路径包含 RunId 和原始证据类型，避免重名。
- 不存在的文件记录为 warning。
- `includeEvidence=false` 可关闭复制。

## 真实验证

使用当前真实运行记录生成：

```text
D:\ai-phone-qa\data\deliverables\calculator-smoke-delivery\
D:\ai-phone-qa\data\deliverables\calculator-smoke-delivery.zip
```

结果：

- 用例数：2
- 运行数：2
- 缺陷候选：0
- 警告：0
- 测试用例工作簿：`测试用例` 2 条数据 + 表头
- 执行记录工作簿：`运行汇总` 2 条数据，`步骤明细` 18 条数据
- 缺陷工作簿：表头 + 无候选
- 需求追踪矩阵：2 条需求汇总（`DEMO-CALC-001` 与“未关联需求”）
- Word 文档均包含项目名称和用例统计内容
- ZIP 包含 30 个条目
- 证据截图/XML 已复制

## 自动化测试

```text
Test Files  9 passed (9)
Tests       36 passed (36)
```

新增测试验证：

- 生成测试计划、用例、执行记录、缺陷清单、总结、需求矩阵。
- Excel 表名、行数、单元格内容。
- 失败步骤生成缺陷候选。
- 证据文件复制。
- manifest 内容和 ZIP 生成。

## 尚未完成

- BUG 生命周期的审核、去重、状态流转、回归关联。
- 需求文档自动解析和需求追踪。
- 客户模板替换（当前使用内置模板）。
- 性能报告、白盒覆盖率报告。
- 客户端任务中心 UI。
- 多设备矩阵、iOS。
- 默认仅支持表格/文档模板，尚未接入客户 Logo、页眉定制。

## 下一步

1. 实现缺陷存储和人工确认/状态流转工具。
2. 支持客户模板导入和自定义字段映射。
3. 接入需求文档解析与需求追踪。
4. 实现插件客户端页面。
5. 进入性能、白盒和 iOS 阶段。
