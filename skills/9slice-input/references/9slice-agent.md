# 一张图的负责人

接收 index、source、previewDir、assetDir、RUN。打开原图，掌握其实际像素尺寸。聊天界面显示的缩小比例不改变切线坐标；必要时放大局部或读取像素。

1. 读 [9slice-should9](9slice-should9.md)，决定是否适合。跳过时返回 index、skipped 和原图上可定位的原因。
2. 读 [9slice-view](9slice-view.md)，选线并生成候选图。
3. 读 [9slice-check-symmetry](9slice-check-symmetry.md)，打开原图、切线叠图和候选图，决定每轴的保留侧。
4. 读 [9slice-output](9slice-output.md)，用同一组源图切线和选定镜像方向导出。成功即返回；批量评价由入口统一安排。

无读图能力或工具执行出错时返回 failed 和原因；不要把基础设施错误写为“不适合九宫格”。
