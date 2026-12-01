# NineSliceCropper

一个完全在浏览器本地运行的九宫格 PNG 裁剪工具。它会删除可拉伸的中间区域，将四个角重新拼接成更小的 PNG，并完整保留透明通道。

## 让 AI 处理游戏 UI

公开技能是 [9slice-input](skills/9slice-input/SKILL.md)。在支持视觉的 Codex 中调用：

~~~text
用 $9slice-input 处理这三张按钮图，给我 Cocos 素材和拉伸报告。
用 $9slice-input 处理 panel.png，should-check=false。
~~~

AI 会看原图选线、判断是否镜像，并对每个适合的素材导出同名 PNG 和 `.9slice.json`。左右上下边距在 JSON 的 `cocos.insetLeft`、`insetRight`、`insetTop`、`insetBottom` 中。导入 Cocos 时使用完整纹理，保持透明边，在 SpriteFrame 设置这四个像素边距，将 Sprite 类型设为 SLICED。原图切线可在 `requestedBounds` 查到，镜像后的有效切线在 `effectiveBounds`。

默认对一批已导出文件做一次 2 倍拉伸拼图及逐图评价。其他自动化只需要素材时显式传 `should-check=false`。结果按原输入顺序记录到 `result.json`，同名文件分目录保存。报告对应 Creator 3.8.8、独立未裁边纹理、线性过滤和标准 UI 材质。中心宽高为 0 时从相邻像素线性采样。[Cocos Sprite 渲染模式](https://docs.cocos.com/creator/3.8/manual/en/ui-system/components/editor/sprite.html#rendering-modes)

### 运行与注册

AI 工具需要 Node.js 22.18+、Python 3.10+ 和 Pillow；批量检查用到 NumPy。可在项目虚拟环境中运行 `python -m pip install -r scripts/requirements.txt`，也可设置 `NINESLICE_PYTHON` 指定解释器。工具会探测项目虚拟环境、系统 Python 与本机 Codex 捆绑的 Python。网页仍可单独使用。

输入使用原始 PNG。16 位真彩色 PNG 若使用单一透明色键（tRNS），命令会提示先转存为带独立 alpha 通道的 RGBA PNG，避免两个近似颜色被错误地一起抠掉。

在 Windows PowerShell 中从本仓库根目录执行以下命令，可将唯一公开入口链接到个人技能目录。链接指向当前工作副本，因此项目脚本和 Skill 会一起更新。

~~~powershell
$skillsPath = Join-Path $env:USERPROFILE '.agents/skills'
New-Item -ItemType Directory -Force -Path $skillsPath | Out-Null
New-Item -ItemType Junction -Path (Join-Path $skillsPath '9slice-input') -Target (Resolve-Path 'skills/9slice-input')
~~~

打开新会话即可调用技能。也可以从仓库直接运行单图工具（输出目录须为新目录）：

~~~text
node skills/9slice-input/run.mjs preview --input button.png --bounds 12 88 8 32 --output-dir out/preview
node skills/9slice-input/run.mjs export --input button.png --bounds 12 88 8 32 --horizontal left --output-dir out/asset
~~~

用 `npm test` 运行网页与批次逻辑回归，用安装了上述依赖的 Python 运行 `python -m unittest discover -s tests -p "test_*.py"` 运行 PNG 导出、Cocos 采样和拼图检查。

## 本地运行

```bash
npm install
npm run dev


本地局域网服务
npm run dev -- --host 0.0.0.0
```

构建与测试：

```bash
npm test
npm run build
```

## 像素坐标模型

`left` 和 `top` 分别是从源图左侧、顶部开始计算的切片坐标。`right` 和 `bottom` 是右侧切片线的 X 坐标与下侧切片线的 Y 坐标，不是边距值。所有边界均为整数像素，并满足：

```text
0 < left <= right < imageWidth
0 < top <= bottom < imageHeight
```

导出时通过四次源区域与目标区域尺寸完全相同的 `drawImage` 调用完成拼接，因此不会缩放或插值四角像素。小于 2 × 2 像素的图片可以预览，但无法形成四个非空角区域，因此不能导出。

## 切换图片时继承切片参数

上传或拖入下一张 PNG 时，同尺寸图片直接沿用上一张图片的有效切片坐标；尺寸变化时，左右切线分别按新旧宽度比例换算，上下切线分别按新旧高度比例换算。例如横向切线位于 30% 和 60% 处，换图后仍位于对应比例位置。

换算结果四舍五入到整数像素，并限制在图片内部，以保留至少 1 像素的边角。左右、上下镜像模式和导出命名设置继续保留；开启镜像的方向在换算后仍保持对应边距对称。首次加载或上一张图片无法裁剪时使用默认切线；加载失败不会替换当前图片和切片参数。点击「重置」恢复当前图片的默认切线并关闭两个方向的镜像。

## 左右、上下与四角对称修复

对称修复提供两组独立选项，可以单独开启，也可以组合使用：

- **左右对称**：以左为准时保留左半边并镜像到右半边；以右为准时保留右半边并镜像到左半边。
- **上下对称**：以上为准时保留上半边并镜像到下半边；以下为准时保留下半边并镜像到上半边。
- **四角对称**：同时启用两个方向，保留所选侧交汇的一个角并镜像到其余三角。例如「以左为准」＋「以下为准」保留左下角；其他组合可选择左上、右上或右下角。

每组关闭时仅取消该方向的镜像；两组均关闭时使用原图像素。镜像不会缩放图片，保留透明通道。奇数宽度的中心列不参与左右复制，奇数高度的中心行不参与上下复制；同时开启两个方向时，中心行、列仍会沿另一方向镜像，最中心像素保持原样。编辑区和输出预览会立即更新。

启用某一方向时，以所选一侧的切片边距同步另一侧（最大为对应原图宽度或高度的一半，向下取整）。随后拖动该方向的任一切片线或输入坐标，两侧都会联动，保证裁剪结果和 Cocos 边距对称。未开启镜像的方向仍可独立调整。

点击「导出 PNG」即可得到九宫格 PNG，并继续进行无损优化。开启「添加文件名尾缀」时，文件名会标注镜像来源，例如「左侧镜像」「下侧镜像」或「左下角镜像」。关闭两个方向会恢复原图像素，保留当前切片位置；「重置」同时恢复默认切片和原图。重新上传图片会保留两个方向的镜像设置。

## 导出文件名

「输出结果」面板提供「添加文件名尾缀」开关，默认开启，尾缀为 `-九宫格裁剪`。开启时显示输入框，可修改包含连接符在内的完整尾缀，尾缀添加在 `.png` 之前；关闭时隐藏输入框，并按原文件名导出（不添加镜像方向标记）。

离开尾缀输入框时会校验，拒绝空白尾缀、`< > : " / \ | ? *` 和控制字符。无效内容会显示错误并阻止导出；可修改后再次离开输入框，或关闭尾缀开关。点击导出时也会校验。切换开关会保留已输入的内容，重新上传图片不重置命名设置。

## 预览缩放与平移

上方「源图片」操作窗口也支持视图调整：

- 滚动鼠标滚轮，以鼠标所在位置为中心缩放；拖动图片或空白处可平移。
- 拖动切片线仍然调整切片边界，放大或平移后也按准确的源图像素计算。
- 下方滑块和百分比同步显示缩放，范围为 10%–3200%；这里的 100% 为图片适应窗口的初始显示比例。
- 点击「居中复原」恢复初始比例并居中，只复原上方视图，保留切片、镜像设置和下方预览视图。
- 调整切片或镜像方向时保留当前视图；重新上传图片或点击顶部「重置」会复原视图。

下方「四角拼接预览」使用原始像素比例：

- 在下方「四角拼接预览」窗口内滚动鼠标滚轮，以鼠标所在位置为中心放大或缩小。
- 按住鼠标左键拖动，可移动预览图片，移出窗口后松开也会结束拖动。
- 窗口下方的滑块调节缩放比例，后面的数字同步显示当前百分比，范围为 10%–3200%。
- 点击「1:1 居中复位」，恢复 100% 原始像素比例并回到窗口中心。
- 调整切片或镜像方向时保留当前视图；重新上传图片或点击顶部「重置」会恢复 1:1 居中。

缩放与平移只影响预览，不改变图片像素、九宫格边距或导出 PNG 的尺寸。

## 无损 PNG 优化

导出时会在独立 Web Worker 中使用 OxiPNG WASM 自动优化浏览器生成的基础 PNG：

- 固定使用无损优化，不缩放、不量化颜色。
- 禁用透明像素 RGB 改写（`optimiseAlpha: false`）。
- 只有优化结果尺寸严格更小时才采用；相等或更大时保留基础 PNG。
- Worker 异常、浏览器不支持或 30 秒超时时，仍会正常导出基础 PNG。
- 界面会显示优化前后的文件体积与缩减比例。

使用的 `@jsquash/oxipng` 采用 Apache-2.0 许可证，底层 OxiPNG 采用 MIT 许可证。
