# 导出一项资源

~~~text
node RUN export --input SOURCE --output-dir ASSET_DIR --bounds L R T B --horizontal H --vertical V --center-size W H
~~~

ASSET_DIR 是 start 分配的未使用目录。读取成功 stdout 的 `png`、`config`。资源对使用同一文件名前缀，如 `panel.png` 和 `panel.9slice.json`。配置的 `requestedBounds`、`effectiveBounds` 均为原图切线；使用方在 Cocos SpriteFrame 设置 `cocos.insetLeft / insetRight / insetTop / insetBottom` 的像素值，Sprite 选择 SLICED。纹理尺寸位于 `texture`。

沿用该图预览的 W、H，默认 2 × 2 时可省略整个参数。新版配置的 `centerSize` 记录宽、高；PNG 宽减去左右 inset、高减去上下 inset 应分别等于 W、H。较早的零中心 PNG 需从原图重导才能取得这些像素。

正式结果直接返回给父 Agent。恢复中断任务时核对源图、镜像、有效切线和本次要求的中心尺寸，再复用符合要求的结果。
