import { readFileSync } from 'node:fs';
import { calculateNineSliceRegions, validateSliceBounds } from '../src/image/cropNineSlice.ts';
import { symmetricSliceBounds } from '../src/image/mirrorImage.ts';

function checkCenterFits(bounds, center, label) {
  const width = bounds.right - bounds.left;
  const height = bounds.bottom - bounds.top;
  if (width < center.width || height < center.height) {
    throw new RangeError(`${label}之间仅有 ${width} × ${height} px，中心需要 ${center.width} × ${center.height} px，请重新选线。`);
  }
}

try {
  const { size, bounds, horizontal, vertical, centerSize } = JSON.parse(readFileSync(0, 'utf8'));
  if (![centerSize.width, centerSize.height].every(n => Number.isSafeInteger(n) && n >= 2)) {
    throw new RangeError('中心宽高都必须是至少 2 px 的整数。');
  }
  validateSliceBounds(size, bounds);
  checkCenterFits(bounds, centerSize, '原图切线');
  let effectiveBounds = bounds;
  for (const side of [horizontal, vertical]) {
    if (side !== 'none') effectiveBounds = symmetricSliceBounds(size, effectiveBounds, side);
  }
  checkCenterFits(effectiveBounds, centerSize, '有效切线');
  // Keep adjacent rows and columns inside the guides; only the inner gap is discarded.
  const plan = calculateNineSliceRegions(size, {
    left: effectiveBounds.left + Math.ceil(centerSize.width / 2),
    right: effectiveBounds.right - Math.floor(centerSize.width / 2),
    top: effectiveBounds.top + Math.ceil(centerSize.height / 2),
    bottom: effectiveBounds.bottom - Math.floor(centerSize.height / 2),
  });
  process.stdout.write(JSON.stringify({ ...plan, effectiveBounds }));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
