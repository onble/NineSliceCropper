# Skill 九宫格中心尺寸实施计划

按[已确认的设计](../specs/2026-12-02-skill-center-size-design.md)在现有 Python、Pillow 和 Node.js 导出流程中实施。网页工具继续使用自己的四角裁剪入口。

## 全程约束与验收重点

中心默认为 2 × 2，宽高分别为至少 2 的整数。预览与导出使用同一份几何计算结果。核验半透明像素、奇数中心的取样方向、镜像后空间不足、同批逐图覆盖，以及旧版零中心配置的读取。

## 1. 裁剪和导出

- [x] 在 `tests/test_export_cli.py` 写入默认值、自定义值、奇数、镜像、原始或有效空间不足的断言，先验证旧实现不满足新要求。
- [x] 在 `scripts/nine_slice.py` 为 preview 和 export 增加 `--center-size W H`，通过 `scripts/slice-geometry.mjs` 验证两组切线。向每个角延伸一部分中心带，再复用等尺寸矩形复制。固定边距仍取有效切线。
- [x] 导出版本 2 的配置，记录 `centerSize.width` 与 `centerSize.height`。在 `scripts/asset_pair.py` 对比 PNG 尺寸、固定边距和中心，支持版本 1 原有的零中心语义。

## 2. Skill 和验收

- [x] 更新 `skills/9slice-input/SKILL.md` 和相关 references，使单图负责人从选线到导出始终沿用该图的尺寸，并描述空间不足时如何重新选线。更新 README 的 skill 用法。
- [x] 在 `tests/test_skill_entry.py` 走 start、preview、export、finish 真实入口，验证同一批次默认值与 6 × 4 的 PNG、边距、配置和预览。人为破坏资源对，验证会被拒绝。
- [x] 运行 Python 回归、`npm test`、`npm run build`，核对本机安装入口和工作区差异。
