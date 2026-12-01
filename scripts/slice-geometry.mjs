import { readFileSync } from 'node:fs';
import { calculateNineSliceRegions } from '../src/image/cropNineSlice.ts';
import { symmetricSliceBounds } from '../src/image/mirrorImage.ts';

// The browser and command line must agree on guide coordinates, including clamping
// the chosen mirror side to half the image before computing the four rectangles.
try {
  const { size, bounds, horizontal, vertical } = JSON.parse(readFileSync(0, 'utf8'));
  let effectiveBounds = bounds;
  for (const side of [horizontal, vertical]) {
    if (side !== 'none') effectiveBounds = symmetricSliceBounds(size, effectiveBounds, side);
  }
  const plan = calculateNineSliceRegions(size, effectiveBounds);
  process.stdout.write(JSON.stringify({ ...plan, effectiveBounds }));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
