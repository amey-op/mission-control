#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { parseArgs } = require('node:util');
const { createSandbox, repo, tasksDir } = require('./bench-sandbox');
const { entries, newestTranscript, summarizeTranscript, externalWorkers, readJson, grade } = require('./bench-metrics');

const arms = ['A', 'B', 'C'];
const taskPattern = /^[SML][1-9]\d*$/;
const runPattern = /^([SML][1-9]\d*)-([ABC])-r([1-9]\d*)$/;
const activeMs = 2 * 60_000;

function localDirectory(folder) {
  if (path.relative(folder, fs.realpathSync(folder)) !== '' || !fs.statSync(folder).isDirectory()) {
    throw new Error(`Expected a local directory at ${folder}`);
  }
}

function writeFile(file, contents) {
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temp, contents, { flag: 'wx' });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function writeJson(file, value) {
  writeFile(file, JSON.stringify(value, null, 2) + '\n');
}

function withLock(runsDir, action) {
  fs.mkdirSync(runsDir, { recursive: true });
  localDirectory(runsDir);
  const lock = path.join(runsDir, '.lock');
  let fd;
  try {
    fd = fs.openSync(lock, 'wx');
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error(`Another bench-task is running (${lock})`);
    throw error;
  }
  try {
    fs.writeFileSync(fd, `${process.pid}\n`);
    return action();
  } finally {
    fs.closeSync(fd);
    fs.unlinkSync(lock);
  }
}

function runInfo(runsDir, run) {
  const match = runPattern.exec(run);
  if (!match || !Number.isSafeInteger(Number(match[3]))) throw new Error(`Invalid run: ${run}`);
  const [, task, arm, repeat] = match;
  const folder = path.join(runsDir, run);
  const logs = path.join(folder, '.bench');
  localDirectory(folder);
  if (fs.lstatSync(logs, { throwIfNoEntry: false })) localDirectory(logs);
  return { run, folder, task, arm, repeat: Number(repeat), logs,
    launch: readJson(path.join(logs, 'launch.json'), null) };
}

function listRuns(runsDir) {
  return entries(runsDir).filter(entry => entry.isDirectory() && runPattern.test(entry.name))
    .map(entry => runInfo(runsDir, entry.name));
}

function loadTask(directory, id) {
  if (!taskPattern.test(id)) throw new Error(`Invalid task: ${id}`);
  const task = readJson(path.join(directory, id, 'task.json'));
  if (task.id !== id || typeof task.prompt !== 'string' || !task.prompt.trim()) {
    throw new Error(`Invalid task metadata for ${id}`);
  }
  return task;
}

function loadStages(directory, id) {
  const stages = readJson(path.join(directory, id, 'stages.json'), null);
  if (stages === null) return null;
  return Object.fromEntries(['perModule', 'batched'].map(key => {
    if (!Array.isArray(stages[key]) || !stages[key].length) throw new Error(`Missing ${key} stages for ${id}`);
    const plan = stages[key].map((entry, index) => {
      const { stage = index + 1, modules: rawModules, prompt } = entry ?? {};
      const modules = Array.isArray(rawModules) ? rawModules.map(m => typeof m === 'number' ? String(m) : m) : rawModules;
      if (!(Number.isSafeInteger(stage) && stage > 0) && !(typeof stage === 'string' && stage.trim())) {
        throw new Error(`Invalid ${key} stage number or name for ${id}`);
      }
      if (!Array.isArray(modules) || !modules.length || modules.some(module =>
        typeof module !== 'string' || !module.trim() || module.includes(',')) ||
          typeof prompt !== 'string' || !prompt.trim()) {
        throw new Error(`Invalid ${key} stage ${stage} for ${id}`);
      }
      return { stage, modules, prompt };
    });
    if (new Set(plan.map(entry => entry.stage)).size !== plan.length) {
      throw new Error(`Duplicate ${key} stage for ${id}`);
    }
    return [key, plan];
  }));
}

function rawRows(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return new Map();
  if (!stat.isFile()) throw new Error(`Expected a local JSONL file at ${file}`);
  return new Map(fs.readFileSync(file, 'utf8').split('\n').filter(line => line.trim()).map(line => {
    const row = JSON.parse(line);
    return [row.run, row];
  }));
}

function prepareRuns(config, task, stages, repeat, model) {
  const existing = listRuns(config.runsDir);
  const scored = rawRows(config.rawFile);
  const pending = existing.find(run => run.launch && (!scored.has(run.run) || scored.get(run.run).stagesComplete === false));
  // App sessions outlive the launcher. Keep the current task reserved until all its runs are scored.
  if (pending) throw new Error(`Benchmark task ${pending.task} is still active (${pending.run} is unscored)`);
  const used = new Set(existing.filter(run => run.task === task.id).map(run => run.repeat));
  while (used.has(repeat)) {
    if (!Number.isSafeInteger(++repeat)) throw new Error(`No repeat number available for ${task.id}`);
  }
  const sandboxes = arms.map(arm => ({ ...config.createSandbox(task, arm, repeat), arm }));
  const startedAt = new Date().toISOString();
  const manifests = [];
  try {
    for (const { folder, arm } of sandboxes) {
      const logs = path.join(folder, '.bench');
      fs.mkdirSync(logs);
      const prompt = task.prompt.trimEnd() + '\n';
      fs.writeFileSync(path.join(logs, 'prompt.md'), prompt, { flag: 'wx' });
      if (stages) writeJson(path.join(logs, 'stages.json'), arm === 'A' ? stages.perModule : stages.batched);
      const target = path.join(logs, 'launch.json');
      writeJson(target, { folder, prompt, arm, model, startedAt });
      manifests.push(target);
    }
  } catch (error) {
    for (const file of manifests) fs.unlinkSync(file);
    throw error;
  }
  return sandboxes.map(sandbox => sandbox.folder);
}

function updateStage(run, done) {
  const plan = readJson(path.join(run.logs, 'stages.json'), null);
  if (!plan) throw new Error(`No stage plan for ${run.run}`);
  const file = path.join(run.logs, 'stages-log.json');
  const log = readJson(file, []);
  const current = log.at(-1);
  const now = new Date().toISOString();
  if (done) {
    if (!current || current.endedAt) throw new Error(`No open stage for ${run.run}`);
    current.endedAt = now;
    writeJson(file, log);
    return current;
  }
  if (current && !current.endedAt) throw new Error(`Stage ${current.stage} is still open for ${run.run}`);
  const next = plan[log.length];
  if (!next) throw new Error(`All stages are done for ${run.run}`);
  log.push({ stage: next.stage, modules: next.modules, startedAt: now });
  writeJson(file, log);
  return next.prompt;
}

function collect(config, run, required) {
  const transcript = newestTranscript(config.projectsDir, run.folder);
  if (!transcript) {
    if (required) throw new Error(`No transcript for ${run.run}`);
    return { metrics: null, answer: '' };
  }
  const plan = readJson(path.join(run.logs, 'stages.json'), null);
  const stages = plan ? readJson(path.join(run.logs, 'stages-log.json'), []) : undefined;
  const workers = stages ? {} : externalWorkers(run.folder, run.launch?.startedAt, config.workerLogs);
  const result = summarizeTranscript(transcript, run.launch?.model, workers, stages,
    windows => externalWorkers(run.folder, run.launch?.startedAt, config.workerLogs, windows));
  fs.mkdirSync(run.logs, { recursive: true });
  writeJson(path.join(run.logs, 'metrics.json'), result.metrics);
  return result;
}

function score(config, run) {
  rawRows(config.rawFile);
  const task = loadTask(config.tasksDir, run.task);
  const plan = readJson(path.join(run.logs, 'stages.json'), null);
  const done = plan ? readJson(path.join(run.logs, 'stages-log.json'), []).filter(stage => stage.endedAt) : [];
  if (plan && !done.length) throw new Error(`No completed stages for ${run.run}`);
  const { metrics, answer } = collect(config, run, false);
  const hidden = path.join(config.tasksDir, run.task, 'hidden');
  const checksFile = path.join(run.logs, 'checks.json');
  let checks;
  let stageChecks;
  if (plan) {
    const previous = readJson(checksFile, null)?.stages ?? [];
    const modules = new Set();
    stageChecks = done.map(({ stage, modules: stageModules }, index) => {
      for (const module of stageModules) modules.add(module);
      if (index < done.length - 1 && previous[index]?.stage === stage) return previous[index];
      const results = grade(task, hidden, run.folder, answer, [...modules]);
      return { stage, modules: [...modules], pass: results.every(check => check.pass), checks: results };
    });
    checks = stageChecks.at(-1).checks;
  } else {
    checks = grade(task, hidden, run.folder, answer);
  }
  fs.mkdirSync(run.logs, { recursive: true });
  writeFile(path.join(run.logs, 'answer.txt'), answer);
  writeJson(checksFile, plan ? { checks, stages: stageChecks } : checks);
  const pass = checks.every(check => check.pass);
  const wallMs = metrics?.wallMs ?? null;
  const row = {
    run: run.run, folder: run.folder, task: run.task, arm: run.arm, repeat: run.repeat,
    size: task.size, kind: task.kind, model: run.launch?.model ?? null,
    ...metrics, wallMs, minutes: wallMs === null ? null : wallMs / 60_000,
    tokens: metrics?.tokens ?? null, usd: metrics?.usd ?? null,
    ...(plan && { stageChecks, stagesComplete: done.length === plan.length }),
    pass, status: pass ? 'passed' : 'failed', scoredAt: new Date().toISOString(),
  };
  fs.appendFileSync(config.rawFile, JSON.stringify(row) + '\n');
  return row;
}

function status(config, task) {
  const runs = listRuns(config.runsDir);
  const scored = rawRows(config.rawFile);
  if (!task) {
    const launched = runs.filter(run => run.launch)
      .sort((a, b) => b.launch.startedAt.localeCompare(a.launch.startedAt));
    task = (launched.find(run => !scored.has(run.run)) || launched[0])?.task;
  }
  return runs.filter(run => run.task === task)
    .sort((a, b) => a.repeat - b.repeat || a.arm.localeCompare(b.arm))
    .map(run => {
      const transcript = newestTranscript(config.projectsDir, run.folder);
      const metrics = readJson(path.join(run.logs, 'metrics.json'), null);
      const lastScore = scored.get(run.run);
      const snapshot = [metrics, lastScore].some(record => record && transcript &&
        record.transcript === path.basename(transcript.file) && record.transcriptMtimeMs === transcript.mtimeMs);
      const done = snapshot || (!transcript && lastScore);
      const active = transcript && Date.now() - transcript.mtimeMs < activeMs;
      return { run: run.run, folder: run.folder, state: done ? 'done' : active ? 'running' : 'idle',
        transcriptMtime: transcript ? new Date(transcript.mtimeMs).toISOString() : null };
    });
}

function main(args = process.argv.slice(2), overrides = {}) {
  const config = {
    runsDir: path.join(path.dirname(repo), 'bench-runs'), tasksDir, createSandbox,
    projectsDir: path.join(os.homedir(), '.claude', 'projects'), rawFile: path.join(repo, 'bench', 'raw.jsonl'),
    ...overrides,
  };
  const { values } = parseArgs({ args, options: {
    task: { type: 'string' }, repeat: { type: 'string' }, model: { type: 'string' },
    collect: { type: 'string' }, score: { type: 'string' }, status: { type: 'boolean' },
    'next-stage': { type: 'string' }, 'stage-done': { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  } });
  const usage = 'Usage: bench-task.js --task S1 [--repeat N] [--model MODEL]\n' +
    '       bench-task.js --collect RUN | --score RUN | --status [--task S1]\n' +
    '       bench-task.js --next-stage RUN | --stage-done RUN\n' +
    'The lead model defaults to opus for all arms.';
  if (values.help) return usage;
  const runModes = [values.collect, values.score, values['next-stage'], values['stage-done']]
    .filter(value => value !== undefined);
  const modes = runModes.length + Number(values.status !== undefined);
  if (modes > 1 || (modes && (values.repeat !== undefined || values.model !== undefined)) ||
      (runModes.length && values.task !== undefined)) {
    throw new Error(usage);
  }
  if (values.task !== undefined && !taskPattern.test(values.task)) throw new Error(`Invalid task: ${values.task}`);
  if (values.status) return status(config, values.task);
  if (values.collect !== undefined) return collect(config, runInfo(config.runsDir, values.collect), true).metrics;
  if (values.score !== undefined) {
    return withLock(config.runsDir, () => score(config, runInfo(config.runsDir, values.score)));
  }
  const stageRun = values['next-stage'] ?? values['stage-done'];
  if (stageRun !== undefined) {
    return withLock(config.runsDir, () => updateStage(runInfo(config.runsDir, stageRun), values['stage-done'] !== undefined));
  }
  if (!values.task) throw new Error(usage);
  const repeat = Number(values.repeat ?? '1');
  if (!/^[1-9]\d*$/.test(values.repeat ?? '1') || !Number.isSafeInteger(repeat)) {
    throw new Error('--repeat expects a positive integer');
  }
  const model = values.model ?? 'opus';
  if (!model.trim()) throw new Error('--model expects a nonempty model name');
  const task = loadTask(config.tasksDir, values.task);
  const stages = loadStages(config.tasksDir, task.id);
  return withLock(config.runsDir, () => prepareRuns(config, task, stages, repeat, model));
}

if (require.main === module) {
  try {
    const result = main();
    console.log(typeof result === 'string' ? result : JSON.stringify(result));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { main };
