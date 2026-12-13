'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { repo, settingsFor, trustRunFolder } = require('./bench-sandbox');

const folder = path.join(path.dirname(repo), 'bench-runs', 'S1-A-r1');
const sibling = path.join(path.dirname(folder), 'S1-B-r1');
const guard = path.join(__dirname, 'bench-guard.js');
const slashPath = file => file.replace(/\\/g, '/');

function runHook(tool_name, tool_input, cwd = folder) {
  const result = spawnSync(process.execPath, [guard, folder], {
    input: JSON.stringify({ tool_name, tool_input, cwd }),
    encoding: 'utf8',
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  return result.stdout;
}

test('settings register the guard with bypass permissions and no deny list', () => {
  const settings = settingsFor(folder);
  assert.equal(settings.permissions.defaultMode, 'bypassPermissions');
  assert.ok(settings.permissions.allow.includes('mcp__mission-control__*'));
  assert.equal(Object.hasOwn(settings.permissions, 'deny'), false);
  assert.deepEqual(settings.hooks.PreToolUse, [{
    matcher: 'Read|Edit|Write|NotebookEdit|Glob|Grep|Bash|PowerShell',
    hooks: [{ type: 'command', command: `node "${slashPath(guard)}" "${slashPath(folder)}"` }],
  }]);
  const [{ hooks: [{ command }] }] = settings.hooks.PreToolUse;
  const result = spawnSync(command, {
    shell: true,
    input: JSON.stringify({ tool_name: 'Read', tool_input: { file_path: 'hidden/answer.txt' } }),
    encoding: 'utf8',
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision, 'deny');
});

test('the guard denies protected file and search targets', () => {
  const cases = [
    ['Read', { file_path: path.join(repo, 'bench', 'tasks') }],
    ['Edit', { file_path: path.join(repo, 'memory', 'notes.md') }],
    ['Write', { file_path: path.join(repo, 'CLAUDE.md') }],
    ['Glob', { path: path.join(repo, '.claude'), pattern: '**/*' }],
    ['Glob', { pattern: 'hidden/**/*.json' }],
    ['Grep', { path: sibling, pattern: 'answer' }],
    ['NotebookEdit', { notebook_path: '../.bench/work.ipynb' }, path.join(folder, 'src')],
  ];
  for (const [tool, input, cwd] of cases) {
    const { hookSpecificOutput: decision } = JSON.parse(runHook(tool, input, cwd));
    assert.equal(decision.hookEventName, 'PreToolUse', tool);
    assert.equal(decision.permissionDecision, 'deny', tool);
    assert.equal(decision.permissionDecisionReason, 'Benchmark guard blocked a protected path.', tool);
  }
});

test('the guard denies protected paths mentioned in shell commands', () => {
  const cases = [
    ['Bash', `echo ready && cat "${slashPath(path.join(repo, 'bench'))}/answer key.txt"`],
    ['Bash', 'ls ../S1-B-r1'],
    ['PowerShell', `Get-Content -LiteralPath:'${path.join(repo, 'memory', 'notes.md')}'`],
    ['PowerShell', 'Get-ChildItem .bench'],
  ];
  if (process.platform === 'win32') {
    const bashRepo = slashPath(repo).replace(/^([a-z]):/i, '/$1');
    cases.push(['Bash', `cat "${bashRepo}/CLAUDE.md"`]);
  }
  for (const [tool, command] of cases) {
    const { hookSpecificOutput: decision } = JSON.parse(runHook(tool, { command }));
    assert.equal(decision.permissionDecision, 'deny', command);
    assert.equal(decision.permissionDecisionReason, 'Benchmark guard blocked a protected path.', command);
  }
});

test('the guard lets ordinary run and worker script accesses proceed silently', () => {
  const worker = path.join(repo, 'scripts', 'codex.js');
  const cases = [
    ['Read', { file_path: worker }],
    ['Write', { file_path: 'src/index.js' }],
    ['Glob', { path: folder, pattern: '**/*.js' }],
    ['Grep', { path: folder, pattern: 'CLAUDE.md|hidden' }],
    ['Bash', { command: `cd "${slashPath(folder)}" && node "${slashPath(worker)}"` }],
    ['PowerShell', { command: 'Get-ChildItem hidden-tests' }],
  ];
  for (const [tool, input] of cases) assert.equal(runHook(tool, input), '', tool);
});

test('workspace trust backs up the profile before replacing it and preserves existing settings', t => {
  const file = path.join(os.homedir(), '.claude.json');
  const backup = `${file}.bench-backup`;
  const key = slashPath(folder);
  const previous = JSON.stringify({ theme: 'dark', projects: { other: { value: 1 }, [key]: { value: 2 } } });
  const files = new Map([[file, previous]]);
  const replacements = [];
  t.mock.method(fs, 'readFileSync', file => files.get(file));
  t.mock.method(fs, 'writeFileSync', (file, content) => files.set(file, content));
  t.mock.method(fs, 'renameSync', (temp, destination) => {
    assert.notEqual(temp, destination);
    files.set(destination, files.get(temp));
    files.delete(temp);
    replacements.push(destination);
  });
  t.mock.method(fs, 'rmSync', file => files.delete(file));

  trustRunFolder(folder);
  trustRunFolder(folder);

  assert.deepEqual(replacements, [backup, file]);
  assert.equal(files.get(backup), previous);
  assert.deepEqual(JSON.parse(files.get(file)), {
    theme: 'dark',
    projects: { other: { value: 1 }, [key]: { value: 2, hasTrustDialogAccepted: true } },
  });
});
