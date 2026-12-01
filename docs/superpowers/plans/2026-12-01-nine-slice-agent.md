# NineSliceCropper 单入口 Skill 实施计划

实现依据为 [九宫格 Agent 设计](../specs/2026-12-01-nine-slice-agent-design.md)。执行可使用 subagent-driven-development 或 executing-plans。交付采用一个公开入口、六份内部职责说明、共享项目几何的工具，以及独立的 Cocos 拉伸对照。

## 1. 命令行预览与成对导出

- [x] 编写用例，覆盖四条源图像素切线、左右及上下镜像、奇数中心行列、透明度、非法坐标、源文件保护和并发同名写入。
- [x] 在 `scripts/` 提供单图 `preview` 与 `export`。Python 3 与 Pillow 读取 PNG，Node 共享网页的 `calculateNineSliceRegions`、`symmetricSliceBounds`。输出源图切线叠图和候选拼图，正式导出的 PNG 与 JSON 在独立资源目录内一同发布。
- [x] 配置记录源图及尺寸、请求切线、最终切线、镜像来源、输出纹理文件名及尺寸、Cocos 的四个像素 inset。检查实物文件和原图没有被覆盖。

## 2. Python 模拟及整批检查

- [x] 用不对称的四色纹理校验常规中心、零宽、零高、零面积中心的采样，验证 20×30 导出图得到准确 40×60 的拉伸图。
- [x] 新增 `check-all`，从本批导出记录读取最终文件，按顺序生成原图／成品／2 倍九宫格拼图，保留文件名与原始排行；单项读取失败记录原因，其余照常处理。
- [x] 对照已安装的 Creator 3.8.8 引擎 UV 与顶点计算，使用可重复的引擎参照测试像素，记录版本、过滤、图集和透明度条件。

## 3. Skill 封装

- [x] 在 `skills/9slice-input/` 编写公开 SKILL.md 和包内的 agent、should9、view、check-symmetry、output、check-all 指南。提供项目发现／启用方式、实际命令与清晰的结果字段。
- [x] 批量按输入顺序建独立目录。检查默认打开，自动化显式传 false 可跳过。公开入口尊重可用并发数，机器操作失败与“不适合九宫格”分别汇报。
- [x] 检查仅注册一个公开入口，内部引用均能打开；使用支持视觉的 Agent 检查真实图像后才生成视觉结论。

## 4. 验证

- [x] 运行原项目 `npm test` 与 `npm run build`，运行新增的 Python 回归测试。
- [x] 用样图走通成功、跳过和可选报告的真实路径，人工式读取拼图，核对最终 PNG、JSON、Cocos 边距与报告次序。
- [x] 独立复查实现和交付说明，报告实测范围与运行依赖。

已用 Creator 3.8.8 Web 实际渲染的两对样图作整图比较，保留在 `tests/fixtures/cocos-3.8.8/`。人工入口试运行覆盖两张同名面板、中央徽章跳过以及拉伸后装饰偏移的报告。自动化入口用 `should-check=false` 验证异常隔离和直接交付。
