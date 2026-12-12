#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { parseArgs } = require('node:util');
const { scan } = require('./scan-usage');
const { createSandbox, git, repo, tasksDir } = require('./bench-sandbox');

const arms = ['A', 'B', 'C'];
const outDir = path.join(repo, 'bench', 'out');
const rawFile = path.join(outDir, 'raw.jsonl');
const maxBuffer = 16 * 1024 * 1024;

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function select(value, available, flag) {
  if (value === undefined) return available;
  const selected = value.split(',').map(item => item.trim().toUpperCase());
  if (selected.some(item => !available.includes(item))) {
    throw new Error(`--${flag} expects a comma-separated list from ${available.join(', ')}`);
  }
  return [...new Set(selected)];
}

function loadTasks(taskSelection) {
  const available = fs.readdirSync(tasksDir, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && /^[SML][1-9]\d*$/.test(entry.name))
    .map(entry => entry.name)
    .sort((a, b) => 'SML'.indexOf(a[0]) - 'SML'.indexOf(b[0]) || Number(a.slice(1)) - Number(b.slice(1)));
  return select(taskSelection, available, 'tasks').map(id => {
    const task = readJson(path.join(tasksDir, id, 'task.json'));
    if (task.id !== id || task.size !== id[0] || !['absolute', 'relative'].includes(task.kind) ||
        typeof task.prompt !== 'string' || !task.prompt.trim()) {
      throw new Error(`Invalid task metadata for ${id}`);
    }
    return task;
  });
}

function status(cwd, ...paths) {
  return git(cwd, 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--', ...paths);
}

function dryMetrics(task, arm, repeat) {
  const weight = { S: 1, M: 3, L: 8 }[task.size];
  const armIndex = arms.indexOf(arm);
  const sample = Number(task.id.slice(1)) + armIndex + repeat;
  const wallMs = weight * 60_000 + sample * 1_000;
  return {
    status: 'dry-run', pass: sample % 5 !== 0, wallMs, minutes: wallMs / 60_000,
    tokens: weight * 1_000 + sample * 100, usd: (weight * 20 + sample) / 1_000,
    reworks: arm === 'A' ? 0 : sample % 2,
  };
}

function runSolo(task, folder, logs, keep, row) {
  const configDir = path.join(logs, 'claude');
  const tools = 'Read,Edit,Write,Glob,Grep,WebSearch,WebFetch';
  // Restricted mode confines the built-in file tools and skips installed plugins.
  // Native Windows has no Claude shell sandbox, so this invocation omits shell tools.
  const args = ['-p', '--restricted', '--strict-mcp-config', '--settings', '.claude/settings.json',
    '--output-format', 'json', '--permission-mode', 'dontAsk', '--tools', tools, '--allowedTools', tools];
  const start = performance.now();
  // On Windows this also accepts the npm .cmd shim. Every shell argument is fixed.
  const child = spawnSync('claude', args, {
    cwd: folder, input: task.prompt + '\n', encoding: 'utf8', maxBuffer,
    shell: process.platform === 'win32',
    env: { ...process.env, CLAUDE_CONFIG_DIR: configDir, CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1' },
  });
  row.wallMs = Math.round(performance.now() - start);
  row.minutes = row.wallMs / 60_000;
  if (keep && child.stdout) fs.writeFileSync(path.join(logs, 'result.json'), child.stdout);
  if (child.stderr) fs.writeFileSync(path.join(logs, 'claude.stderr.log'), child.stderr);
  const usageRows = scan(path.join(configDir, 'projects'));
  if (usageRows.length) row.tokens = usageRows.reduce((total, entry) => total + entry.tokens, 0);

  let result;
  try {
    result = JSON.parse(child.stdout);
  } catch {
    // A startup error can occur before Claude emits a result record.
  }
  if (row.tokens === null && result?.usage) {
    const { input_tokens = 0, output_tokens = 0, cache_read_input_tokens = 0,
      cache_creation_input_tokens = 0 } = result.usage;
    row.tokens = input_tokens + output_tokens + cache_read_input_tokens + cache_creation_input_tokens;
  }
  if (Number.isFinite(result?.total_cost_usd)) row.usd = result.total_cost_usd;
  if (child.error) throw child.error;
  if (child.status !== 0 || result?.is_error || typeof result?.result !== 'string') {
    throw new Error(`Claude did not return a successful result (exit ${child.status ?? child.signal}): ` +
      (result?.result || child.stderr?.trim() || 'missing final JSON result'));
  }
  fs.writeFileSync(path.join(logs, 'answer.txt'), result.result);
  return result.result;
}

function checkFacts(file, folder, answer, changes) {
  const spec = readJson(file);
  let content = answer;
  if (spec.output) {
    const output = path.resolve(folder, spec.output);
    if (!fs.existsSync(output)) return [`Missing ${spec.output}`];
    const resolved = fs.realpathSync(output);
    const relative = path.relative(folder, resolved);
    if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative) ||
        !fs.statSync(resolved).isFile()) return [`Invalid output path ${spec.output}`];
    content = fs.readFileSync(resolved, 'utf8');
  }

  const lower = content.toLowerCase();
  const failures = [];
  for (const fact of [...spec.facts, ...(spec.files || [])]) {
    if (fact.required === false) continue;
    const match = fact.accepted
      ? fact.accepted.some(pattern => new RegExp(pattern, 'i').test(content))
      : fact.accept.some(phrase => lower.includes(phrase.toLowerCase()));
    if (!match) failures.push(`Missing fact ${fact.id}`);
  }

  if (spec.urls?.required) {
    const rule = spec.urls;
    const urls = [...new Set((content.match(/https?:\/\/[^\s<>"'\x60)\]]+/gi) || [])
      .map(url => url.replace(/[.,;:!?]+$/, '')))];
    const pattern = new RegExp(rule.pattern, 'i');
    if (urls.length < (rule.min_count ?? 1) || urls.some(url => !url.startsWith('https://') || !pattern.test(url))) {
      failures.push('Missing or malformed source URLs');
    } else if (rule.must_include_one_of && !urls.some(url => {
      const parsed = new URL(url);
      const host = parsed.hostname.replace(/^www\./i, '');
      const target = (host + parsed.pathname).toLowerCase().replace(/\/$/, '');
      return rule.must_include_one_of.some(source => target === source || target.startsWith(source + '/'));
    })) {
      failures.push('Missing required source URL');
    }
  }
  if (spec.files && changes.some(change => !change.startsWith('?? ') && change.slice(3) !== spec.output)) {
    failures.push(`Tracked files changed outside ${spec.output}`);
  }
  return failures;
}

const extraChecks = new Map([
  ['claude plugin test .', ['claude', 'plugin', 'test', '.']],
  ['claude plugin validate .', ['claude', 'plugin', 'validate', '.']],
  ['npx -y -p typescript tsc -p . --noEmit --noUnusedLocals',
    ['npx', '-y', '-p', 'typescript', 'tsc', '-p', '.', '--noEmit', '--noUnusedLocals']],
]);

function runCheck(command, args, cwd, shell = false) {
  const child = spawnSync(command, args, { cwd, shell, encoding: 'utf8', maxBuffer, timeout: 30 * 60_000 });
  if (child.error) throw child.error;
  return {
    pass: child.status === 0,
    output: [child.stdout, child.stderr, `Exit: ${child.status ?? child.signal}`].filter(Boolean).join('\n'),
  };
}

function grade(task, folder, logs, answer) {
  const changes = status(folder, '.').split('\0').filter(Boolean);
  fs.writeFileSync(path.join(logs, 'changes.json'), JSON.stringify(changes, null, 2) + '\n');
  const hidden = path.join(folder, 'hidden');
  fs.mkdirSync(hidden);
  fs.cpSync(path.join(tasksDir, task.id, 'hidden'), hidden, { recursive: true, force: false, errorOnExist: true });
  const check = path.join(hidden, 'check.js');
  const facts = path.join(hidden, 'facts.json');
  let primary;
  if (fs.existsSync(check)) {
    primary = runCheck(process.execPath, [check, folder], folder);
  } else if (fs.existsSync(facts)) {
    const failures = checkFacts(facts, folder, answer, changes);
    primary = { pass: failures.length === 0, output: failures.join('\n') || 'All facts passed' };
  } else {
    throw new Error(`No hidden check for ${task.id}`);
  }
  const results = [{ name: 'Hidden check', ...primary }];
  for (const name of task.alsoRun || []) {
    if (!extraChecks.has(name)) throw new Error(`Unknown extra check: ${name}`);
    const [command, ...args] = extraChecks.get(name);
    results.push({ name, ...runCheck(command, args, folder, process.platform === 'win32') });
  }
  fs.writeFileSync(path.join(logs, 'checks.json'), JSON.stringify(results, null, 2) + '\n');
  return results.every(result => result.pass);
}

function main() {
  const { values } = parseArgs({
    options: {
      tasks: { type: 'string' }, arms: { type: 'string' }, repeats: { type: 'string', default: '1' },
      'dry-run': { type: 'boolean' }, keep: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log('Usage: node scripts/bench.js [--tasks S1,S2] [--arms A,B,C] [--repeats 1] [--dry-run] [--keep]');
    console.log('Run folders are retained. --keep also saves the raw Claude CLI result for live runs.');
    return;
  }

  if (path.relative(repo, fs.realpathSync(process.cwd())) !== '') throw new Error(`Run this script from ${repo}`);
  const repeats = Number(values.repeats);
  if (!/^\d+$/.test(values.repeats) || !Number.isSafeInteger(repeats) || repeats < 1) {
    throw new Error('--repeats must be a positive integer');
  }
  const selectedArms = select(values.arms, arms, 'arms');
  const dry = values['dry-run'];
  // /mc-ship calls ship_start, waits for a direction from the user or Office,
  // then calls propose_plan. The engine callbacks in hooks/register.tsx resume
  // the lead for worker reviews and completion. This checkout exposes no CLI
  // that drives those turns headlessly, so stop before starting any run.
  if (!dry && selectedArms.some(arm => arm !== 'A')) {
    throw new Error('Arms B/C require an interactive Mission Control session for /mc-ship. ' +
      'This checkout has no headless goal entry point. Use --dry-run or select --arms A.');
  }
  const tasks = loadTasks(values.tasks);
  if (!tasks.length) throw new Error('No benchmark tasks found');

  const repoStatus = () => status(repo, '.', ':(exclude)bench/out');
  const before = repoStatus();
  let count = 0;
  try {
    fs.mkdirSync(outDir, { recursive: true });
    const existingOutput = fs.lstatSync(rawFile, { throwIfNoEntry: false });
    if (path.relative(outDir, fs.realpathSync(outDir)) !== '' ||
        (existingOutput && !existingOutput.isFile())) {
      throw new Error(`Expected a local output directory and JSONL file at ${rawFile}`);
    }
    for (const task of tasks) {
      for (const arm of selectedArms) {
        let nextRepeat = 1;
        for (let i = 0; i < repeats; i++) {
          const sandbox = createSandbox(task, arm, nextRepeat);
          nextRepeat = sandbox.repeat + 1;
          const row = {
            ...sandbox, task: task.id, size: task.size, kind: task.kind, arm,
            status: 'error', pass: false, wallMs: null, minutes: null, tokens: null, usd: null, reworks: 0,
          };
          if (dry) {
            Object.assign(row, dryMetrics(task, arm, sandbox.repeat));
          } else {
            const logs = path.join(sandbox.folder, '.bench');
            try {
              fs.mkdirSync(logs);
              const answer = runSolo(task, sandbox.folder, logs, values.keep, row);
              row.pass = grade(task, sandbox.folder, logs, answer);
              row.status = row.pass ? 'passed' : 'failed';
            } catch (error) {
              row.error = error.message;
              console.error(`${row.run}: ${row.error}`);
              process.exitCode = 1;
            }
          }
          fs.appendFileSync(rawFile, JSON.stringify(row) + '\n');
          count++;
        }
      }
    }
  } finally {
    if (repoStatus() !== before) throw new Error('Source repository Git status changed outside bench/out');
  }
  console.log(`Appended ${count} ${dry ? 'dry-run ' : ''}rows to ${rawFile}`);
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
