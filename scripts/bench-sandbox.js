#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repo = path.resolve(__dirname, '..');
const tasksDir = path.join(repo, 'bench', 'tasks');
const runsDir = path.join(path.dirname(repo), 'bench-runs');
const baseCommit = '4128493';

function git(cwd, ...args) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  env.GIT_CONFIG_NOSYSTEM = '1';
  env.GIT_CONFIG_GLOBAL = process.platform === 'win32' ? 'NUL' : '/dev/null';
  const result = spawnSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args], {
    cwd, env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`git ${args[0]} in ${cwd}: ${result.stderr.trim() || result.status}`);
  return result.stdout;
}

function writeJson(file, value) {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}

function absoluteRulePath(folder) {
  const slashPath = folder.replace(/\\/g, '/').replace(/^([A-Z]):/i, (_, drive) => '/' + drive.toLowerCase());
  return '/' + slashPath;
}

// Newest Claude Code CLI the desktop app installed (its folder name carries the version).
function claudeDir() {
  const base = path.join(process.env.LOCALAPPDATA || '', 'Claude-Data');
  let best = null;
  try {
    for (const acct of fs.readdirSync(base)) {
      const cc = path.join(base, acct, 'claude-code');
      if (!fs.existsSync(cc)) continue;
      for (const ver of fs.readdirSync(cc)) for (const build of fs.readdirSync(path.join(cc, ver))) {
        const exe = path.join(cc, ver, build, 'claude.exe');
        if (fs.existsSync(exe) && (!best || fs.statSync(exe).mtimeMs > best.t)) best = { dir: path.dirname(exe), t: fs.statSync(exe).mtimeMs };
      }
    }
  } catch {}
  return best && best.dir;
}

function settingsFor(folder) {
  // Only what could leak answers or plans: bench/ (hidden checks, keys), memory/ and CLAUDE.md. scripts/ stays
  // readable so Mission Control workers can run scripts/codex.js and scripts/agy.js.
  const blocked = [path.join(repo, 'bench'), path.join(repo, 'memory'), path.join(repo, 'CLAUDE.md'), path.join(repo, '.claude'),
    ...['.bench', '.claude', '.git', 'hidden', 'bench/keys'].map(name => path.join(folder, name))];
  for (const sibling of fs.readdirSync(runsDir)) {
    if (sibling !== path.basename(folder)) blocked.push(path.join(runsDir, sibling));
  }
  // Read covers Glob and Grep. Absolute rules also work when loaded through --settings.
  const deny = blocked.map(absoluteRulePath)
    .flatMap(p => ['Read', 'Edit'].flatMap(tool => [`${tool}(${p})`, `${tool}(${p}/**)`]));
  return {
    permissions: {
      defaultMode: 'bypassPermissions',
      allow: ['Bash', 'PowerShell', 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'Agent', 'mcp__mission-control__*'],
      additionalDirectories: ['C:/dev/severance-floor/scripts'],
      deny: [...deny, 'Cd'],
    },
    // the claude CLI on PATH, so a run can execute `claude plugin test .` like a normal chat
    env: claudeDir() ? { PATH: claudeDir() + path.delimiter + (process.env.PATH || '') } : {},
  };
}

function materialize(task, source, folder) {
  if (task.base === 'scratch') {
    fs.cpSync(path.join(source, 'starter'), folder, { recursive: true, force: false, errorOnExist: true });
    return;
  }
  if (task.base !== baseCommit) throw new Error(`Unexpected base for ${task.id}: ${task.base}`);
  const archive = path.join(folder, '.bench-starter.tar');
  git(repo, 'archive', '--format=tar', '--output', archive, baseCommit);
  const excluded = ['memory', '.claude', '.mission-control.json', 'bench', '.bench-starter.tar'];
  // GNU tar treats a colon in the archive argument as a remote host separator.
  // A basename relative to cwd works with both GNU tar and Windows bsdtar.
  const args = [...excluded.flatMap(name => ['--exclude', name]), '-xf', path.basename(archive)];
  const result = spawnSync('tar', args, { cwd: folder, encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`tar in ${folder}: ${result.stderr.trim() || result.status}`);
  fs.unlinkSync(archive);
}

function createSandbox(task, arm, firstRepeat) {
  if (!/^[SML][1-9]\d*$/.test(task.id) || !['A', 'B', 'C'].includes(arm) ||
      !Number.isSafeInteger(firstRepeat) || firstRepeat < 1) {
    throw new Error('Invalid sandbox task, arm, or repeat');
  }
  fs.mkdirSync(runsDir, { recursive: true });
  if (path.relative(runsDir, fs.realpathSync(runsDir)) !== '') {
    throw new Error(`Run root resolves outside its expected location: ${runsDir}`);
  }

  // Reserve a fresh repeat even when a prior run (including a dry run) is still on disk.
  let repeat = firstRepeat;
  let folder;
  let run;
  for (;;) {
    run = `${task.id}-${arm}-r${repeat}`;
    folder = path.join(runsDir, run);
    try {
      fs.mkdirSync(folder);
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (!Number.isSafeInteger(++repeat)) throw new Error(`No repeat number available for ${task.id}-${arm}`);
    }
  }

  try {
    prepareSandbox(task, arm, run, folder);
  } catch (error) {
    // Clean up only the directory reserved by this call, after checking its resolved path.
    if (path.relative(folder, fs.realpathSync(folder)) === '') {
      fs.rmSync(folder, { recursive: true });
    }
    throw error;
  }
  return { run, repeat, folder };
}

function prepareSandbox(task, arm, run, folder) {
  const source = path.join(tasksDir, task.id);
  materialize(task, source, folder);
  git(folder, 'init', '--quiet', '--template=');
  const seed = path.join(source, 'seed.patch');
  if (task.seed || fs.existsSync(seed)) git(folder, 'apply', '--whitespace=nowarn', seed);
  git(folder, 'add', '--all');
  git(folder, '-c', 'user.name=Benchmark', '-c', 'user.email=benchmark@example.invalid',
    'commit', '--quiet', '--allow-empty', '--no-gpg-sign', '-m', 'Benchmark starter');

  const info = path.join(folder, '.git', 'info');
  fs.mkdirSync(info, { recursive: true });
  fs.appendFileSync(path.join(info, 'exclude'), '\n/.claude/\n/.mission-control.json\n/.bench/\n/hidden/\n');

  const claude = path.join(folder, '.claude');
  fs.mkdirSync(claude);
  writeJson(path.join(claude, 'settings.json'), settingsFor(folder));
  const board = `bench-${run}`;
  if (arm !== 'A') {
    // The current plugin consumes board, orchestrate and git. A headless host must also
    // apply codingOrder through setCodingOrder and pass workdir to propose_plan.
    writeJson(path.join(folder, '.mission-control.json'), {
      board, workdir: folder, orchestrate: true,
      autoApprove: true, git: 'leave',
      codingOrder: arm === 'B' ? ['claude'] : ['codex', 'agy', 'claude'],
    });
  }
}

module.exports = { createSandbox, git, repo, tasksDir };
