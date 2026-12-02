# 一张图的负责人

接收 index、source、previewDir、assetDir、RUN 和本图中心宽高（默认 2 × 2 px）。打开原图，掌握其实际像素尺寸。聊天界面显示的缩小比例不改变切线坐标；必要时放大局部或读取像素。

1. 读 [9slice-should9](9slice-should9.md)，决定是否适合。跳过时返回 index、skipped 和原图上可定位的原因。
2. 读 [9slice-view](9slice-view.md)，选线并生成候选图。
3. 读 [9slice-check-symmetry](9slice-check-symmetry.md)，打开原图、切线叠图和候选图，决定每轴的保留侧。
4. 读 [9slice-output](9slice-output.md)，用预览所用的源图切线、中心宽高和选定镜像方向导出。镜像联动后空间不足时，按本图中心尺寸重选切线，并在新的预览子目录带上相同镜像参数复核。若会破坏固定装饰，跳过并说明原因。

无读图能力或工具执行出错时返回 failed 和原因；不要把基础设施错误写为“不适合九宫格”。
