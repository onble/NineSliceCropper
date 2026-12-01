import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const cli = fileURLToPath(new URL('../skills/9slice-input/run.mjs', import.meta.url));
function run(...args) {
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('two files with the same name keep their input order, even on mixed outcomes', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'slice-agent-'));
  t.after(() => rmSync(root, { recursive: true }));
  const sources = [join(root, 'a', 'panel.png'), join(root, 'b', 'panel.png')];
  const batch = run('start', '--output-dir', join(root, 'out'), '--should-check', 'false', '--', ...sources);
  assert.equal(batch.shouldCheck, false);
  assert.deepEqual(batch.items.map(item => item.index), [1, 2]);
  assert.notEqual(batch.items[0].assetDir, batch.items[1].assetDir);
  const decisions = join(root, 'choices.json');
  writeFileSync(decisions, JSON.stringify({items: [
    {index: 2, status: 'failed', reason: 'cannot read attachment'},
    {index: 1, status: 'skipped', reason: 'lettering crosses center'}
  ]}));
  const result = run('finish', '--batch', batch.batch, '--outcomes', decisions);
  assert.deepEqual(result.items.map(item => item.status), ['skipped', 'failed']);
  assert.deepEqual(result.review, {status:'disabled'});
  assert.deepEqual(JSON.parse(readFileSync(result.result, 'utf8')).items, result.items);
});

test('check defaults on, and a missing worker or its missing files never count as exported', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'slice-default-'));
  t.after(() => rmSync(root, { recursive: true }));
  const batch = run('start', '--output-dir', join(root, 'out'), '--', join(root, 'a.png'), join(root, 'b.png'));
  assert.equal(batch.shouldCheck, true);
  mkdirSync(batch.items[0].assetDir, { recursive: true });
  const decisions = join(root, 'choices.json');
  writeFileSync(decisions, JSON.stringify({items: [{index: 1, status: 'exported'}]}));
  const result = run('finish', '--batch', batch.batch, '--outcomes', decisions);
  assert.deepEqual(result.items.map(item => item.status), ['failed', 'failed']);
  assert.equal(result.review.status, 'empty');
});

test('a corrupt pair and a malformed worker result are isolated when review is off', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'slice-corrupt-'));
  t.after(() => rmSync(root, { recursive: true }));
  const batch = run('start', '--output-dir', join(root, 'out'), '--should-check', 'false', '--',
    join(root, 'a.png'), join(root, 'b.png'), join(root, 'c.png'));
  mkdirSync(batch.items[0].assetDir, { recursive: true });
  writeFileSync(join(batch.items[0].assetDir, 'a.png'), '');
  writeFileSync(join(batch.items[0].assetDir, 'a.9slice.json'), '{"texture":{"file":"a.png"}}');
  const decisions = join(root, 'choices.json');
  writeFileSync(decisions, JSON.stringify({items: [
    {index: 1, status: 'exported'}, {index: 2, status: 'failed'}, {index: 3, status: 'skipped', reason:'center text'}
  ]}));
  const result = run('finish', '--batch', batch.batch, '--outcomes', decisions);
  assert.deepEqual(result.items.map(item => item.status), ['failed','failed','skipped']);
});
