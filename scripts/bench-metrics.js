'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { git, settingsFor } = require('./bench-sandbox');

function entries(folder) {
  try {
    return fs.readdirSync(folder, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

function transcripts(folder) {
  return entries(folder).filter(entry => entry.isFile() && entry.name.endsWith('.jsonl'))
    .map(entry => path.join(folder, entry.name));
}

function newestTranscript(projectsDir, folder) {
  const slug = folder.replace(/[^a-zA-Z0-9-]/g, '-');
  return transcripts(path.join(projectsDir, slug))
    .map(file => ({ file, mtimeMs: fs.statSync(file).mtimeMs }))
    .sort((a, b) => b.mtimeMs - a.mtimeMs || a.file.localeCompare(b.file))[0];
}

// Standard API rates per million tokens, excluding external worker costs.
// https://platform.claude.com/docs/en/about-claude/pricing
function estimate(model, usage) {
  const family = model.replace(/^claude-/, '');
  const { input, output, cacheRead, cacheWrite, cacheWrite1h } = usage;
  let inputRate;
  let cacheReadFactor = 0.1;
  if (family.startsWith('sonnet')) {
    inputRate = /^sonnet-4(?:-|$)/.test(family) ? 3 : 2;
  } else if (family.startsWith('opus')) {
    inputRate = /^opus-4(?:-[01](?:-|$)|$|-\d{8}$)/.test(family) ? 15 : 5;
    if (family.startsWith('opus-5-5')) inputRate = 4;
  } else if (family.startsWith('haiku')) {
    inputRate = family.startsWith('haiku-5-5') ?
      (input + cacheRead + cacheWrite > 100_000 ? 0.5 : 0.1) : 1;
  } else {
    return null;
  }
  if (/^(sonnet|opus)-5-5(?:-|$)/.test(family)) cacheReadFactor = 0.05;
  return inputRate * (input + 5 * output + cacheReadFactor * cacheRead +
    1.25 * (cacheWrite - cacheWrite1h) + 2 * cacheWrite1h) / 1_000_000;
}

function summarizeTranscript(transcript, fallbackModel = 'unknown') {
  const session = transcript.file.slice(0, -'.jsonl'.length);
  const files = [transcript.file, ...transcripts(path.join(session, 'subagents'))];
  const usageByMessage = new Map();
  const mainMessages = new Set();
  const toolCalls = new Map();
  let first = Infinity;
  let last = -Infinity;
  let answerId;
  let answerParts = [];

  for (const file of files) {
    const isMain = file === transcript.file;
    let lineNumber = 0;
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      lineNumber++;
      let record;
      try { record = JSON.parse(line); } catch { continue; }
      if (!record?.message || !['assistant', 'user'].includes(record.type)) continue;
      const time = Date.parse(record.timestamp);
      if (isMain && Number.isFinite(time)) {
        first = Math.min(first, time);
        last = Math.max(last, time);
      }
      if (record.type !== 'assistant') continue;
      const message = record.message;
      const id = message.id || record.uuid || `${file}:${lineNumber}`;
      if (isMain && message.model !== '<synthetic>') mainMessages.add(id);
      if (message.usage) {
        usageByMessage.set(id, { model: message.model || fallbackModel, usage: message.usage });
      }
      const blocks = Array.isArray(message.content) ? message.content : [];
      const text = blocks.filter(block => block.type === 'text').map(block => block.text).join('\n');
      if (isMain && text.trim() && message.model !== '<synthetic>') {
        if (answerId !== id) answerParts = [];
        answerId = id;
        if (answerParts.at(-1) !== text) answerParts.push(text);
      }
      for (const [index, block] of blocks.entries()) {
        if (block.type === 'tool_use') toolCalls.set(block.id || `${id}:${lineNumber}:${index}`, block.name);
      }
    }
  }

  const byModel = Object.create(null);
  let tokens = 0;
  let usd = 0;
  for (const { model, usage } of usageByMessage.values()) {
    const sample = {
      input: usage.input_tokens || 0, output: usage.output_tokens || 0,
      cacheRead: usage.cache_read_input_tokens || 0,
      cacheWrite: usage.cache_creation_input_tokens || 0,
    };
    const amount = Object.values(sample).reduce((total, value) => total + value, 0);
    if (!amount) continue;
    const total = byModel[model] ??= { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, usd: 0 };
    for (const key of Object.keys(sample)) total[key] += sample[key];
    const cost = estimate(model, {
      ...sample, cacheWrite1h: usage.cache_creation?.ephemeral_1h_input_tokens || 0,
    });
    total.usd = total.usd === null || cost === null ? null : total.usd + cost;
    usd = usd === null || cost === null ? null : usd + cost;
    tokens += amount;
  }

  const dispatch = 'mcp__mission-control__dispatch';
  const tools = [...toolCalls.values()];
  return { answer: answerParts.join('\n'), metrics: {
    transcript: path.basename(transcript.file), transcriptMtimeMs: transcript.mtimeMs,
    byModel, tokens, usd: tokens ? usd : null,
    wallMs: Number.isFinite(first) ? last - first : null,
    turns: mainMessages.size,
    workerCalls: tools.filter(name => /^(Agent|Task|Worker|spawn_agent)$/i.test(name) || name === dispatch).length,
    missionControlDispatch: tools.includes(dispatch),
  } };
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' && fallback !== undefined) return fallback;
    throw error;
  }
}

function checkFacts(spec, folder, answer) {
  if (spec.output) {
    const output = path.resolve(folder, spec.output);
    if (!fs.existsSync(output)) return [`Missing ${spec.output}`];
    const file = fs.realpathSync(output);
    const relative = path.relative(folder, file);
    if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relative) || !fs.statSync(file).isFile()) return [`Invalid output path ${spec.output}`];
    answer = fs.readFileSync(file, 'utf8');
  }
  const lower = answer.toLowerCase();
  const failures = [];
  for (const fact of [...spec.facts, ...(spec.files || [])]) {
    if (fact.required === false) continue;
    const match = fact.accepted ? fact.accepted.some(pattern => new RegExp(pattern, 'i').test(answer)) :
      fact.accept.some(phrase => lower.includes(phrase.toLowerCase()));
    if (!match) failures.push(`Missing fact ${fact.id}`);
  }
  const rule = spec.urls;
  if (rule?.required) {
    const urls = [...new Set((answer.match(/https?:\/\/[^\s<>"'\x60)\]]+/gi) || [])
      .map(url => url.replace(/[.,;:!?]+$/, '')))];
    const pattern = new RegExp(rule.pattern, 'i');
    if (urls.length < (rule.min_count ?? 1) || urls.some(url => !url.startsWith('https://') || !pattern.test(url))) {
      failures.push('Missing or malformed source URLs');
    } else if (rule.must_include_one_of && !urls.some(url => {
      const parsed = new URL(url);
      const target = (parsed.hostname.replace(/^www\./i, '') + parsed.pathname).toLowerCase().replace(/\/$/, '');
      return rule.must_include_one_of.some(source => target === source || target.startsWith(source + '/'));
    })) {
      failures.push('Missing required source URL');
    }
  }
  if (spec.files) {
    const changes = git(folder, 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--', '.');
    if (changes.split('\0').filter(Boolean).some(change => !change.startsWith('?? ') && change.slice(3) !== spec.output)) {
      failures.push(`Tracked files changed outside ${spec.output}`);
    }
  }
  return failures;
}

const extraChecks = new Map([
  ['claude plugin test .', ['claude', 'plugin', 'test', '.']],
  ['claude plugin validate .', ['claude', 'plugin', 'validate', '.']],
  ['npx -y -p typescript tsc -p . --noEmit --noUnusedLocals',
    ['npx', '-y', '-p', 'typescript', 'tsc', '-p', '.', '--noEmit', '--noUnusedLocals']],
]);

function runCheck(name, command, args, folder, shell = false) {
  const child = spawnSync(command, args, {
    cwd: folder, shell, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 30 * 60_000,
    env: command === 'claude' ? { ...process.env, ...settingsFor(folder).env } : process.env,
  });
  return { name, pass: child.status === 0,
    output: [child.stdout, child.stderr, child.error?.message, `Exit: ${child.status ?? child.signal}`]
      .filter(Boolean).join('\n') };
}

function grade(task, source, folder, answer) {
  const files = entries(source).map(entry => entry.name);
  if (!files.includes('check.js') && !files.includes('facts.json')) throw new Error(`No hidden check for ${task.id}`);
  const hidden = path.join(folder, 'hidden');
  fs.mkdirSync(hidden, { recursive: true });
  if (path.relative(hidden, fs.realpathSync(hidden)) !== '') throw new Error(`Invalid hidden directory: ${hidden}`);
  for (const name of files) {
    const file = path.join(hidden, name);
    const from = path.join(source, name);
    try {
      fs.copyFileSync(from, file, fs.constants.COPYFILE_EXCL);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (!fs.lstatSync(file).isFile() || !fs.readFileSync(file).equals(fs.readFileSync(from))) {
        throw new Error(`Existing hidden file differs from the task copy: ${file}`);
      }
    }
  }
  const results = [];
  if (files.includes('check.js')) {
    results.push(runCheck('Hidden check', process.execPath, [path.join(hidden, 'check.js'), folder], folder));
  } else {
    const failures = checkFacts(readJson(path.join(hidden, 'facts.json')), folder, answer);
    results.push({ name: 'Hidden facts', pass: !failures.length, output: failures.join('\n') || 'All facts passed' });
  }
  for (const name of task.alsoRun || []) {
    const check = extraChecks.get(name);
    if (!check) throw new Error(`Unknown extra check: ${name}`);
    const [command, ...args] = check;
    results.push(runCheck(name, command, args, folder, process.platform === 'win32'));
  }
  return results;
}

module.exports = { entries, newestTranscript, summarizeTranscript, readJson, grade };
