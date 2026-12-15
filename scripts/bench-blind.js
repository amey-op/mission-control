#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomInt } = require('node:crypto');
const { parseArgs } = require('node:util');
const { KEYS_DIR, RAW_FILE, readRawRuns } = require('./bench-score');

const repo = path.resolve(__dirname, '..');
const labels = ['X', 'Y', 'Z'];
const excluded = new Set(['.bench', '.git', '.claude', '.mission-control.json', 'node_modules', 'data']);

function readApp(runsDir, run) {
  const folder = path.join(runsDir, run);
  const readmeFile = path.join(folder, 'README.md');
  if (!fs.lstatSync(folder).isDirectory() || !fs.lstatSync(readmeFile).isFile()) {
    throw new Error(`Expected a run folder with a README.md for ${run}`);
  }
  const readme = fs.readFileSync(readmeFile, 'utf8');
  const startLine = readme.match(/^Start command:[ \t]*(\S[^\r\n]*)$/im)?.[1].trim();
  if (!startLine) throw new Error(`Missing Start command in the README for ${run}`);
  const start = startLine.replace(/^`([^`]+)`$/, '$1');
  return { run, folder, start, supportsPort: /\bPORT\b/.test(readme) };
}

function readCriteria(tasksDir, task) {
  const rubric = fs.readFileSync(path.join(tasksDir, task, 'hidden', 'rubric.md'), 'utf8');
  const lines = rubric.split(/\r?\n/);
  const first = lines.findIndex(line => /^\d+\. /.test(line));
  if (first === -1) throw new Error(`Missing numbered criteria in the rubric for ${task}`);
  const criteria = [];
  for (const line of lines.slice(first)) {
    if (!/^(?:\d+\. | {2,}\S)/.test(line)) break;
    criteria.push(line);
  }
  return criteria.join('\n');
}

function copyApp(source, target) {
  try {
    fs.cpSync(source, target, {
      recursive: true,
      filter(file) {
        if (file === source) return true;
        const name = path.basename(file);
        if (excluded.has(name.toLowerCase())) return false;
        const entry = fs.lstatSync(file);
        if (name.startsWith('.') && (entry.isDirectory() || entry.isSymbolicLink())) return false;
        if (entry.isSymbolicLink()) throw new Error('symbolic link in app');
        return true;
      },
    });
  } catch (err) {
    throw new Error(`Could not copy an app (${err.code ?? err.message})`);
  }
}

function ratingGuide(task, apps, criteria, allowUnregisteredRuns) {
  const lines = [
    `# Blind ratings for ${task}`,
    '',
    'Score each criterion from 1 to 10. Record the rounded mean as the blind rating.',
    '',
    criteria,
    '',
    'Run each start command from its labeled folder. Record ratings from the benchmark repository, replacing `<1-10>` with the score.',
  ];
  if (allowUnregisteredRuns) {
    lines.push('The commands include `--force` so the scorer can record ratings for runs missing from its log.');
  }
  const scoreFlag = allowUnregisteredRuns ? ' --force' : '';
  for (const [index, label] of labels.entries()) {
    const { start, supportsPort } = apps[index];
    lines.push(
      '',
      `## ${label}`,
      '',
      '```sh',
      start,
      '```',
      supportsPort ? 'Run one app at a time or set `PORT` to a different port for each app.' : 'Run one app at a time.',
      '',
      `\`node scripts/bench-score.js --set task=${task} label=${label} blind=<1-10>${scoreFlag}\``,
    );
  }
  return lines.join('\n') + '\n';
}

function checkDestination(destination, force) {
  const existing = fs.lstatSync(destination, { throwIfNoEntry: false });
  if (!existing) return false;
  if (!force) throw new Error(`Destination already exists: ${destination}. Pass --force to replace it.`);
  if (existing.isSymbolicLink() || path.relative(destination, fs.realpathSync(destination)) !== '') {
    throw new Error(`Destination resolves outside its expected location: ${destination}`);
  }
  return true;
}

function main(args = process.argv.slice(2), {
  runsDir = path.join(path.dirname(repo), 'bench-runs'),
  blindDir = path.join(path.dirname(repo), 'bench-blind'),
  tasksDir = path.join(repo, 'bench', 'tasks'),
  keysDir = KEYS_DIR,
  rawFile = RAW_FILE,
  stdout = process.stdout,
} = {}) {
  const { values } = parseArgs({
    args,
    options: {
      task: { type: 'string' },
      runs: { type: 'string' },
      force: { type: 'boolean' },
      reveal: { type: 'boolean' },
    },
  });
  const { task, force, reveal } = values;
  if (!/^[SML][1-9]\d*$/.test(task ?? '')) throw new Error('Expected --task with a task ID such as L5');
  const destination = path.join(blindDir, task);
  if (reveal) {
    if (values.runs !== undefined || force) throw new Error('--reveal only accepts --task');
    stdout.write(fs.readFileSync(path.join(destination, '.key.json'), 'utf8'));
    return;
  }

  const runs = (values.runs ?? '').split(',').map(run => run.trim());
  const runId = new RegExp(`^${task}-[ABC]-r[1-9]\\d*$`);
  if (runs.length !== labels.length || new Set(runs).size !== labels.length || !runs.every(run => runId.test(run))) {
    throw new Error(`Expected --runs with three distinct run IDs for ${task}`);
  }
  checkDestination(destination, force);
  const scorerKey = path.join(keysDir, `${task}.json`);
  checkDestination(scorerKey, force);
  const apps = runs.map(run => readApp(runsDir, run));
  const criteria = readCriteria(tasksDir, task);
  const registeredRuns = new Set(readRawRuns(rawFile).map(row => row.run));
  const guideNeedsForce = runs.some(run => !registeredRuns.has(run));
  for (let index = apps.length - 1; index > 0; index--) {
    const other = randomInt(index + 1);
    [apps[index], apps[other]] = [apps[other], apps[index]];
  }

  fs.mkdirSync(blindDir, { recursive: true });
  if (path.relative(blindDir, fs.realpathSync(blindDir)) !== '') {
    throw new Error(`Blind output root resolves outside its expected location: ${blindDir}`);
  }
  const staging = fs.mkdtempSync(path.join(blindDir, `.${task}-`));
  const bundle = path.join(staging, 'bundle');
  const previous = path.join(staging, 'previous');
  let published = false;
  try {
    const key = { task, repeat: 1, sealed: true, createdAt: new Date().toISOString(), revealedAt: null, labels: {} };
    fs.mkdirSync(bundle);
    for (const [index, label] of labels.entries()) {
      const { run, folder } = apps[index];
      copyApp(folder, path.join(bundle, label));
      key.labels[label] = { arm: run[task.length + 1], run, folder };
    }
    const keyJson = JSON.stringify(key, null, 2) + '\n';
    fs.writeFileSync(path.join(bundle, 'RATE.md'), ratingGuide(task, apps, criteria, guideNeedsForce));
    fs.writeFileSync(path.join(bundle, '.key.json'), keyJson, { mode: 0o600 });

    fs.mkdirSync(keysDir, { recursive: true });
    if (path.relative(keysDir, fs.realpathSync(keysDir)) !== '') {
      throw new Error(`Scorer key root resolves outside its expected location: ${keysDir}`);
    }
    // An exclusive staging folder prevents simultaneous setups for this task from publishing different mappings.
    const keyStaging = path.join(keysDir, `.${task}-pending`);
    fs.mkdirSync(keyStaging);
    try {
      const pendingKey = path.join(keyStaging, 'key.json');
      fs.writeFileSync(pendingKey, keyJson, { mode: 0o600 });
      checkDestination(scorerKey, force);
      if (checkDestination(destination, force)) fs.renameSync(destination, previous);
      let installed = false;
      try {
        fs.renameSync(bundle, destination);
        installed = true;
        fs.renameSync(pendingKey, scorerKey);
        published = true;
      } catch (error) {
        if (installed) fs.renameSync(destination, bundle);
        if (fs.existsSync(previous)) fs.renameSync(previous, destination);
        throw error;
      }
    } finally {
      fs.rmSync(keyStaging, { recursive: true });
    }
  } finally {
    if (published || !fs.existsSync(previous)) fs.rmSync(staging, { recursive: true });
  }
  stdout.write(`Created blind rating folders in ${destination}\n`);
}

module.exports = { main };

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
