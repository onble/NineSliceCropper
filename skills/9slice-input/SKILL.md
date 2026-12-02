---
name: 9slice-input
description: 将一张或多张游戏 UI PNG、图片附件或本地路径加工成 Cocos 九宫格纹理和对应参数。用于按钮、边框和面板的四角裁剪、镜像修复及可选的两倍拉伸视觉报告。
---

# Cocos 九宫格批处理

接受一张或多张 PNG。保留用户输入顺序；将附件解析为可读本地原图，有字节时可保存到本次暂存区。若宿主只提供聊天缩略图、无法取得原始 PNG 像素，为该项说明需要原始文件；其余继续。使用者只需给图片。视觉结论来自实际看图。

每张图默认保留 2 × 2 px 的可拉伸中心。用户可逐图指定宽和高，例如“金色面板保留 6 × 4，其余默认”。按输入序号将尺寸交给对应的单图负责人，宽高分别为至少 2 的整数。该图的预览和导出使用同一尺寸。

入口参数 `should-check` 默认为 `true`。上游自动化希望只拿资源时显式传 `should-check=false`。直接采用显式值，包括人手动传的 false。用户说“跳过最后的检查”同义。

## 建立批次

用 Node 22.18+ 执行**本 SKILL.md 同一目录的** `run.mjs`。以下的 `RUN` 表示该文件的绝对路径，路径作为独立参数传递。在其他游戏项目中使用时同样从本技能目录定位。工具依赖保留 NineSliceCropper 的源代码工作副本；技能安装采用指向该目录的链接。

~~~text
node RUN start --output-dir 新的批次目录 --should-check true -- 原图1.png 原图2.png
~~~

未指定输出位置时可省略 `--output-dir`，命令会在当前工作目录内分配唯一的 `nine-slice-*` 目录。读取 stdout 的 `batch`、`shouldCheck` 和 `items`。相同文件名按编号隔离。自然语言路径含空格时保持整段。

## 按图处理

读 [9slice-agent](references/9slice-agent.md)。多张图时为每项分派一个具备读图、执行能力的子代理，将其编号、源文件、预览目录、导出目录、RUN 绝对路径和角色说明的绝对路径一同交给它。按宿主可用槽位补充任务；没有子代理工具时在当前上下文依次执行。单图可由当前 Agent 承担同一角色。每个单图 Agent 只处理自己的一项。

子任务返回 `{index,status:"exported"}`，或 `{index,status:"skipped"|"failed",reason:"具体原因"}`。某张失败可继续处理其他图。收齐后把结果作为 UTF-8 JSON 写入批次目录下的 `outcomes.json`，顶层为 `{"items":[...]}`。调用：

~~~text
node RUN finish --batch batch.json的绝对路径 --outcomes outcomes.json的绝对路径
~~~

## 交付

`finish` 写出 `result.json`。当返回的 `review.status` 为 `prepared`，执行 [9slice-check-all](references/9slice-check-all.md)，逐页看图并写评价。为 `disabled` 或 `empty` 时直接交付各项结果；为 `error` 时告诉用户报告失败的原因并交付已导出的文件。

按输入顺序给出 PNG 和 .9slice.json 链接、跳过或失败的原因；有拼图和视觉报告时附链接。自动化调用方从 `result.json` 的 `items` 直接取路径。
