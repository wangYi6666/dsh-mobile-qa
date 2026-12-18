# OCR 文本定位报告

日期：2026-12-18  
版本：`dsh-plugin-ai-phone-qa@0.12.0`

## 完成范围

### 1. Windows 内置 OCR

新增 `scripts/ocr-windows.ps1`，调用 `Windows.Media.Ocr`：

- 读取 PNG 图片。
- 自动选择用户语言或系统可用 OCR 语言。
- 返回：
  - 引擎和识别语言。
  - 全文。
  - 逐行文本。
  - 每个词的坐标、宽高。
- 强制 stdout 使用 UTF-8，避免 Node 子进程解码中文时乱码。

### 2. OcrService

新增 `src/ocr.ts`：

- `OcrService.recognize(imagePath)` 调用 PowerShell OCR 脚本并解析 JSON。
- `normalizeOcrText` 忽略空白并转小写。
- `findOcrMatches(result, text, exact)`：
  - 将 OCR 词拼成规范化文本。
  - 支持中文 OCR 的空格分词，例如 `计 算` 匹配 `计算`。
  - 支持子串匹配和整行精确匹配。
  - 按命中的词计算边界和中心，而不是使用整行中心。
  - 支持 `index` 选择第 N 个匹配。

### 3. 工具

新增 3 个工具：

- `phone_ocr_image`：识别已有图片。
- `phone_ocr_screenshot`：截图后识别。
- `phone_ocr_tap_text`：截图、识别、定位并点击。

插件工具总数达到 **49 个**。

### 4. tapText 自动 OCR 回退

`AdbClient.tapText` 现在会在以下情况调用 OCR：

1. UI dump 抛出错误/超时。
2. UI dump 成功但目标文本不存在。
3. 文本匹配数量不足，`index` 越界。

回退链：

```text
视觉缓存 → UI dump → 缓存 resourceId 自愈 → OCR 截图回退
```

OCR 成功后：

- 按 OCR 单词/文本边界点击。
- 返回 `fallback.strategy = "ocr"`、识别行文本、匹配数和截图路径。
- 执行器将 OCR 回退信息写入步骤 details。
- OCR 截图保存为 `ocr-screenshot` 证据。
- OCR 失败时保留原始 UI dump 错误，不覆盖根因。

## 真实验证

使用真实 Android 截图：

```text
D:\ai-phone-qa\data\evidence\2026-12-18\192.168.10.202_39041\screenshot-2026-12-18T12-44-42-002Z-ee06d75c.png
```

Windows OCR 识别结果：

```json
{
  "engine": "windows-ocr",
  "language": "zh-Hans-CN",
  "text": "20 ： 44 @ 计 算 换 算 7 × 8 = 56 7 × 8"
}
```

匹配 `计算`：

- 命中行：`计 算`
- 边界：`x=425, y=199, width=76, height=38`
- 中心：`x=463, y=218`

匹配 `56`：

- 命中行：`7 × 8 = 56`
- 边界：`x=976, y=397, width=61, height=43`
- 中心：`x=1007, y=419`

说明：

- OCR 输出中的中文词之间存在空格，但匹配前会去除空白。
- `56` 的命中位置是单词级边界，不是整行中心。
- 本地脚本 `scripts/ocr-demo.ts` 和单元测试验证了匹配逻辑。

## 自动化测试

新增 `test/ocr.test.ts`：

- 空白/大小写规范化。
- 中文分词匹配。
- 多词合并边界。
- 单词级点击中心。
- 精确整行匹配与缺失文本。

全量新增 `test/ocr-fallback.test.ts`：

- 从 OCR 词边界生成回退点击目标。
- UI dump 失败时使用 OCR 成功点击。
- OCR 无匹配时保留原始 UI 错误。

测试结果：

```text
Test Files  23 passed (23)
Tests       74 passed (74)
```

## 当前限制

- OCR 仅在 Windows 上可用，依赖系统 OCR 语言包；当前环境识别语言为 `zh-Hans-CN`。
- 尚未把 OCR 文本用于 `phone_assert_text` 或 runner 断言。
- 不同分辨率、缩放和模糊屏幕会降低准确率。
- OCR 的坐标是整屏截图坐标，不处理旋转、图片缩放或状态栏偏移。
- 仅对 PNG 截图进行了真实验证。

## 下一步

1. 增加 OCR 文本断言等待。
2. 增加 iOS/Mac 节点。
3. 继续完善客户端任务启动/停止、实时日志和自愈状态机。
