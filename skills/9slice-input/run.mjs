import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startBatch, finishBatch } from './batch.mjs';

const root = resolve(dirname(realpathSync(fileURLToPath(import.meta.url))), '../..');
const scripts = join(root, 'scripts');
const windows = process.platform === 'win32';
const managed = join(homedir(), '.cache', 'codex-runtimes', 'codex-primary-runtime',
  'dependencies', 'python', windows ? 'python.exe' : 'bin/python3');

function runPython(command, args, input) {
  const candidates = process.env.NINESLICE_PYTHON ? [[process.env.NINESLICE_PYTHON]] : [
    [join(root, '.venv', windows ? 'Scripts/python.exe' : 'bin/python')],
    ['python3'], ['python'], ...(windows ? [['py', '-3']] : []), [managed],
  ];
  const env = { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' };
  const imports = command === 'check-all' ? 'import PIL, numpy' : 'import PIL';
  for (const [exe, ...prefix] of candidates) {
    const probe = spawnSync(exe, [...prefix, '-c', 'import sys; assert sys.version_info >= (3, 10); ' + imports],
      { env, windowsHide: true, stdio: 'ignore' });
    if (probe.status !== 0) continue;
    const script = { 'check-all': ['check_all.py'], verify: ['asset_pair.py'] }[command] ?? ['nine_slice.py', command];
    const result = spawnSync(exe, [...prefix, join(scripts, script[0]), ...script.slice(1), ...args],
      { env, encoding: 'utf8', input, windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(result.stderr.trim() || result.stdout.trim() || 'Python 工具执行失败');
    return JSON.parse(result.stdout);
  }
  throw new Error('需要 Python 3.10+ 和 Pillow，整批检查另需 numpy。可设置 NINESLICE_PYTHON 指向已安装依赖的解释器。');
}

const [command, ...args] = process.argv.slice(2);
try {
  let result;
  if (command === 'start') result = startBatch(args);
  else if (command === 'finish') result = finishBatch(args, runPython);
  else if (['preview', 'export', 'check-all'].includes(command)) result = runPython(command, args);
  else throw new Error('可用命令：start、preview、export、finish、check-all。见同目录 SKILL.md。');
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
