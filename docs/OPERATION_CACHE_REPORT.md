# 操作缓存报告

日期：2026-12-18  
版本：`dsh-plugin-ai-phone-qa@0.7.1`

## 完成范围

### 1. tapText 坐标缓存

`AdbClient.tapText` 新增带校验的坐标缓存：

- 首次点击时：
  - 通过 UI dump 找到目标。
  - 记录当前前台包名和 Activity。
  - 记录目标中心坐标、资源 ID、类名和 bounds。
  - 记录当前截图的全屏和目标区域平均哈希。
  - 写入 `<dataDir>/operation-cache.json`。
- 后续点击同一目标时：
  - 检查缓存 TTL。
  - 通过 `currentApp` 校验前台包名/Activity。
  - 通过截图哈希校验页面。
  - 校验通过后直接点击缓存坐标，不执行 UI dump。
  - 校验失败后回退到正常 UI dump 流程。

### 2. 视觉指纹

使用 `pngjs` 解码 Android 截图：

- 16×16 平均哈希，共 256 位。
- 全屏哈希。
- 目标区域哈希（目标 bounds 周围增加约 20% padding）。
- 使用 Hamming 距离比较。

缓存阈值：

- 全屏距离 ≤ 16/256。
- 目标区域距离 ≤ 8/256。

### 3. 配置

新增：

- `tapTextCache`：默认 `true`。
- `tapTextCacheTtlMs`：默认 `1800000`（30 分钟）。

### 4. 受控选择器自愈

当 UI dump 成功但目标文本不存在时：

- 如果缓存中有 target.resourceId，则在当前 UI dump 中查找相同 resourceId + className 的节点。
- 只有唯一匹配时才执行自愈点击。
- 返回 `selfHeal` 字段：

```json
{
  "selfHeal": {
    "strategy": "cached-resource-id",
    "resourceId": "com.example.app:id/go",
    "className": "android.widget.Button"
  }
}
```

- 不执行模糊文本匹配。
- 没有 resourceId 或多个匹配节点时，回退为正常的 `TEXT_NOT_FOUND`。
- 该自愈依赖之前成功点击留下的缓存。

### 5. 返回结果

缓存命中时返回：

```json
{
  "ok": true,
  "matchedCount": 1,
  "cache": {
    "hit": true,
    "score": 0,
    "ageMs": 12345
  }
}
```

回退到 UI dump 后成功点击时返回 `cache.hit = false`。

## 验证

新增测试：

- PNG 同图哈希一致。
- 不同图哈希距离大于 0。
- Hamming 距离计算。
- 模拟缓存的 `tapText` 命中：不调用 `dumpUi`，直接使用缓存坐标。
- 前台 Activity 不同时拒绝缓存并回退到 UI dump。
- 目标文本消失时，使用缓存 resourceId + className 唯一节点执行自愈点击。
- 全量测试中的原有 ADB 解析和其他功能测试。

测试结果：

```text
Test Files  17 passed (17)
Tests       58 passed (58)
```

## 当前限制

- 尚未做真实设备的长期缓存命中率统计。
- 这是视觉相似度缓存，不是语义级页面理解。
- 动态页面、键盘弹出、滚动和视觉相似但目标移动的页面可能产生错误命中。
- 首次点击为写入缓存会额外读取当前应用和截图，因此首次可能比关闭缓存更慢。
- 已实现基于缓存 resourceId 的文本标签自愈，但尚未实现“点击失败后自动撤销并重试”的完整状态机。
- 尚未实现页面关系图或更完整的选择器沉淀。

## 下一步

1. 在真实设备上统计缓存命中率、节省耗时和错误回退情况。
2. 用页面结构/Activity/文本锚点进一步降低缓存误命中。
3. 将 resourceId 自愈扩展到多候选选择器和自动化失败的自动重试状态机。
4. 继续补齐任务中心、客户端实时数据、OCR、iOS/多设备等能力。
