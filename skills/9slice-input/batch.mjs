import { mkdirSync, mkdtempSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { basename, dirname, join, parse, resolve } from 'node:path';
import { parseArgs } from 'node:util';

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
}

function writeJson(path, value) {
  const temp = path + '.' + randomUUID() + '.tmp';
  writeFileSync(temp, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
  renameSync(temp, path);
}

export function startBatch(args) {
  const { values, positionals } = parseArgs({args, allowPositionals: true, options: {
    'output-dir': {type:'string'}, 'should-check': {type:'string', default:'true'},
  }});
  if (!positionals.length) throw new Error('start 至少需要一张图片的路径');
  if (!['true', 'false'].includes(values['should-check'])) throw new Error('--should-check 支持 true 或 false');
  let directory;
  if (values['output-dir']) {
    directory = resolve(values['output-dir']);
    mkdirSync(dirname(directory), { recursive: true });
    mkdirSync(directory);
  } else {
    directory = mkdtempSync(join(process.cwd(), 'nine-slice-'));
  }
  const items = positionals.map((input, i) => {
    const index = i + 1;
    const dir = join(directory, 'items', String(index).padStart(3, '0'));
    return { index, source: resolve(input), previewDir: join(dir, 'preview'), assetDir: join(dir, 'asset') };
  });
  const batch = { batch: join(directory, 'batch.json'), shouldCheck: values['should-check'] === 'true', items };
  writeJson(batch.batch, batch);
  return batch;
}

function collectResult(item, decision) {
  const row = { index: item.index, source: item.source };
  if (!decision) return { ...row, status: 'failed', reason: '没有收到该图的处理结果' };
  if (decision.status !== 'exported') {
    if (!['skipped', 'failed'].includes(decision.status) || typeof decision.reason !== 'string' || !decision.reason.trim()) {
      return { ...row, status: 'failed', reason: '未收到有效的单图处理状态或具体原因' };
    }
    return { ...row, status: decision.status, reason: decision.reason };
  }
  const stem = parse(basename(item.source)).name;
  const png = join(item.assetDir, stem + '.png');
  const config = join(item.assetDir, stem + '.9slice.json');
  try {
    const file = statSync(png);
    if (!file.isFile() || !file.size || readJson(config).texture.file !== basename(png)) throw new Error();
  } catch {
    return { ...row, status:'failed', reason:'导出的 PNG 或对应的九宫格配置缺失或无效' };
  }
  return { ...row, status: 'exported', png, config };
}

export function finishBatch(args, runPython) {
  const {values} = parseArgs({args, options: {batch:{type:'string'}, outcomes:{type:'string'}}});
  if (!values.batch || !values.outcomes) throw new Error('finish 需要 --batch 和 --outcomes');
  const batch = readJson(values.batch);
  const choices = readJson(values.outcomes);
  if (typeof batch.shouldCheck !== 'boolean' || !Array.isArray(batch.items) || !Array.isArray(choices.items)) {
    throw new Error('批次和处理结果必须包含 items 数组，批次必须指定布尔 shouldCheck');
  }
  const byIndex = new Map();
  for (const choice of choices.items) {
    if (!Number.isInteger(choice.index) || choice.index < 1 || choice.index > batch.items.length || byIndex.has(choice.index)) {
      throw new Error('处理结果包含重复或超出批次范围的序号');
    }
    byIndex.set(choice.index, choice);
  }
  const candidates = batch.items.map(item => collectResult(item, byIndex.get(item.index)));
  const pairs = candidates.filter(item => item.status === 'exported');
  const errors = pairs.length ? runPython('verify', [], JSON.stringify(pairs)) : {};
  const items = candidates.map(item => Object.hasOwn(errors, item.index)
    ? { index: item.index, source: item.source, status: 'failed', reason: '资源校验失败：' + errors[item.index] }
    : item);
  const directory = dirname(resolve(values.batch));
  const exported = items.filter(item => item.status === 'exported');
  let review = {status: batch.shouldCheck ? 'empty' : 'disabled'};
  if (batch.shouldCheck && exported.length) {
    try {
      const run = mkdtempSync(join(directory, 'review-'));
      const manifest = join(run, 'manifest.json');
      writeJson(manifest, { items: exported.map(({index, source, config}) => ({index, source, config})) });
      const images = runPython('check-all', ['--manifest', manifest, '--output-dir', join(run, 'images')]);
      review = { ...images, status: 'prepared', report: join(run, 'report.md') };
    } catch (error) {
      review = {status:'error', reason:error.message};
    }
  }
  const summary = { result: join(directory, 'result.json'), items, review };
  writeJson(summary.result, summary);
  return summary;
}
