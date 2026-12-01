# 导出一项资源

~~~text
node RUN export --input SOURCE --output-dir ASSET_DIR --bounds L R T B --horizontal H --vertical V
~~~

ASSET_DIR 是 start 分配的未使用目录。读取成功 stdout 的 `png`、`config`。资源对使用同一文件名前缀，如 `panel.png` 和 `panel.9slice.json`。配置的 `requestedBounds`、`effectiveBounds` 均为原图切线；使用方在 Cocos SpriteFrame 设置 `cocos.insetLeft / insetRight / insetTop / insetBottom` 的像素值，Sprite 选择 SLICED。纹理尺寸位于 `texture`。

正式结果直接返回给父 Agent。不再为本图发起一轮视觉评价。若从中断恢复且目录已存在，应核对本批次源图、最终配置与文件后复用已完成的结果，或报告冲突。
