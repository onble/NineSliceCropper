import './style.css';
import { clampInteger, displayToSourcePixel } from './editor/coordinate.js';
import { createImageViewport } from './editor/imageViewport.js';
import { setupEditorResize } from './editor/editorResize.js';
import { calculateNineSliceRegions, composeNineSlice, scaleSliceBounds, validateSliceBounds } from './image/cropNineSlice.js';
import { createWorkerPngOptimizer, optimizePng } from './image/optimizePng.js';
import { composeMirror, symmetricSliceBounds, type MirrorMode, type VerticalMirrorMode } from './image/mirrorImage.js';
import { buildExportFileName, validateFileNameSuffix } from './image/exportFileName.js';
import type { ImageSize, SliceBounds } from './types.js';

type BoundKey = keyof SliceBounds;

interface LoadedImage {
  element: HTMLImageElement;
  fileName: string;
  objectUrl: string;
  size: ImageSize;
}

interface DragState {
  key: BoundKey;
  pointerId: number;
  target: HTMLElement;
}

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('找不到应用根节点。');

app.innerHTML = `
  <main class="app-shell">
    <header class="app-header">
      <div class="actions" aria-label="文件操作">
        <label class="button button-primary" for="file-input" role="button" tabindex="0">上传 PNG</label>
        <input id="file-input" type="file" accept="image/png,.png" hidden />
        <button id="reset-button" class="button" type="button" disabled>重置</button>
        <button id="export-button" class="button button-accent" type="button" disabled>导出 PNG</button>
      </div>
    </header>

    <p id="status" class="status" role="status" aria-live="polite"></p>

    <section class="workspace">
      <div class="canvas-column">
      <article id="editor-card" class="panel editor-card">
        <div class="panel-heading">
          <div>
            <p class="section-label">源图片</p>
            <h2 id="source-title">尚未加载图片</h2>
          </div>
          <span id="source-size" class="size-badge">—</span>
        </div>

        <div id="drop-zone" class="drop-zone" aria-label="可缩放和拖动的源图片操作区" aria-describedby="editor-hint">
          <div id="empty-state" class="empty-state">
            <div class="upload-mark" aria-hidden="true">↥</div>
            <strong>将 PNG 拖到这里</strong>
            <span>也可以点击“上传 PNG” · 图片不会离开你的浏览器</span>
          </div>
          <div id="editor-stage" class="editor-stage" hidden>
            <canvas id="editor-canvas" aria-label="源图片编辑器"></canvas>
            <div class="guide vertical" data-key="left" role="slider" aria-label="左侧切片线" tabindex="0"></div>
            <div class="guide vertical" data-key="right" role="slider" aria-label="右侧切片线" tabindex="0"></div>
            <div class="guide horizontal" data-key="top" role="slider" aria-label="上侧切片线" tabindex="0"></div>
            <div class="guide horizontal" data-key="bottom" role="slider" aria-label="下侧切片线" tabindex="0"></div>
          </div>
        </div>
        <div class="preview-controls" aria-label="源图视图控制">
          <label for="editor-zoom">缩放</label>
          <input id="editor-zoom" type="range" min="10" max="3200" step="1" value="100" disabled />
          <output id="editor-zoom-value" for="editor-zoom">100%</output>
          <button id="editor-reset" class="button preview-reset" type="button" disabled>居中复原</button>
        </div>
        <p id="editor-hint" class="editor-hint">滚轮放大 / 缩小 · 按住左键或中键拖动图片或空白处平移 · 左键拖动切片线调整边界（也可用方向键或右侧坐标输入）· 100% 为适应窗口的初始比例</p>
        <div id="editor-resize" class="editor-resize" role="separator" tabindex="0" aria-label="调整源图片窗口高度" aria-orientation="horizontal" aria-controls="editor-card" title="上下拖动调整高度；方向键微调，双击恢复默认高度"><span aria-hidden="true">↕ 调整高度</span></div>
      </article>

      <section class="panel preview-panel">
        <div class="panel-heading">
          <div>
            <p class="section-label">实时输出</p>
            <h2>四角拼接预览</h2>
          </div>
          <span id="preview-size" class="size-badge">—</span>
        </div>
        <div id="preview-empty" class="preview-empty">裁剪结果将在这里实时显示。</div>
        <div id="preview-wrap" class="preview-wrap" aria-label="可缩放和拖动的输出预览" aria-describedby="preview-hint" hidden>
          <canvas id="output-canvas" aria-label="九宫格裁剪输出预览"></canvas>
        </div>
        <div class="preview-controls" aria-label="预览视图控制">
          <label for="preview-zoom">缩放</label>
          <input id="preview-zoom" type="range" min="10" max="3200" step="1" value="100" disabled />
          <output id="preview-zoom-value" for="preview-zoom">100%</output>
          <button id="preview-reset" class="button preview-reset" type="button" disabled>1:1 居中复位</button>
        </div>
        <p id="preview-hint" class="preview-hint">滚轮放大 / 缩小 · 按住鼠标左键或中键拖动 · 仅调整预览显示比例</p>
      </section>
      </div>

      <aside class="side-column">
        <section class="panel settings-panel">
          <div class="panel-heading compact">
            <div>
              <p class="section-label">切片边界</p>
              <h2>源图坐标</h2>
            </div>
            <span class="unit">px</span>
          </div>
          <div class="field-grid">
            <label><span>左侧</span><input id="left-input" data-key="left" type="number" step="1" inputmode="numeric" disabled /></label>
            <label><span>右侧 X</span><input id="right-input" data-key="right" type="number" step="1" inputmode="numeric" disabled /></label>
            <label><span>上侧</span><input id="top-input" data-key="top" type="number" step="1" inputmode="numeric" disabled /></label>
            <label><span>下侧 Y</span><input id="bottom-input" data-key="bottom" type="number" step="1" inputmode="numeric" disabled /></label>
          </div>
          <p id="bounds-error" class="field-error" aria-live="polite"></p>
          <div class="mirror-settings">
            <div class="mirror-heading">
              <span>对称修复</span>
              <button id="mirror-details-button" class="text-button" type="button" aria-expanded="false" aria-controls="mirror-details">详细信息</button>
            </div>
            <div id="mirror-label" class="mirror-axis-label">左右对称</div>
            <div class="mirror-options" role="radiogroup" aria-labelledby="mirror-label" aria-describedby="mirror-hint">
              <label class="mirror-option">
                <input type="radio" name="mirror-mode" value="none" checked />
                <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m5 17 5-6 4 4 3-3 4 5"/><circle cx="16" cy="8" r="1"/></svg>不启用</span>
              </label>
              <label class="mirror-option">
                <input type="radio" name="mirror-mode" value="left" />
                <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M12 2v20" stroke-dasharray="2 2"/><path d="M9 5H3v14h6Z" fill="currentColor" fill-opacity=".25"/><path d="M15 5h6v14h-6" stroke-dasharray="2 2"/><path d="M8 12h9m-3-3 3 3-3 3"/></svg>以左为准</span>
              </label>
              <label class="mirror-option">
                <input type="radio" name="mirror-mode" value="right" />
                <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M12 2v20" stroke-dasharray="2 2"/><path d="M15 5h6v14h-6Z" fill="currentColor" fill-opacity=".25"/><path d="M9 5H3v14h6" stroke-dasharray="2 2"/><path d="M16 12H7m3-3-3 3 3 3"/></svg>以右为准</span>
              </label>
            </div>
            <div id="vertical-mirror-label" class="mirror-axis-label">上下对称</div>
            <div class="mirror-options" role="radiogroup" aria-labelledby="vertical-mirror-label" aria-describedby="mirror-hint">
              <label class="mirror-option">
                <input type="radio" name="vertical-mirror-mode" value="none" checked />
                <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m5 17 5-6 4 4 3-3 4 5"/><circle cx="16" cy="8" r="1"/></svg>不启用</span>
              </label>
              <label class="mirror-option">
                <input type="radio" name="vertical-mirror-mode" value="top" />
                <span><svg class="mirror-icon-vertical" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M12 2v20" stroke-dasharray="2 2"/><path d="M9 5H3v14h6Z" fill="currentColor" fill-opacity=".25"/><path d="M15 5h6v14h-6" stroke-dasharray="2 2"/><path d="M8 12h9m-3-3 3 3-3 3"/></svg>以上为准</span>
              </label>
              <label class="mirror-option">
                <input type="radio" name="vertical-mirror-mode" value="bottom" />
                <span><svg class="mirror-icon-vertical" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M12 2v20" stroke-dasharray="2 2"/><path d="M15 5h6v14h-6Z" fill="currentColor" fill-opacity=".25"/><path d="M9 5H3v14h6" stroke-dasharray="2 2"/><path d="M16 12H7m3-3-3 3 3 3"/></svg>以下为准</span>
              </label>
            </div>
            <p id="mirror-summary" class="mirror-summary" role="status">保持原图</p>
            <p id="mirror-hint" class="mirror-hint">两个方向可独立选择，同时启用即可四角对称。例如「以左为准」＋「以下为准」保留左下角。</p>
            <div id="mirror-details" class="mirror-details" hidden>
              <p><strong>左右对称：</strong>以左或右半边为准，沿图片竖直中线镜像到另一半。</p>
              <p><strong>上下对称：</strong>以上或下半边为准，沿图片水平中线镜像到另一半。</p>
              <p><strong>四角对称：</strong>同时启用两个方向，以它们交汇的角为准。例如「以左为准」＋「以下为准」保留左下角，将它镜像到其余三角；四种角都可以选择。</p>
              <p><strong>镜像标准：</strong>逐像素复制颜色和透明度，图片尺寸不变。奇数宽度的中心列不参与左右翻转，奇数高度的中心行不参与上下翻转；另一方向的镜像仍会作用于它们。</p>
              <p><strong>切片边界：</strong>以所选一侧的边距同步另一侧，最多为该方向尺寸的一半（向下取整）。启用的方向切片线联动，预览、导出和 Cocos 边距同步生效。</p>
              <p>两个方向都选“不启用”会恢复原图像素，保留当前切片边界；顶部“重置”同时恢复初始边界和原图。</p>
            </div>
          </div>
        </section>

        <section class="panel border-panel" aria-labelledby="border-heading">
          <p class="section-label">预览显示</p>
          <h2 id="border-heading">图片边缘线</h2>
          <div class="border-settings">
            <label for="border-color">颜色</label>
            <input id="border-color" type="color" value="#ff3b3b" />
            <label for="border-opacity">透明度</label>
            <div class="border-opacity-control">
              <input id="border-opacity" type="range" min="0" max="100" step="1" value="50" />
              <output id="border-opacity-value" for="border-opacity">50%</output>
            </div>
          </div>
        </section>

        <section class="panel result-panel">
          <p class="section-label">输出结果</p>
          <div id="output-size" class="output-size">— <span>px</span></div>
          <p>仅保留四角，按原始分辨率拼接；导出时自动进行无损 PNG 优化。</p>
          <p id="export-detail" class="export-detail" aria-live="polite"></p>
          <div class="export-name-settings">
            <label class="suffix-toggle" for="suffix-enabled">
              <span>添加文件名尾缀</span>
              <input id="suffix-enabled" type="checkbox" role="switch" checked aria-controls="suffix-field" />
            </label>
            <div id="suffix-field" class="suffix-field">
              <label for="filename-suffix">自定义尾缀</label>
              <input id="filename-suffix" type="text" value="-九宫格裁剪" autocomplete="off" spellcheck="false" aria-describedby="suffix-hint suffix-error" />
              <p id="suffix-hint" class="suffix-hint">包含连接符，添加在 .png 之前；离开输入框时校验。</p>
              <p id="suffix-error" class="field-error" aria-live="polite"></p>
            </div>
            <p class="suffix-hint">关闭后按原文件名导出。添加尾缀时，镜像方向标记仍会保留。</p>
          </div>
        </section>

        <section class="panel cocos-panel">
          <div class="panel-heading compact">
            <div>
              <p class="section-label">Cocos Creator</p>
              <h2>边距值</h2>
            </div>
            <button id="copy-button" class="text-button" type="button" disabled>复制 JSON</button>
          </div>
          <dl class="inset-grid">
            <div><dt>左</dt><dd id="cocos-left">—</dd></div>
            <div><dt>右</dt><dd id="cocos-right">—</dd></div>
            <div><dt>上</dt><dd id="cocos-top">—</dd></div>
            <div><dt>下</dt><dd id="cocos-bottom">—</dd></div>
          </dl>
        </section>
      </aside>
    </section>

    <footer class="app-footer">
      <p class="eyebrow">浏览器本地像素工具</p>
      <h1>NineSlice<span>Cropper</span></h1>
      <p class="subtitle">删除可拉伸的中间区域，完整保留四角像素。</p>
    </footer>
  </main>
`;

const byId = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`找不到页面元素 #${id}`);
  return element as T;
};

const fileInput = byId<HTMLInputElement>('file-input');
const resetButton = byId<HTMLButtonElement>('reset-button');
const exportButton = byId<HTMLButtonElement>('export-button');
const copyButton = byId<HTMLButtonElement>('copy-button');
const status = byId<HTMLParagraphElement>('status');
const sourceTitle = byId<HTMLHeadingElement>('source-title');
const sourceSize = byId<HTMLSpanElement>('source-size');
const dropZone = byId<HTMLDivElement>('drop-zone');
setupEditorResize(byId('editor-card'), byId('editor-resize'));
const emptyState = byId<HTMLDivElement>('empty-state');
const editorStage = byId<HTMLDivElement>('editor-stage');
const editorCanvas = byId<HTMLCanvasElement>('editor-canvas');
const outputCanvas = byId<HTMLCanvasElement>('output-canvas');
const previewEmpty = byId<HTMLDivElement>('preview-empty');
const previewWrap = byId<HTMLDivElement>('preview-wrap');
const previewSize = byId<HTMLSpanElement>('preview-size');
const outputSize = byId<HTMLDivElement>('output-size');
const boundsError = byId<HTMLParagraphElement>('bounds-error');
const exportDetail = byId<HTMLParagraphElement>('export-detail');
const mirrorOptions = [...document.querySelectorAll<HTMLInputElement>('input[name="mirror-mode"]')];
const verticalMirrorOptions = [...document.querySelectorAll<HTMLInputElement>('input[name="vertical-mirror-mode"]')];
const mirrorDetailsButton = byId<HTMLButtonElement>('mirror-details-button');
const mirrorDetails = byId<HTMLDivElement>('mirror-details');
const mirrorHint = byId<HTMLParagraphElement>('mirror-hint');
const mirrorSummary = byId<HTMLParagraphElement>('mirror-summary');
const borderColor = byId<HTMLInputElement>('border-color');
const borderOpacity = byId<HTMLInputElement>('border-opacity');
const borderOpacityValue = byId<HTMLOutputElement>('border-opacity-value');
const suffixEnabled = byId<HTMLInputElement>('suffix-enabled');
const suffixField = byId<HTMLDivElement>('suffix-field');
const suffixInput = byId<HTMLInputElement>('filename-suffix');
const suffixError = byId<HTMLParagraphElement>('suffix-error');
const editorViewport = createImageViewport({
  viewport: dropZone,
  content: editorStage,
  slider: byId<HTMLInputElement>('editor-zoom'),
  value: byId<HTMLOutputElement>('editor-zoom-value'),
  resetButton: byId<HTMLButtonElement>('editor-reset'),
  centeredInFlow: true,
  middleButtonPan: true,
  canInteract: () => !drag,
  onReset: stopGuideDrag,
});
const previewViewport = createImageViewport({
  middleButtonPan: true,
  viewport: previewWrap,
  content: outputCanvas,
  slider: byId<HTMLInputElement>('preview-zoom'),
  value: byId<HTMLOutputElement>('preview-zoom-value'),
  resetButton: byId<HTMLButtonElement>('preview-reset'),
});
const inputs = Object.fromEntries(
  [...document.querySelectorAll<HTMLInputElement>('input[data-key]')].map((input) => [input.dataset.key, input]),
) as Record<BoundKey, HTMLInputElement>;
const guides = Object.fromEntries(
  [...document.querySelectorAll<HTMLElement>('.guide')].map((guide) => [guide.dataset.key, guide]),
) as Record<BoundKey, HTMLElement>;

let loaded: LoadedImage | null = null;
let bounds: SliceBounds | null = null;
let resetBounds: SliceBounds | null = null;
let mirrorMode: MirrorMode = 'none';
let verticalMirrorMode: VerticalMirrorMode = 'none';
let drag: DragState | null = null;
let inputIsValid = true;
let suffixIsValid = true;
let exporting = false;
let loadRequestId = 0;
let exportRequestId = 0;
let exportAbortController: AbortController | null = null;

const workerOptimizer = createWorkerPngOptimizer(() => new Worker(
  new URL('./image/optimizePng.worker.ts', import.meta.url),
  { type: 'module' },
));

function setStatus(message: string, kind: 'normal' | 'error' | 'success' = 'normal'): void {
  status.textContent = message;
  status.dataset.kind = kind;
}

function defaultBounds(size: ImageSize): SliceBounds {
  return {
    left: Math.max(1, Math.floor(size.width / 3)),
    right: Math.min(size.width - 1, Math.ceil((size.width * 2) / 3)),
    top: Math.max(1, Math.floor(size.height / 3)),
    bottom: Math.min(size.height - 1, Math.ceil((size.height * 2) / 3)),
  };
}

function setControlsEnabled(enabled: boolean): void {
  editorViewport.setEnabled(Boolean(loaded));
  previewViewport.setEnabled(enabled);
  for (const input of Object.values(inputs)) input.disabled = !enabled;
  for (const guide of Object.values(guides)) {
    guide.tabIndex = enabled ? 0 : -1;
    guide.classList.toggle('disabled', !enabled);
  }
  resetButton.disabled = !loaded;
  copyButton.disabled = !enabled || !inputIsValid;
  exportButton.disabled = !enabled || !inputIsValid || !suffixIsValid || exporting;
}

function validateSuffix(): boolean {
  const error = suffixEnabled.checked ? validateFileNameSuffix(suffixInput.value) : null;
  suffixIsValid = error === null;
  suffixError.textContent = error ?? '';
  suffixInput.setCustomValidity(error ?? '');
  if (error) suffixInput.setAttribute('aria-invalid', 'true');
  else suffixInput.removeAttribute('aria-invalid');
  setControlsEnabled(Boolean(loaded && bounds));
  return suffixIsValid;
}

const suffixStorageKey = 'nine-slice-cropper.export-suffix.v1';
const borderStorageKey = 'nine-slice-cropper.preview-border.v1';

function updatePreviewBorder(): void {
  const color = borderColor.value;
  const opacity = clampInteger(borderOpacity.valueAsNumber, 0, 100);
  const red = Number.parseInt(color.slice(1, 3), 16);
  const green = Number.parseInt(color.slice(3, 5), 16);
  const blue = Number.parseInt(color.slice(5, 7), 16);
  document.documentElement.style.setProperty('--preview-border-color', `rgba(${red}, ${green}, ${blue}, ${opacity / 100})`);
  borderOpacityValue.value = `${opacity}%`;
  borderOpacity.setAttribute('aria-valuetext', `${opacity}%`);
}

function saveBorderPreferences(): void {
  try {
    localStorage.setItem(borderStorageKey, JSON.stringify({ color: borderColor.value, opacity: borderOpacity.valueAsNumber }));
  } catch {
    // Keep the preview controls usable when browser storage is unavailable.
  }
}

function restoreBorderPreferences(): void {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(borderStorageKey) ?? 'null');
    if (saved && typeof saved === 'object') {
      if ('color' in saved && typeof saved.color === 'string' && /^#[0-9a-f]{6}$/i.test(saved.color)) borderColor.value = saved.color;
      if ('opacity' in saved && typeof saved.opacity === 'number' && Number.isFinite(saved.opacity)) {
        borderOpacity.value = String(clampInteger(saved.opacity, 0, 100));
      }
    }
  } catch {
    // Missing or malformed preferences fall back to the defaults.
  }
  updatePreviewBorder();
}

function saveSuffixPreferences(): void {
  try {
    localStorage.setItem(suffixStorageKey, JSON.stringify({
      enabled: suffixEnabled.checked,
      value: suffixInput.value,
    }));
  } catch {
    // Keep editing usable when browser storage is unavailable or full.
  }
}

function restoreSuffixPreferences(): void {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(suffixStorageKey) ?? 'null');
    if (saved && typeof saved === 'object') {
      if ('enabled' in saved && typeof saved.enabled === 'boolean') suffixEnabled.checked = saved.enabled;
      if ('value' in saved && typeof saved.value === 'string') suffixInput.value = saved.value;
    }
  } catch {
    // Missing, malformed, or inaccessible preferences fall back to the defaults.
  }
  suffixField.hidden = !suffixEnabled.checked;
  suffixInput.disabled = !suffixEnabled.checked;
  validateSuffix();
}

function invalidateExport(): void {
  exportRequestId += 1;
  exportAbortController?.abort();
  exportAbortController = null;
  if (exporting) setStatus('设置已改变，请重新导出。');
  exporting = false;
  exportDetail.textContent = '';
}

function boundRange(key: BoundKey): { minimum: number; maximum: number } {
  if (!loaded || !bounds) return { minimum: 1, maximum: 1 };
  if (mirrorMode !== 'none' && key === 'left') {
    return { minimum: 1, maximum: Math.floor(loaded.size.width / 2) };
  }
  if (mirrorMode !== 'none' && key === 'right') {
    return { minimum: Math.ceil(loaded.size.width / 2), maximum: loaded.size.width - 1 };
  }
  if (verticalMirrorMode !== 'none' && key === 'top') {
    return { minimum: 1, maximum: Math.floor(loaded.size.height / 2) };
  }
  if (verticalMirrorMode !== 'none' && key === 'bottom') {
    return { minimum: Math.ceil(loaded.size.height / 2), maximum: loaded.size.height - 1 };
  }
  return {
    minimum: key === 'right' ? bounds.left : key === 'bottom' ? bounds.top : 1,
    maximum: key === 'left' ? bounds.right : key === 'top' ? bounds.bottom
      : (key === 'right' ? loaded.size.width : loaded.size.height) - 1,
  };
}

function changeBound(key: BoundKey, value: number): void {
  if (!loaded || !bounds) return;
  const { minimum, maximum } = boundRange(key);
  bounds = { ...bounds, [key]: clampInteger(value, minimum, maximum) };
  const linked = key === 'left' || key === 'right' ? mirrorMode !== 'none' : verticalMirrorMode !== 'none';
  if (linked) {
    bounds = symmetricSliceBounds(loaded.size, bounds, key);
  }
  render();
}

function syncInputs(): void {
  if (!bounds) return;
  for (const key of Object.keys(inputs) as BoundKey[]) {
    inputs[key].value = String(bounds[key]);
    inputs[key].removeAttribute('aria-invalid');
  }
  inputIsValid = true;
  boundsError.textContent = '';
}

function updateGuidePositions(): void {
  if (!loaded || !bounds) return;
  guides.left.style.left = `${(bounds.left / loaded.size.width) * 100}%`;
  guides.right.style.left = `${(bounds.right / loaded.size.width) * 100}%`;
  guides.top.style.top = `${(bounds.top / loaded.size.height) * 100}%`;
  guides.bottom.style.top = `${(bounds.bottom / loaded.size.height) * 100}%`;

  for (const key of Object.keys(guides) as BoundKey[]) {
    const guide = guides[key];
    const vertical = key === 'left' || key === 'right';
    guide.setAttribute('aria-valuenow', String(bounds[key]));
    guide.setAttribute('aria-orientation', vertical ? 'horizontal' : 'vertical');
    const { minimum, maximum } = boundRange(key);
    guide.setAttribute('aria-valuemin', String(minimum));
    guide.setAttribute('aria-valuemax', String(maximum));
    inputs[key].min = String(minimum);
    inputs[key].max = String(maximum);
  }
}

function updateDerived(): void {
  if (!loaded || !bounds) return;
  const regions = calculateNineSliceRegions(loaded.size, bounds);
  const label = `${regions.outputSize.width} × ${regions.outputSize.height}`;
  outputSize.innerHTML = `${label} <span>px</span>`;
  previewSize.textContent = `${label} px`;
  byId('cocos-left').textContent = String(bounds.left);
  byId('cocos-right').textContent = String(loaded.size.width - bounds.right);
  byId('cocos-top').textContent = String(bounds.top);
  byId('cocos-bottom').textContent = String(loaded.size.height - bounds.bottom);
  composeNineSlice(hasMirror() ? editorCanvas : loaded.element, loaded.size, bounds, outputCanvas);
  previewEmpty.hidden = true;
  previewWrap.hidden = false;
}

function render(syncFields = true): void {
  if (!loaded || !bounds) return;
  invalidateExport();
  if (syncFields) syncInputs();
  updateGuidePositions();
  updateDerived();
  setControlsEnabled(true);
}

function parseDraftBounds(): SliceBounds | null {
  const draft = {} as SliceBounds;
  for (const key of Object.keys(inputs) as BoundKey[]) {
    const text = inputs[key].value.trim();
    if (!/^-?\d+$/.test(text)) return null;
    const value = Number(text);
    if (!Number.isSafeInteger(value)) return null;
    draft[key] = value;
  }
  return draft;
}

function validateDraft(changedKey: BoundKey): void {
  if (!loaded || !bounds) return;
  const draft = parseDraftBounds();
  try {
    if (!draft) throw new RangeError('请在每个输入框中填写整数源图像素值。');
    if (mirrorMode !== 'none') {
      if (changedKey === 'left' || changedKey === 'right') {
        const inset = changedKey === 'left' ? draft.left : loaded.size.width - draft.right;
        const maximum = Math.floor(loaded.size.width / 2);
        if (inset < 1 || inset > maximum) {
          throw new RangeError(`镜像模式下，左右保留宽度必须在 1 到 ${maximum} 像素之间。`);
        }
        draft.left = inset;
        draft.right = loaded.size.width - inset;
      }
      if (draft.left !== loaded.size.width - draft.right) {
        throw new RangeError('请先修正左右切片线，镜像模式下左右保留宽度必须相同。');
      }
    }
    if (verticalMirrorMode !== 'none') {
      if (changedKey === 'top' || changedKey === 'bottom') {
        const inset = changedKey === 'top' ? draft.top : loaded.size.height - draft.bottom;
        const maximum = Math.floor(loaded.size.height / 2);
        if (inset < 1 || inset > maximum) {
          throw new RangeError(`镜像模式下，上下保留高度必须在 1 到 ${maximum} 像素之间。`);
        }
        draft.top = inset;
        draft.bottom = loaded.size.height - inset;
      }
      if (draft.top !== loaded.size.height - draft.bottom) {
        throw new RangeError('请先修正上下切片线，镜像模式下上下保留高度必须相同。');
      }
    }
    validateSliceBounds(loaded.size, draft);
    bounds = draft;
    inputIsValid = true;
    boundsError.textContent = '';
    for (const input of Object.values(inputs)) input.removeAttribute('aria-invalid');
    if (mirrorMode !== 'none') {
      inputs.left.value = String(bounds.left);
      inputs.right.value = String(bounds.right);
    }
    if (verticalMirrorMode !== 'none') {
      inputs.top.value = String(bounds.top);
      inputs.bottom.value = String(bounds.bottom);
    }
    render(false);
  } catch (error) {
    invalidateExport();
    inputIsValid = false;
    boundsError.textContent = error instanceof Error ? error.message : '切片边界无效。';
    for (const input of Object.values(inputs)) input.setAttribute('aria-invalid', 'true');
    setControlsEnabled(true);
  }
}

function hasMirror(): boolean {
  return mirrorMode !== 'none' || verticalMirrorMode !== 'none';
}

function drawSource(): void {
  const horizontalSide = mirrorMode === 'left' ? '左' : '右';
  const verticalSide = verticalMirrorMode === 'top' ? '上' : '下';
  if (mirrorMode !== 'none' && verticalMirrorMode !== 'none') {
    mirrorSummary.textContent = `四角对称 · 以${horizontalSide}${verticalSide}角为准`;
    mirrorHint.textContent = `保留原图${horizontalSide}${verticalSide}角并镜像到其余三角；左右、上下切片线分别联动，预览和导出同步生效。`;
  } else if (hasMirror()) {
    const horizontal = mirrorMode !== 'none';
    mirrorSummary.textContent = `${horizontal ? '左右' : '上下'}对称 · 以${horizontal ? horizontalSide : verticalSide}为准`;
    mirrorHint.textContent = `保留${horizontal ? horizontalSide : verticalSide}半边并镜像到另一半；${horizontal ? '左右' : '上下'}切片线联动。再启用${horizontal ? '上下' : '左右'}对称即可实现四角对称。`;
  } else {
    mirrorSummary.textContent = '保持原图';
    mirrorHint.textContent = '两个方向可独立选择，同时启用即可四角对称。例如「以左为准」＋「以下为准」保留左下角。';
  }
  mirrorSummary.classList.toggle('is-active', hasMirror());
  if (!loaded) return;
  composeMirror(loaded.element, loaded.size, mirrorMode, verticalMirrorMode, editorCanvas);
}

async function decodePng(file: File): Promise<LoadedImage> {
  const signature = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (signature.length !== pngSignature.length || signature.some((value, index) => value !== pngSignature[index])) {
    throw new Error('请选择有效的 PNG 文件。');
  }
  const objectUrl = URL.createObjectURL(file);
  const element = new Image();
  element.decoding = 'async';
  element.src = objectUrl;
  try {
    await element.decode();
  } catch {
    URL.revokeObjectURL(objectUrl);
    throw new Error('无法读取这个 PNG，文件可能已损坏或尺寸过大。');
  }
  if (!element.naturalWidth || !element.naturalHeight) {
    URL.revokeObjectURL(objectUrl);
    throw new Error('这个 PNG 中没有可读取的像素。');
  }
  return {
    element,
    fileName: file.name,
    objectUrl,
    size: { width: element.naturalWidth, height: element.naturalHeight },
  };
}

async function loadFile(file: File): Promise<void> {
  exportRequestId += 1;
  exportAbortController?.abort();
  exportAbortController = null;
  exporting = false;
  const requestId = ++loadRequestId;
  let next: LoadedImage | null = null;
  setStatus(`正在加载 ${file.name}…`);
  try {
    next = await decodePng(file);
    if (requestId !== loadRequestId) {
      URL.revokeObjectURL(next.objectUrl);
      return;
    }
    // Exercise browser canvas allocation before replacing a valid session.
    // If a very large image cannot be processed, the previous image stays intact.
    const sourceProbe = document.createElement('canvas');
    sourceProbe.width = next.size.width;
    sourceProbe.height = next.size.height;
    const sourceProbeContext = sourceProbe.getContext('2d');
    if (!sourceProbeContext) throw new Error('当前浏览器无法创建 2D 画布。');
    sourceProbeContext.drawImage(next.element, 0, 0);
    let nextBounds: SliceBounds | null = null;
    const inheritsBounds = Boolean(loaded && bounds);
    if (next.size.width >= 2 && next.size.height >= 2) {
      nextBounds = loaded && bounds
        ? scaleSliceBounds(loaded.size, next.size, bounds)
        : defaultBounds(next.size);
      if (mirrorMode !== 'none') nextBounds = symmetricSliceBounds(next.size, nextBounds, mirrorMode);
      if (verticalMirrorMode !== 'none') nextBounds = symmetricSliceBounds(next.size, nextBounds, verticalMirrorMode);
      composeNineSlice(next.element, next.size, nextBounds);
    }
    if (requestId !== loadRequestId) {
      URL.revokeObjectURL(next.objectUrl);
      return;
    }

    const previous = loaded;
    loaded = next;
    editorViewport.reset();
    previewViewport.reset();
    sourceTitle.textContent = next.fileName;
    sourceSize.textContent = `${next.size.width} × ${next.size.height} px`;
    exportDetail.textContent = '';
    emptyState.hidden = true;
    editorStage.hidden = false;
    editorStage.style.setProperty('--image-ratio', String(next.size.width / next.size.height));
    drawSource();

    if (next.size.width < 2 || next.size.height < 2) {
      bounds = null;
      resetBounds = null;
      for (const guide of Object.values(guides)) guide.hidden = true;
      setControlsEnabled(false);
      resetButton.disabled = false;
      outputSize.innerHTML = '无法裁剪';
      previewSize.textContent = '—';
      previewEmpty.hidden = false;
      previewWrap.hidden = true;
      setStatus('图片可以预览，但九宫格裁剪至少需要 2 × 2 像素。', 'error');
    } else {
      for (const guide of Object.values(guides)) guide.hidden = false;
      bounds = nextBounds;
      resetBounds = defaultBounds(next.size);
      render();
      const message = inheritsBounds && previous
        ? previous.size.width === next.size.width && previous.size.height === next.size.height
          ? '已保留上一张图片的切片参数。'
          : '已按宽高比例换算上一张图片的切片参数。'
        : '可以开始调整。';
      setStatus(`${next.fileName} 已加载，${message}`, 'success');
    }

    if (previous) URL.revokeObjectURL(previous.objectUrl);
  } catch (error) {
    if (next && loaded?.objectUrl !== next.objectUrl) URL.revokeObjectURL(next.objectUrl);
    if (requestId === loadRequestId) {
      setStatus(error instanceof Error ? error.message : '无法加载图片。', 'error');
      setControlsEnabled(Boolean(loaded && bounds));
    }
  } finally {
    if (requestId === loadRequestId) fileInput.value = '';
  }
}

function getDraggedValue(event: PointerEvent, key: BoundKey): number {
  if (!loaded || !bounds) return 0;
  const rect = editorCanvas.getBoundingClientRect();
  if (key === 'left' || key === 'right') {
    const raw = displayToSourcePixel(event.clientX, rect.left, rect.width, loaded.size.width);
    const { minimum, maximum } = boundRange(key);
    return clampInteger(raw, minimum, maximum);
  }
  const raw = displayToSourcePixel(event.clientY, rect.top, rect.height, loaded.size.height);
  return key === 'top'
    ? clampInteger(raw, 1, bounds.bottom)
    : clampInteger(raw, bounds.top, loaded.size.height - 1);
}

function stopGuideDrag(): void {
  const previousDrag = drag;
  drag = null;
  if (!previousDrag) return;
  previousDrag.target.classList.remove('active');
  if (previousDrag.target.hasPointerCapture(previousDrag.pointerId)) {
    previousDrag.target.releasePointerCapture(previousDrag.pointerId);
  }
}

window.addEventListener('blur', stopGuideDrag);

for (const key of Object.keys(guides) as BoundKey[]) {
  const guide = guides[key];
  guide.addEventListener('pointerdown', (event) => {
    if (!loaded || !bounds || guide.classList.contains('disabled') || drag || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    guide.setPointerCapture(event.pointerId);
    guide.classList.add('active');
    drag = { key, pointerId: event.pointerId, target: guide };
  });
  guide.addEventListener('pointermove', (event) => {
    if (!drag || drag.pointerId !== event.pointerId || drag.key !== key || !bounds) return;
    if (event.pointerType === 'mouse' && (event.buttons & 1) === 0) {
      stopGuideDrag();
      return;
    }
    changeBound(key, getDraggedValue(event, key));
  });
  const finishDrag = (event: PointerEvent): void => {
    if (!drag || drag.pointerId !== event.pointerId || drag.key !== key) return;
    stopGuideDrag();
  };
  guide.addEventListener('pointerup', finishDrag);
  guide.addEventListener('pointercancel', finishDrag);
  guide.addEventListener('lostpointercapture', finishDrag);
  guide.addEventListener('keydown', (event) => {
    if (!loaded || !bounds) return;
    const vertical = key === 'left' || key === 'right';
    const direction = vertical
      ? event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
      : event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (!direction) return;
    event.preventDefault();
    changeBound(key, bounds[key] + direction);
  });
}

for (const key of Object.keys(inputs) as BoundKey[]) {
  inputs[key].addEventListener('input', () => validateDraft(key));
}

mirrorDetailsButton.addEventListener('click', () => {
  mirrorDetails.hidden = !mirrorDetails.hidden;
  mirrorDetailsButton.setAttribute('aria-expanded', String(!mirrorDetails.hidden));
  mirrorDetailsButton.textContent = mirrorDetails.hidden ? '详细信息' : '收起信息';
});

for (const option of [...mirrorOptions, ...verticalMirrorOptions]) option.addEventListener('change', () => {
  if (!option.checked) return;
  stopGuideDrag();
  if (option.name === 'mirror-mode') {
    mirrorMode = option.value as MirrorMode;
    if (loaded && bounds && mirrorMode !== 'none') bounds = symmetricSliceBounds(loaded.size, bounds, mirrorMode);
  } else {
    verticalMirrorMode = option.value as VerticalMirrorMode;
    if (loaded && bounds && verticalMirrorMode !== 'none') bounds = symmetricSliceBounds(loaded.size, bounds, verticalMirrorMode);
  }
  drawSource();
  if (!loaded) {
    setStatus('镜像模式已选择，上传图片后自动应用。');
    return;
  }
  if (!bounds) {
    setStatus('镜像模式已应用；图片至少需要 2 × 2 像素才能进行九宫格裁剪。');
    return;
  }
  render();
  setStatus(hasMirror()
    ? `已应用${mirrorSummary.textContent}，切片边距已同步。`
    : '已恢复原图像素。', 'success');
});

for (const control of [borderColor, borderOpacity]) control.addEventListener('input', () => {
  updatePreviewBorder();
  saveBorderPreferences();
});

suffixInput.addEventListener('input', () => {
  saveSuffixPreferences();
  // Let users finish typing before validating; blur and export are the checkpoints.
  suffixIsValid = true;
  suffixError.textContent = '';
  suffixInput.removeAttribute('aria-invalid');
  suffixInput.setCustomValidity('');
  invalidateExport();
  setControlsEnabled(Boolean(loaded && bounds));
});
suffixInput.addEventListener('blur', validateSuffix);
suffixEnabled.addEventListener('change', () => {
  saveSuffixPreferences();
  invalidateExport();
  suffixField.hidden = !suffixEnabled.checked;
  suffixInput.disabled = !suffixEnabled.checked;
  validateSuffix();
});

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  if (file) void loadFile(file);
});
document.querySelector<HTMLElement>('label[for="file-input"]')?.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  fileInput.click();
});

for (const eventName of ['dragenter', 'dragover']) {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.add('drag-over');
  });
}
for (const eventName of ['dragleave', 'drop']) {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.remove('drag-over');
  });
}
dropZone.addEventListener('drop', (event) => {
  const files = event.dataTransfer?.files;
  if (!files?.length) return;
  if (files.length !== 1) {
    setStatus('每次只能拖入一个 PNG 文件。', 'error');
    return;
  }
  void loadFile(files[0]);
});
window.addEventListener('dragover', (event) => event.preventDefault());
window.addEventListener('drop', (event) => event.preventDefault());

resetButton.addEventListener('click', () => {
  stopGuideDrag();
  editorViewport.reset();
  previewViewport.reset();
  mirrorMode = 'none';
  verticalMirrorMode = 'none';
  for (const option of mirrorOptions) option.checked = option.value === mirrorMode;
  for (const option of verticalMirrorOptions) option.checked = option.value === verticalMirrorMode;
  drawSource();
  if (!resetBounds) {
    setStatus('镜像设置已重置；这张图片太小，无法进行九宫格裁剪。');
    return;
  }
  bounds = { ...resetBounds };
  render();
  setStatus('切片边界和镜像设置已重置。', 'success');
});

copyButton.addEventListener('click', async () => {
  if (!loaded || !bounds || !inputIsValid) return;
  const insets = {
    left: bounds.left,
    right: loaded.size.width - bounds.right,
    top: bounds.top,
    bottom: loaded.size.height - bounds.bottom,
  };
  try {
    await navigator.clipboard.writeText(JSON.stringify(insets));
    setStatus('Cocos 边距已复制为 JSON。', 'success');
  } catch {
    setStatus(`复制失败，请手动复制这段 JSON：${JSON.stringify(insets)}`, 'error');
  }
});

function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('浏览器无法生成 PNG，请重试。'));
    }, 'image/png');
  });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function friendlyOptimizationReason(reason?: string): string {
  if (!reason) return '优化不可用，已安全回退';
  if (reason.includes('expected magic word') || reason.includes('WebAssembly.instantiate')) {
    return '无损优化组件加载失败，服务器返回了错误的 WASM 资源；已安全使用基础 PNG';
  }
  if (/fetch|network|404/i.test(reason)) {
    return '无损优化资源加载失败；已安全使用基础 PNG';
  }
  return reason;
}

function downloadPng(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

exportButton.addEventListener('click', async () => {
  if (!loaded || !bounds || !inputIsValid || exporting) return;
  if (!validateSuffix()) {
    suffixInput.focus();
    return;
  }

  const taskId = ++exportRequestId;
  const controller = new AbortController();
  exportAbortController?.abort();
  exportAbortController = controller;
  const snapshot = {
    element: hasMirror() ? editorCanvas : loaded.element,
    size: { ...loaded.size },
    bounds: { ...bounds },
    fileName: buildExportFileName(loaded.fileName, suffixEnabled.checked, suffixInput.value, mirrorMode, verticalMirrorMode),
  };

  exporting = true;
  exportDetail.textContent = '';
  setControlsEnabled(true);
  setStatus('正在生成 PNG…');

  try {
    const exportCanvas = composeNineSlice(snapshot.element, snapshot.size, snapshot.bounds);
    const baseline = await canvasToPng(exportCanvas);
    if (taskId !== exportRequestId) return;

    setStatus('正在进行无损 PNG 优化…');
    const result = await optimizePng(baseline, {
      optimizer: workerOptimizer,
      timeoutMs: 30_000,
      signal: controller.signal,
    });
    if (taskId !== exportRequestId) return;

    downloadPng(result.blob, snapshot.fileName);
    if (result.usedOptimized) {
      const saved = result.originalBytes - result.optimizedBytes;
      const percent = Math.round((saved / result.originalBytes) * 100);
      exportDetail.textContent = `优化前 ${formatBytes(result.originalBytes)} → 导出 ${formatBytes(result.optimizedBytes)}，减少 ${percent}%`;
      setStatus(`已无损优化并导出 ${snapshot.fileName}。`, 'success');
    } else if (result.status === 'kept-original') {
      exportDetail.textContent = `导出 ${formatBytes(result.optimizedBytes)}；优化结果未更小，已保留基础 PNG`;
      setStatus(`已导出 ${snapshot.fileName}，当前 PNG 已无需进一步优化。`, 'success');
    } else {
      exportDetail.textContent = `导出 ${formatBytes(result.optimizedBytes)}；${friendlyOptimizationReason(result.reason)}`;
      setStatus(`优化未完成，已导出未优化的无损 PNG。`, 'success');
    }
  } catch (error) {
    if (taskId === exportRequestId) {
      setStatus(error instanceof Error ? error.message : 'PNG 导出失败，请重试。', 'error');
    }
  } finally {
    if (taskId === exportRequestId) {
      exporting = false;
      exportAbortController = null;
      setControlsEnabled(true);
    }
  }
});

window.addEventListener('beforeunload', () => {
  exportAbortController?.abort();
  if (loaded) URL.revokeObjectURL(loaded.objectUrl);
});

restoreSuffixPreferences();
restoreBorderPreferences();
