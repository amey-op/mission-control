#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const fileTools = ['Read', 'Edit', 'Write', 'NotebookEdit'];
const searchTools = ['Glob', 'Grep'];
const shellTools = ['Bash', 'PowerShell'];
const guardedTools = [...fileTools, ...searchTools, ...shellTools];
const repo = path.resolve(__dirname, '..');
const windows = process.platform === 'win32';

function resolveTarget(cwd, target) {
  if (windows) {
    target = target.replace(/\\/g, '/')
      .replace(/^\/\/(?:\?|\.)\/(?=[a-z]:\/)/i, '')
      .replace(/^\/(?:mnt\/)?([a-z])(?=\/|$)/i, '$1:/');
  }
  const resolved = path.resolve(cwd, target);
  return windows ? resolved.replace(/\\/g, '/').toLowerCase() : resolved;
}

function containsPath(folder, target) {
  return target === folder || target.startsWith(`${folder}/`);
}

function mentionsBlockedPath(call, folder) {
  const { tool_name: tool, tool_input: input = {}, cwd = folder } = call;
  const run = resolveTarget(folder, folder);
  const runs = resolveTarget(run, '..');
  const blocked = [
    ...['bench', 'memory', 'CLAUDE.md', '.claude'].map(name => resolveTarget(repo, name)),
    ...['hidden', '.bench'].map(name => resolveTarget(run, name)),
  ];
  const isBlocked = (base, target) => {
    if (typeof target !== 'string' || !target) return false;
    const resolved = resolveTarget(base, target);
    return blocked.some(entry => containsPath(entry, resolved)) ||
      (resolved.startsWith(`${runs}/`) && !containsPath(run, resolved));
  };

  if (fileTools.includes(tool)) {
    return isBlocked(cwd, input.file_path ?? input.notebook_path);
  }
  if (searchTools.includes(tool)) {
    const base = resolveTarget(cwd, input.path || '.');
    return isBlocked(cwd, base) || isBlocked(base, tool === 'Glob' ? input.pattern : input.glob);
  }
  if (shellTools.includes(tool)) {
    const words = input.command?.match(/[^\s"'`=;|&<>(){},]+/g) ?? [];
    return words.some(word => isBlocked(cwd, word.replace(/^-[\w-]+:/, '')));
  }
  return false;
}

if (require.main === module) {
  let reason;
  try {
    const call = JSON.parse(fs.readFileSync(0, 'utf8'));
    if (mentionsBlockedPath(call, process.argv[2])) reason = 'Benchmark guard blocked a protected path.';
  } catch {
    reason = 'Benchmark guard could not check the tool call.';
  }
  if (reason) {
    console.log(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    }));
  }
}

module.exports = { guardedTools };
