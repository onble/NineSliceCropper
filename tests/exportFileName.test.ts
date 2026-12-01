import { buildExportFileName, validateFileNameSuffix } from '../src/image/exportFileName.js';

let passed = 0;
function equal(actual: unknown, expected: unknown, label: string): void {
  if (actual !== expected) throw new Error(`${label}\nExpected: ${expected}\nActual: ${actual}`);
  passed += 1;
}

const modes = [
  ['none', 'none', ''],
  ['left', 'none', '-左侧镜像'],
  ['right', 'none', '-右侧镜像'],
  ['none', 'top', '-上侧镜像'],
  ['none', 'bottom', '-下侧镜像'],
  ['left', 'top', '-左上角镜像'],
  ['left', 'bottom', '-左下角镜像'],
  ['right', 'top', '-右上角镜像'],
  ['right', 'bottom', '-右下角镜像'],
] as const;

for (const [horizontal, vertical, marker] of modes) {
  equal(buildExportFileName('面板.PNG', true, '-九宫格裁剪', horizontal, vertical),
    `面板${marker}-九宫格裁剪.png`, `Names reflect ${horizontal}/${vertical} source`);
  equal(buildExportFileName('面板.PNG', false, ':invalid', horizontal, vertical),
    '面板.png', `Disabled suffix omits all markers for ${horizontal}/${vertical}`);
}

equal(buildExportFileName('button.png', true, '-small', 'left'),
  'button-左侧镜像-small.png', 'Existing four-argument calls preserve horizontal naming');
equal(buildExportFileName('button.png', true, '-small', 'none'),
  'button-small.png', 'Existing non-mirror naming is unchanged');
equal(buildExportFileName('.png', true, '-small', 'none', 'bottom'),
  '图片-下侧镜像-small.png', 'Empty image basename retains fallback');
equal(validateFileNameSuffix('-small'), null, 'Valid custom suffix');

for (const suffix of ['', '   ', '/bad', 'bad\nname']) {
  let rejected = false;
  try {
    buildExportFileName('button.png', true, suffix, 'right', 'top');
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    rejected = true;
  }
  equal(rejected, true, `Invalid enabled suffix is rejected: ${JSON.stringify(suffix)}`);
}

console.log(`Export filename tests passed: ${passed}`);
