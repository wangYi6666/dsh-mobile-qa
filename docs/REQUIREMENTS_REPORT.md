# 需求导入与追踪报告

日期：2026-12-18  
版本：`dsh-plugin-ai-phone-qa@0.4.3`

## 完成范围

### 1. 需求文件解析

支持：

- YAML/JSON 需求文件。
- Markdown/文本需求文件。
- Word `.docx` 需求文件：`mammoth` 提取文本后按文本规则解析。
- PDF `.pdf` 需求文件：`pdf-parse` 提取文本后按文本规则解析。
- 纯文本行支持 `REQ-001 登录功能` 形式。
- 旧版 `.doc` 不支持。
- YAML/JSON 顶层结构：`requirements` 数组，需求字段 `id`、`title`、可选 `description`、`acceptanceCriteria`、`priority`。
- Markdown 标题格式：`## REQ-LOGIN-001 登录功能`，标题下普通段落作为描述，“验收标准”下的项目符号作为验收标准。

解析函数：

- `parseRequirementsContent`
- `resolveRequirementPath`

### 2. 需求注册表

SQLite 新增 `requirements` 表：

- 需求 ID、标题、描述、验收标准 JSON、来源路径、优先级。
- 创建时间和更新时间。
- 按 ID 幂等导入：存在则更新，不存在则创建。

### 3. 需求工具

新增 3 个工具：

- `phone_import_requirements`
- `phone_list_requirements`
- `phone_get_requirement`

插件工具总数达到 **41 个**。

### 4. 交付包需求追踪集成

- 交付包 `06_需求追踪矩阵.xlsx` 现在合并：
  - 已导入的需求记录（包含没有用例覆盖的需求）。
  - 测试用例中通过 `requirementIds` 引用的需求 ID。
- 新增“需求标题”和“覆盖状态”列。
- 没有用例覆盖的需求显示为“未覆盖”。
- 未关联需求的用例归入“未关联需求”。

### 5. 未覆盖需求用例草稿

新增工具：

- `phone_generate_case_drafts`

行为：

- 默认找出没有被“非草稿用例”关联的需求并生成 YAML 草稿。
- 也可以用 `requirementIds` 指定需求。
- 草稿保存到 `<casesDir>/drafts/TC-<requirementId>.yaml`。
- 草稿包含 requirementIds、screenshot 占位步骤和 `assertText` 占位断言（“待补充预期结果”）。
- 草稿带有 `draft` 标签和 `source: requirement-draft`。
- 计算需求覆盖时忽略草稿用例，避免草稿让需求看起来已覆盖。
- 不会覆盖同 ID 的非草稿用例；`overwrite=true` 用于重新生成草稿。
- 此工具不自动编写真实业务步骤，AI/测试人员需要完善骨架后再执行。

## 真实数据验证

示例需求文件：

```text
D:\ai-phone-qa\requirements\calculator-requirements.yaml
```

导入结果：

- 需求 ID：`DEMO-CALC-001`
- 标题：计算器 7 乘 8 结果正确
- 创建 1 条，更新 0 条
- 验收标准 2 条已保存

重新生成交付包：

```text
D:\ai-phone-qa\data\deliverables\calculator-smoke-delivery_2026-12-18T13-01-39-409Z.zip
```

实际需求追踪矩阵检查：

| 需求编号 | 需求标题 | 关联用例数 | 覆盖状态 |
|---|---|---:|---|
| DEMO-CALC-001 | 计算器 7 乘 8 结果正确 | 1 | 空 |
| 未关联需求 | 空 | 1 | 空 |

需求矩阵共 2 条数据 + 表头，验证了已导入需求、用例关联和未关联需求分组。

## 自动化测试

```text
Test Files  13 passed (13)
Tests       48 passed (48)
```

新增覆盖：

- Markdown 标题、描述、验收标准解析。
- 纯文本需求行解析。
- YAML 需求文件解析。
- DOCX 需求导入（mammoth）。
- PDF 需求导入（pdf-parse）。
- 需求导入、更新、查询。
- 缺失文件错误。
- 需求矩阵标题和未覆盖状态。
- 交付包需求数量集成。

## 尚未完成

- 旧版 `.doc` 文档解析。
- 由 AI/测试人员将用例草稿完善为可执行用例（当前工具只生成骨架和占位断言）。
- 需求的版本差异分析和变更影响追踪。
- 用例与验收标准的逐条覆盖矩阵（当前是需求到用例级）。
- 客户端需求管理 UI。

## 下一步

1. 支持按验收标准生成更完整的用例步骤和缺失用例提醒。
2. 实现客户端设置页和任务中心。
3. 进入白盒覆盖率、iOS 和多设备阶段。
