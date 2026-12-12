#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { parseArgs } = require('node:util');
const { git, repo, tasksDir } = require('./bench-sandbox');

const outDir = path.join(repo, 'bench', 'out');
const rawFile = path.join(outDir, 'raw.jsonl');
const scoresFile = path.join(outDir, 'scores.json');
const keysDir = path.join(repo, 'bench', 'keys');
const sheetsDir = path.join(outDir, 'sheets');
const promptsDir = path.join(outDir, 'prompts');

const ARMS = ['A', 'B', 'C'];
const BLIND_LABELS = ['X', 'Y', 'Z'];
const ARM_NAMES = {
  A: 'Solo Claude',
  B: 'MC Claude-only',
  C: 'MC Codex > agy > Claude',
};
const TASK_PHASES = {
  S1: 'P1', S2: 'P1',
  S3: 'P2', S4: 'P2',
  M1: 'P3', M2: 'P3', M3: 'P3', M4: 'P3',
  L1: 'P4', L2: 'P4', L3: 'P4',
};
const SIZE_ORDER = { S: 0, M: 1, L: 2 };
const MAX_FILE_CHARS = 12_000;
const MAX_SECTION_CHARS = 48_000;
const IGNORED_DIRS = new Set(['.git', '.claude', '.bench', 'hidden', 'node_modules', 'data']);
const IGNORED_FILES = new Set(['.mission-control.json', '.bench-starter.tar']);
const SCORE_KEYS = new Set(['run', 'task', 'label', 'quality', 'critic', 'blind', 'pass', 'notes', 'output']);

function sortTaskIds(a, b) {
  return (SIZE_ORDER[a[0]] ?? 9) - (SIZE_ORDER[b[0]] ?? 9) || Number(a.slice(1)) - Number(b.slice(1));
}

function readJsonSafe(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
}

function writeJsonFile(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function round(val, decimals = 4) {
  if (val === null || val === undefined || !Number.isFinite(val)) return null;
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

function loadAllTasks() {
  const dirs = fs.readdirSync(tasksDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^[SML][1-9]\d*$/.test(entry.name))
    .map((entry) => entry.name)
    .sort(sortTaskIds);
  const map = new Map();
  for (const id of dirs) {
    const task = readJsonSafe(path.join(tasksDir, id, 'task.json'));
    if (!task) continue;
    map.set(id, task);
  }
  return map;
}

function readRawRuns(file = rawFile) {
  if (!fs.existsSync(file)) return [];
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim());
  const byRun = new Map();
  for (const line of lines) {
    const row = JSON.parse(line);
    if (!row || typeof row.run !== 'string') continue;
    byRun.set(row.run, row);
  }
  return [...byRun.values()];
}

function readScores(file = scoresFile) {
  const data = readJsonSafe(file, {});
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error(`Invalid scores file format at ${file}`);
  }
  return data;
}

function computeEffectiveQuality(score) {
  if (!score) return null;
  if (score.qualityExplicit && Number.isFinite(score.quality)) return score.quality;
  const parts = [score.critic, score.blind].filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (parts.length > 0) return round(parts.reduce((a, b) => a + b, 0) / parts.length, 2);
  return Number.isFinite(score.quality) ? score.quality : null;
}

function loadFacts(taskId) {
  return readJsonSafe(path.join(tasksDir, taskId, 'hidden', 'facts.json'), null);
}

function loadRubric(task) {
  const rubricPath = path.join(tasksDir, task.id, 'hidden', 'rubric.md');
  if (fs.existsSync(rubricPath)) return fs.readFileSync(rubricPath, 'utf8').trim();
  const facts = loadFacts(task.id);
  const lines = [
    `# ${task.id} rubric (critic, 1-10)`,
    'Score 1-10 based on correctness, completeness against the task prompt, clean presentation, and adherence to constraints.',
    '- Accuracy and completeness: 4 points',
    '- Minimal, clean output without padding: 3 points',
    '- No collateral changes and valid required sources: 2 points',
    '- Clear explanation: 1 point',
  ];
  if (facts?.facts?.length) {
    lines.push('', 'Required facts reference:');
    for (const f of facts.facts) lines.push(`- ${f.id}${f.desc ? `: ${f.desc}` : ''}`);
  }
  return lines.join('\n');
}

function loadStarterReadme(taskId) {
  const file = path.join(tasksDir, taskId, 'starter', 'README.md');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : '';
}

function truncate(text, limit) {
  if (text.length <= limit) return text;
  return text.slice(0, limit) + `\n... [truncated ${text.length - limit} chars]`;
}

function isOutsideRepo(folder) {
  const resolvedFolder = fs.realpathSync(folder);
  const resolvedRepo = fs.realpathSync(repo);
  const rel = path.relative(resolvedRepo, resolvedFolder);
  return rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel);
}

function readTextPreview(file, limit = MAX_FILE_CHARS) {
  const buf = fs.readFileSync(file);
  if (buf.includes(0)) return `[binary file, ${buf.length} bytes]`;
  return truncate(buf.toString('utf8'), limit);
}

function walkWorkspaceFiles(dir, baseDir = dir, list = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      walkWorkspaceFiles(path.join(dir, entry.name), baseDir, list);
    } else if (entry.isFile()) {
      if (IGNORED_FILES.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      const rel = path.relative(baseDir, full).replace(/\\/g, '/');
      list.push({ rel, full });
    }
  }
  return list.sort((a, b) => a.rel.localeCompare(b.rel));
}

function listScreenshots(folder) {
  const found = [];
  for (const candidate of [path.join(folder, '.bench', 'screenshots'), path.join(folder, 'screenshots')]) {
    if (!fs.existsSync(candidate)) continue;
    for (const entry of fs.readdirSync(candidate, { withFileTypes: true })) {
      if (entry.isFile() && /\.(png|jpe?g|webp)$/i.test(entry.name)) {
        found.push(path.relative(folder, path.join(candidate, entry.name)).replace(/\\/g, '/'));
      }
    }
  }
  return found.sort();
}

function sanitizeBlindText(text, allRuns) {
  let out = String(text || '');
  for (const r of allRuns) {
    if (!r) continue;
    const targets = [r.folder, r.folder.replace(/\\/g, '/'), r.run, path.basename(r.folder)];
    for (const target of targets) {
      if (!target) continue;
      out = out.split(target).join('<blind-sandbox>');
    }
  }
  return out;
}

function collectRunArtifact(task, row, { blind = false, allRuns = [] } = {}) {
  const folder = row.folder;
  const facts = loadFacts(task.id);
  const starterReadme = loadStarterReadme(task.id);
  const sanitize = (s) => (blind ? sanitizeBlindText(s, allRuns) : s);
  const sections = [];

  if (!folder || !fs.existsSync(folder)) {
    return `_Run folder missing (${row.status})._`;
  }

  if (row.status === 'dry-run') {
    sections.push(`_Dry-run sandbox (no agent output generated; check status: ${row.pass ? 'pass' : 'fail'})._`);
  }

  const outputRel = facts?.output;
  if (outputRel) {
    const outPath = path.join(folder, outputRel);
    if (fs.existsSync(outPath) && fs.statSync(outPath).isFile()) {
      sections.push(`### File: \`${outputRel}\`\n\n\`\`\`\n${sanitize(readTextPreview(outPath))}\n\`\`\``);
    } else if (row.status !== 'dry-run') {
      sections.push(`_Expected output file \`${outputRel}\` is missing._`);
    }
  }

  const answerFile = path.join(folder, '.bench', 'answer.txt');
  if (fs.existsSync(answerFile) && (!blind || task.id !== 'M3')) {
    const answer = fs.readFileSync(answerFile, 'utf8').trim();
    if (answer) {
      sections.push(`### Final response (\`.bench/answer.txt\`)\n\n${sanitize(truncate(answer, MAX_FILE_CHARS))}`);
    }
  }

  if (task.base === 'scratch') {
    const files = walkWorkspaceFiles(folder);
    let totalChars = 0;
    for (const { rel, full } of files) {
      if (rel === outputRel) continue;
      if (rel === 'README.md' && starterReadme && fs.readFileSync(full, 'utf8').trim() === starterReadme) continue;
      if (totalChars >= MAX_SECTION_CHARS) {
        sections.push(`_Additional files omitted (size cap reached)._`);
        break;
      }
      const preview = sanitize(readTextPreview(full));
      totalChars += preview.length;
      sections.push(`### File: \`${rel}\`\n\n\`\`\`\n${preview}\n\`\`\``);
    }
  } else if (fs.existsSync(path.join(folder, '.git')) && isOutsideRepo(folder)) {
    const statusText = git(folder, 'status', '--porcelain=v1', '-uall').trim();
    const diffText = git(folder, 'diff', 'HEAD').trim();
    if (statusText) {
      sections.push(`### Changed files\n\n\`\`\`\n${sanitize(truncate(statusText, 4000))}\n\`\`\``);
    } else if (row.status !== 'dry-run') {
      sections.push(`_No workspace file changes._`);
    }
    if (diffText && !(outputRel && statusText === `?? ${outputRel}`)) {
      sections.push(`### Git diff against starter\n\n\`\`\`diff\n${sanitize(truncate(diffText, MAX_SECTION_CHARS))}\n\`\`\``);
    }
    const untracked = statusText.split(/\r?\n/)
      .filter((line) => line.startsWith('?? '))
      .map((line) => line.slice(3).trim())
      .filter((rel) => rel && rel !== outputRel);
    for (const rel of untracked) {
      const full = path.join(folder, rel);
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        sections.push(`### New file: \`${rel}\`\n\n\`\`\`\n${sanitize(readTextPreview(full))}\n\`\`\``);
      }
    }
  }

  if (task.id === 'L1' || task.id === 'L2') {
    const shots = listScreenshots(folder);
    if (shots.length) {
      sections.push(`### Screenshots\n${shots.map((s) => `- \`${s}\``).join('\n')}`);
    } else {
      sections.push(`_No screenshots recorded in \`.bench/screenshots/\`._`);
    }
  }

  const checksFile = path.join(folder, '.bench', 'checks.json');
  if (fs.existsSync(checksFile) && (!blind || task.id === 'L2')) {
    const checks = readJsonSafe(checksFile, []);
    if (Array.isArray(checks) && checks.length) {
      const summary = checks.map((c) => `- ${c.name}: ${c.pass ? 'PASS' : 'FAIL'}\n${sanitize(truncate(c.output || '', 2000))}`).join('\n');
      sections.push(`### Hidden check results\n\n${summary}`);
    }
  }

  return sections.join('\n\n') || '_No output captured._';
}

function selectRunsForTask(taskId, rawRuns, requestedRepeat) {
  const taskRuns = rawRuns.filter((r) => r.task === taskId);
  if (!taskRuns.length) throw new Error(`No runs found for task ${taskId} in ${rawFile}`);
  const repeats = [...new Set(taskRuns.map((r) => r.repeat))].sort((a, b) => a - b);
  const repeat = requestedRepeat ?? repeats[repeats.length - 1];
  const selected = taskRuns
    .filter((r) => r.repeat === repeat)
    .sort((a, b) => ARMS.indexOf(a.arm) - ARMS.indexOf(b.arm));
  if (!selected.length) {
    throw new Error(`No runs found for task ${taskId} repeat ${repeat} (available repeats: ${repeats.join(', ')})`);
  }
  return { repeat, runs: selected };
}

function shuffleArray(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function keyFileFor(taskId) {
  return path.join(keysDir, `${taskId}.json`);
}

function ensureBlindKey(task, runs, repeat, force = false) {
  const file = keyFileFor(task.id);
  const existing = readJsonSafe(file, null);
  const runSet = runs.map((r) => r.run).sort();

  if (existing && !force) {
    const existingRuns = Object.values(existing.labels || {}).map((x) => x.run).sort();
    const sameSet = existing.repeat === repeat && JSON.stringify(existingRuns) === JSON.stringify(runSet);
    if (sameSet) return { key: existing, file, reused: true };
    throw new Error(
      `Blind key ${path.relative(repo, file)} already exists for repeat ${existing.repeat}. ` +
      `Pass --force to overwrite it for repeat ${repeat}.`
    );
  }

  const shuffled = shuffleArray(runs);
  const labels = {};
  for (let i = 0; i < shuffled.length; i++) {
    const label = BLIND_LABELS[i];
    if (!label) throw new Error(`Too many runs (${shuffled.length}) for blind labels X/Y/Z`);
    const r = shuffled[i];
    labels[label] = { arm: r.arm, run: r.run, folder: r.folder };
  }

  const key = {
    task: task.id,
    repeat,
    sealed: true,
    createdAt: new Date().toISOString(),
    revealedAt: null,
    labels,
  };
  writeJsonFile(file, key);
  return { key, file, reused: false };
}

function buildBlindMarkdown(task, key, rawByRun, { forCritic }) {
  const starterReadme = loadStarterReadme(task.id);
  const rubric = loadRubric(task);
  const allRuns = Object.values(key.labels).map((entry) => rawByRun.get(entry.run) || entry);
  const labelEntries = Object.entries(key.labels);
  const labelNames = labelEntries.map(([label]) => label).join('/');

  const lines = [
    forCritic
      ? `# Blind Critic Prompt — ${task.id} (repeat ${key.repeat})`
      : `# Blind Rating Sheet — ${task.id} (repeat ${key.repeat})`,
    '',
    `Task: ${task.id} (${task.size}, ${task.kind}, ${task.type})`,
    `Labels: ${labelNames} (arm identities are sealed in bench/keys/${task.id}.json)`,
    '',
    '## Task Prompt',
    task.prompt,
  ];
  if (starterReadme) {
    lines.push('', '## Starter Brief (`README.md`)', starterReadme);
  }
  lines.push('', '## Rubric', rubric);

  for (const [label, entry] of labelEntries) {
    const row = rawByRun.get(entry.run) || { ...entry, status: 'unknown', pass: null };
    const artifact = collectRunArtifact(task, row, { blind: true, allRuns });
    lines.push('', '---', '', `## Label ${label}`, '', artifact);
  }

  lines.push('', '---', '', forCritic ? '## Critic Instructions' : '## Scoring Instructions');
  if (forCritic) {
    lines.push(
      `Score each label (${labelNames}) strictly against the rubric from 1 to 10 (each dimension 1-10, overall = rounded mean).`,
      'Do not guess which arm produced which label. Return per-label scores and concise justification, then record scores with:',
      ...labelEntries.map(([l]) => `node scripts/bench-score.js --set task=${task.id} label=${l} critic=<1-10>`)
    );
  } else {
    lines.push(
      `Rate each output (${labelNames}) from 1 to 10 based on the rubric, then record your blind ratings without unsealing the key:`,
      ...labelEntries.map(([l]) => `node scripts/bench-score.js --set task=${task.id} label=${l} blind=<1-10>`),
      '',
      `Once both blind and critic ratings are recorded, reveal the key:`,
      `node scripts/bench-score.js --reveal --task ${task.id}`
    );
  }
  return lines.join('\n') + '\n';
}

function buildAbsoluteCriticPrompt(task, row) {
  const starterReadme = loadStarterReadme(task.id);
  const rubric = loadRubric(task);
  const artifact = collectRunArtifact(task, row, { blind: false });

  const lines = [
    `# Critic Prompt — ${row.run}`,
    '',
    `- Task: ${task.id} (${task.size}, ${task.kind}, ${task.type})`,
    `- Run: ${row.run} (arm ${row.arm} — ${ARM_NAMES[row.arm] || row.arm}, repeat ${row.repeat})`,
    `- Status: ${row.status}, Gate pass: ${row.pass === null ? 'n/a' : row.pass}`,
    '',
    '## Task Prompt',
    task.prompt,
  ];
  if (starterReadme) lines.push('', '## Starter Brief (`README.md`)', starterReadme);
  lines.push('', '## Rubric', rubric);
  lines.push('', '## Run Output', artifact);
  lines.push(
    '',
    '## Critic Instructions',
    'Score this run from 1 to 10 according to the rubric above. Return per-criterion scores, total (1-10), and brief notes.',
    'Record the score with:',
    `node scripts/bench-score.js --set run=${row.run} critic=<1-10> quality=<1-10>`
  );
  return lines.join('\n') + '\n';
}

function parseSetTokens(setValues = [], positionals = []) {
  const tokens = [];
  const keyPattern = new RegExp(`\\s+(?=(?:${[...SCORE_KEYS].join('|')})=)`, 'g');
  for (const val of setValues) {
    for (const part of val.split(keyPattern)) {
      if (part.trim()) tokens.push(part.trim());
    }
  }
  for (const pos of positionals) {
    if (pos.trim()) tokens.push(pos.trim());
  }
  const fields = {};
  for (const token of tokens) {
    const eq = token.indexOf('=');
    if (eq <= 0) throw new Error(`Invalid --set token "${token}". Expected key=value.`);
    const key = token.slice(0, eq).trim();
    const value = token.slice(eq + 1).trim();
    if (!SCORE_KEYS.has(key)) {
      throw new Error(`Unknown --set field "${key}". Allowed: ${[...SCORE_KEYS].join(', ')}`);
    }
    fields[key] = value;
  }
  return fields;
}

function parseScoreNumber(raw, field) {
  if (raw === 'null' || raw === 'none' || raw === 'clear') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 1 || num > 10) {
    throw new Error(`${field} must be a number between 1 and 10 (got "${raw}")`);
  }
  return round(num, 2);
}

function parseBool(raw, field) {
  if (raw === 'null' || raw === 'none' || raw === 'clear') return null;
  if (raw === 'true' || raw === '1' || raw === 'yes') return true;
  if (raw === 'false' || raw === '0' || raw === 'no') return false;
  throw new Error(`${field} must be true or false (got "${raw}")`);
}

function handleSet(fields, rawRuns, force) {
  let targetRun = fields.run;
  let blindResolved = false;

  if (!targetRun && fields.task && fields.label) {
    const taskId = fields.task.toUpperCase();
    const label = fields.label.toUpperCase();
    const key = readJsonSafe(keyFileFor(taskId), null);
    if (!key) throw new Error(`No blind key found at ${path.relative(repo, keyFileFor(taskId))}`);
    const entry = key.labels?.[label];
    if (!entry) throw new Error(`Label "${label}" not found in key for ${taskId}`);
    targetRun = entry.run;
    blindResolved = true;
  }

  if (!targetRun) {
    throw new Error('--set requires run=<RUN_ID> or task=<TASK_ID> label=<X|Y|Z>');
  }

  const rawByRun = new Map(rawRuns.map((r) => [r.run, r]));
  if (!rawByRun.has(targetRun) && !force) {
    throw new Error(`Run "${targetRun}" not found in ${path.relative(repo, rawFile)} (pass --force to score anyway)`);
  }

  const scores = readScores();
  const prev = scores[targetRun] || {
    run: targetRun,
    quality: null,
    critic: null,
    blind: null,
    qualityExplicit: false,
    notes: '',
    updatedAt: null,
  };
  const next = { ...prev };

  if (fields.critic !== undefined) next.critic = parseScoreNumber(fields.critic, 'critic');
  if (fields.blind !== undefined) next.blind = parseScoreNumber(fields.blind, 'blind');
  if (fields.quality !== undefined) {
    const q = parseScoreNumber(fields.quality, 'quality');
    next.quality = q;
    next.qualityExplicit = q !== null;
  }
  if (fields.pass !== undefined) next.pass = parseBool(fields.pass, 'pass');
  if (fields.notes !== undefined) next.notes = fields.notes;
  if (fields.output !== undefined) next.output = fields.output;

  if (!next.qualityExplicit) {
    next.quality = computeEffectiveQuality({ ...next, qualityExplicit: false });
  }
  next.updatedAt = new Date().toISOString();

  scores[targetRun] = next;
  const sorted = Object.fromEntries(Object.keys(scores).sort().map((k) => [k, scores[k]]));
  writeJsonFile(scoresFile, sorted);

  if (blindResolved) {
    console.log(`Saved scores for ${fields.task.toUpperCase()} label ${fields.label.toUpperCase()} -> ${path.relative(repo, scoresFile)}`);
  } else {
    console.log(
      `Saved scores for ${targetRun}: quality=${next.quality ?? 'null'} ` +
      `critic=${next.critic ?? 'null'} blind=${next.blind ?? 'null'} -> ${path.relative(repo, scoresFile)}`
    );
  }
}

function handleReveal(taskFilter) {
  if (!fs.existsSync(keysDir)) throw new Error(`No keys directory at ${path.relative(repo, keysDir)}`);
  const files = taskFilter
    ? taskFilter.map((id) => `${id}.json`)
    : fs.readdirSync(keysDir).filter((f) => /^[SML]\d+\.json$/.test(f)).sort(sortTaskIds);
  if (!files.length) throw new Error('No blind keys found to reveal');

  const scores = readScores();
  for (const name of files) {
    const file = path.join(keysDir, name);
    const key = readJsonSafe(file, null);
    if (!key) throw new Error(`Blind key not found: ${path.relative(repo, file)}`);
    key.sealed = false;
    key.revealedAt = key.revealedAt || new Date().toISOString();
    writeJsonFile(file, key);

    const missingBlind = Object.values(key.labels).filter((e) => scores[e.run]?.blind == null).map((e) => e.run);
    console.log(`Key ${key.task} (repeat ${key.repeat}) — UNSEALED (${path.relative(repo, file)}):`);
    for (const [label, entry] of Object.entries(key.labels)) {
      const s = scores[entry.run] || {};
      const parts = [`blind=${s.blind ?? '—'}`, `critic=${s.critic ?? '—'}`, `quality=${computeEffectiveQuality(s) ?? '—'}`];
      console.log(`  ${label} -> Arm ${entry.arm} (${entry.run}) [${parts.join(', ')}]`);
    }
    if (missingBlind.length) {
      console.log(`  Note: blind ratings not yet set for ${missingBlind.length} run(s).`);
    }
  }
}

function printUsage() {
  console.log([
    'Usage:',
    '  node scripts/bench-score.js --task M3 [--repeat 2] [--force] [--out PATH]',
    '  node scripts/bench-score.js --run S1-A-r2 [--out PATH] [--stdout]',
    '  node scripts/bench-score.js --all [--repeat N] [--force]',
    '  node scripts/bench-score.js --set run=<RUN_ID> [quality=1-10] [critic=1-10] [blind=1-10] [notes=...]',
    '  node scripts/bench-score.js --set task=<TASK_ID> label=<X|Y|Z> [blind=1-10] [critic=1-10]',
    '  node scripts/bench-score.js --reveal [--task M3]',
  ].join('\n'));
}

function parseTaskList(taskOpt, tasksOpt, positionals) {
  const raw = [taskOpt, tasksOpt, ...positionals].filter(Boolean).join(',');
  if (!raw) return null;
  const ids = [...new Set(raw.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean))];
  return ids.length ? ids : null;
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      task: { type: 'string' },
      tasks: { type: 'string' },
      run: { type: 'string' },
      repeat: { type: 'string' },
      all: { type: 'boolean' },
      blind: { type: 'boolean' },
      critic: { type: 'boolean' },
      reveal: { type: 'boolean' },
      set: { type: 'string', multiple: true },
      force: { type: 'boolean' },
      out: { type: 'string' },
      stdout: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });

  if (values.help) {
    printUsage();
    return;
  }

  const rawRuns = readRawRuns();
  if (values.set) {
    const fields = parseSetTokens(values.set, positionals);
    handleSet(fields, rawRuns, Boolean(values.force));
    return;
  }

  const taskIds = parseTaskList(values.task, values.tasks, positionals);
  if (values.reveal) {
    handleReveal(taskIds);
    return;
  }

  let requestedRepeat;
  if (values.repeat !== undefined) {
    requestedRepeat = Number(values.repeat);
    if (!/^\d+$/.test(values.repeat) || !Number.isSafeInteger(requestedRepeat) || requestedRepeat < 1) {
      throw new Error('--repeat must be a positive integer');
    }
  }

  const tasksMap = loadAllTasks();
  const rawByRun = new Map(rawRuns.map((r) => [r.run, r]));

  if (values.run) {
    const row = rawByRun.get(values.run);
    if (!row) throw new Error(`Run "${values.run}" not found in ${path.relative(repo, rawFile)}`);
    const task = tasksMap.get(row.task);
    if (!task) throw new Error(`Task metadata not found for ${row.task}`);
    if (task.kind === 'relative' && !values.critic) {
      const { repeat, runs } = selectRunsForTask(task.id, rawRuns, row.repeat);
      const { key, file } = ensureBlindKey(task, runs, repeat, Boolean(values.force));
      const sheetPath = values.out ? path.resolve(repo, values.out) : path.join(sheetsDir, `${task.id}-blind.md`);
      const criticPath = path.join(promptsDir, `${task.id}-critic.md`);
      fs.mkdirSync(path.dirname(sheetPath), { recursive: true });
      fs.mkdirSync(path.dirname(criticPath), { recursive: true });
      fs.writeFileSync(sheetPath, buildBlindMarkdown(task, key, rawByRun, { forCritic: false }), 'utf8');
      fs.writeFileSync(criticPath, buildBlindMarkdown(task, key, rawByRun, { forCritic: true }), 'utf8');
      console.log(`Blind sheet: ${path.relative(repo, sheetPath)}`);
      console.log(`Blind critic prompt: ${path.relative(repo, criticPath)}`);
      console.log(`Sealed key: ${path.relative(repo, file)} (sealed until --reveal)`);
      return;
    }
    const content = buildAbsoluteCriticPrompt(task, row);
    const outPath = values.out ? path.resolve(repo, values.out) : path.join(promptsDir, `${row.run}-critic.md`);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, content, 'utf8');
    console.log(`Critic prompt: ${path.relative(repo, outPath)}`);
    if (values.stdout) process.stdout.write(content);
    return;
  }

  const targetIds = values.all
    ? [...new Set(rawRuns.map((r) => r.task))].sort(sortTaskIds)
    : taskIds;

  if (!targetIds || !targetIds.length) {
    printUsage();
    return;
  }

  for (const id of targetIds) {
    const task = tasksMap.get(id);
    if (!task) throw new Error(`Unknown task: ${id}`);
    if (values.blind && task.kind !== 'relative') {
      throw new Error(`--blind only applies to relative tasks (M3, M4, L1, L2); ${id} is ${task.kind}`);
    }
    const { repeat, runs } = selectRunsForTask(id, rawRuns, requestedRepeat);
    if (task.kind === 'relative') {
      const { key, file, reused } = ensureBlindKey(task, runs, repeat, Boolean(values.force));
      const sheetPath = values.out && targetIds.length === 1
        ? path.resolve(repo, values.out)
        : path.join(sheetsDir, `${id}-blind.md`);
      const criticPath = path.join(promptsDir, `${id}-critic.md`);
      fs.mkdirSync(path.dirname(sheetPath), { recursive: true });
      fs.mkdirSync(path.dirname(criticPath), { recursive: true });
      fs.writeFileSync(sheetPath, buildBlindMarkdown(task, key, rawByRun, { forCritic: false }), 'utf8');
      fs.writeFileSync(criticPath, buildBlindMarkdown(task, key, rawByRun, { forCritic: true }), 'utf8');
      console.log(`Blind sheet (${id}): ${path.relative(repo, sheetPath)}`);
      console.log(`Blind critic prompt (${id}): ${path.relative(repo, criticPath)}`);
      console.log(`Key (${id}): ${path.relative(repo, file)} (${key.sealed ? 'sealed' : 'unsealed'}${reused ? ', reused' : ''})`);
    } else {
      for (const r of runs) {
        const outPath = path.join(promptsDir, `${r.run}-critic.md`);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, buildAbsoluteCriticPrompt(task, r), 'utf8');
        console.log(`Critic prompt (${r.run}): ${path.relative(repo, outPath)}`);
      }
    }
  }
}

module.exports = {
  ARM_NAMES,
  ARMS,
  KEYS_DIR: keysDir,
  OUT_DIR: outDir,
  RAW_FILE: rawFile,
  REPO_DIR: repo,
  SCORES_FILE: scoresFile,
  TASK_PHASES,
  TASKS_DIR: tasksDir,
  computeEffectiveQuality,
  loadAllTasks,
  loadFacts,
  readJsonSafe,
  readRawRuns,
  readScores,
  round,
  sortTaskIds,
  writeJsonFile,
};

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
