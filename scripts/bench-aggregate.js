#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { spawnSync } = require('node:child_process');
const {
  ARM_NAMES,
  ARMS,
  KEYS_DIR,
  OUT_DIR,
  RAW_FILE,
  REPO_DIR,
  TASK_PHASES,
  computeEffectiveQuality,
  loadAllTasks,
  loadFacts,
  readJsonSafe,
  readRawRuns,
  readScores,
  round,
  sortTaskIds,
  writeJsonFile,
} = require('./bench-score');

const resultsFile = path.join(OUT_DIR, 'results.json');
const dashboardOutDir = path.join(OUT_DIR, 'dashboard');
const dashboardSeedDir = path.join(REPO_DIR, 'memory', 'bench-dashboard');
const taskRawFile = path.join(REPO_DIR, 'bench', 'raw.jsonl');

const DEFAULT_PHASE_DEFS = [
  { phase: 'P0', what: 'Build the harness (B1-B5), dry run only', spend: 'build cost only', tasks: [] },
  { phase: 'P1', what: 'Pilot: S1, S2 through A, B, C', spend: 'small', tasks: ['S1', 'S2'] },
  { phase: 'P2', what: 'Remaining S tasks: S3, S4', spend: 'small', tasks: ['S3', 'S4'] },
  { phase: 'P3', what: 'M tasks: M1-M4', spend: 'medium', tasks: ['M1', 'M2', 'M3', 'M4'] },
  { phase: 'P4', what: 'L tasks one at a time: L3, L1, L2', spend: 'large', tasks: ['L3', 'L1', 'L2'] },
  { phase: 'P5', what: 'Blind rating + critic scores, reveal keys', spend: 'none to small', tasks: ['M3', 'M4', 'L1', 'L2'] },
  { phase: 'P6', what: 'Report and decide on repeats', spend: 'small', tasks: [] },
];

function meanOf(values, decimals = 4) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (!nums.length) return null;
  return round(nums.reduce((sum, v) => sum + v, 0) / nums.length, decimals);
}

function sumOf(values, decimals = 6) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (!nums.length) return null;
  return round(nums.reduce((sum, v) => sum + v, 0), decimals);
}

function summarizeArmRows(arm, rows) {
  const passed = rows.filter((r) => r.pass === true).length;
  const failed = rows.filter((r) => r.pass === false).length;
  const totalTokens = sumOf(rows.map((r) => r.tokens), 0);
  const totalUsd = sumOf(rows.map((r) => r.usd), 6);
  const totalMinutes = sumOf(rows.map((r) => r.minutes), 4);
  const totalReworks = sumOf(rows.map((r) => r.reworks), 0);
  const scoredRuns = rows.filter((r) => typeof r.quality === 'number' && Number.isFinite(r.quality)).length;

  return {
    arm,
    armName: ARM_NAMES[arm] || arm,
    runs: rows.length,
    passed,
    failed,
    passRate: rows.length ? round(passed / rows.length, 4) : null,
    scoredRuns,
    meanQuality: meanOf(rows.map((r) => r.quality), 2),
    meanCritic: meanOf(rows.map((r) => r.critic), 2),
    meanBlind: meanOf(rows.map((r) => r.blind), 2),
    totalTokens,
    meanTokens: meanOf(rows.map((r) => r.tokens), 2),
    totalUsd,
    meanUsd: meanOf(rows.map((r) => r.usd), 6),
    totalMinutes,
    meanMinutes: meanOf(rows.map((r) => r.minutes), 4),
    meanWallMs: meanOf(rows.map((r) => r.wallMs), 2),
    totalReworks,
    meanReworks: meanOf(rows.map((r) => r.reworks), 4),
    costPerPassedTask: passed > 0 && totalUsd !== null ? round(totalUsd / passed, 6) : null,
    tokensPerPassedTask: passed > 0 && totalTokens !== null ? round(totalTokens / passed, 2) : null,
    savingsVsA: null,
  };
}

function computeSavings(summary, baseline) {
  if (!summary.runs || !baseline || !baseline.runs) return null;
  const diff = (baseVal, val, decimals = 6) =>
    baseVal !== null && val !== null ? round(baseVal - val, decimals) : null;
  const pct = (baseVal, val) =>
    baseVal !== null && val !== null && baseVal > 0 ? round(((baseVal - val) / baseVal) * 100, 2) : null;

  return {
    usd: diff(baseline.meanUsd, summary.meanUsd, 6),
    usdPct: pct(baseline.meanUsd, summary.meanUsd),
    tokens: diff(baseline.meanTokens, summary.meanTokens, 2),
    tokensPct: pct(baseline.meanTokens, summary.meanTokens),
    minutes: diff(baseline.meanMinutes, summary.meanMinutes, 4),
    minutesPct: pct(baseline.meanMinutes, summary.meanMinutes),
    costPerPassedTask: diff(baseline.costPerPassedTask, summary.costPerPassedTask, 6),
    costPerPassedTaskPct: pct(baseline.costPerPassedTask, summary.costPerPassedTask),
  };
}

function summarizeByArm(rows) {
  const out = {};
  for (const arm of ARMS) {
    out[arm] = summarizeArmRows(arm, rows.filter((r) => r.arm === arm));
  }
  const baseline = out.A;
  for (const arm of ARMS) {
    out[arm].savingsVsA = computeSavings(out[arm], baseline);
  }
  return out;
}

function mapDashboardStatus(row) {
  if (row.status === 'passed') return 'done';
  if (row.status === 'error') return 'failed';
  return row.status || 'pending';
}

function detectOutputSummary(row, score) {
  if (score?.output) return score.output;
  if (!row.folder || row.status === 'dry-run' || !fs.existsSync(row.folder)) return '';
  const facts = loadFacts(row.task);
  if (facts?.output && fs.existsSync(path.join(row.folder, facts.output))) {
    return facts.output;
  }
  const answerFile = path.join(row.folder, '.bench', 'answer.txt');
  if (fs.existsSync(answerFile)) {
    const text = fs.readFileSync(answerFile, 'utf8').trim().replace(/\s+/g, ' ');
    return text.length > 160 ? text.slice(0, 157) + '...' : text;
  }
  return '';
}

function enrichRuns(rawRuns, scores) {
  return rawRuns.map((row) => {
    const score = scores[row.run] || null;
    const pass = score && typeof score.pass === 'boolean' ? score.pass : row.pass ?? null;
    const critic = score?.critic ?? null;
    const blind = score?.blind ?? null;
    const quality = computeEffectiveQuality(score);
    return {
      ...row,
      armName: ARM_NAMES[row.arm] || row.arm,
      phase: TASK_PHASES[row.task] || '',
      dashStatus: mapDashboardStatus(row),
      pass,
      quality,
      critic,
      blind,
      minutes: round(row.minutes, 4),
      output: detectOutputSummary(row, score),
      notes: score?.notes || row.error || '',
    };
  });
}

function toDashboardRuns(runs) {
  return [...runs]
    .sort((a, b) =>
      sortTaskIds(a.task, b.task) ||
      (a.repeat ?? 0) - (b.repeat ?? 0) ||
      ARMS.indexOf(a.arm) - ARMS.indexOf(b.arm)
    )
    .map((r) => ({
      run: r.run,
      task: r.task,
      size: r.size,
      kind: r.kind,
      arm: r.arm,
      armName: r.armName,
      repeat: r.repeat,
      phase: r.phase,
      status: r.dashStatus,
      pass: r.pass,
      quality: r.quality,
      critic: r.critic,
      blind: r.blind,
      tokens: r.tokens,
      usd: r.usd,
      minutes: r.minutes,
      reworks: r.reworks,
      output: r.output,
      folder: r.folder,
      notes: r.notes,
    }));
}

function describeTaskCheck(task) {
  const facts = loadFacts(task.id);
  const parts = [];
  if (facts) {
    parts.push(task.kind === 'relative' ? 'facts gate' : 'fact checklist');
    if (facts.urls?.required) parts[parts.length - 1] += ' + real source';
  } else {
    parts.push('hidden test');
  }
  if (task.alsoRun?.length) parts.push(...task.alsoRun);
  if (task.kind === 'relative') parts.push('critic', 'blind rating');
  return parts.join(' + ');
}

function buildDashboardTasks() {
  const taskMap = loadAllTasks();
  const seedTasks = readJsonSafe(path.join(dashboardSeedDir, 'tasks.json'), []);
  const seedByTask = new Map(Array.isArray(seedTasks) ? seedTasks.map((t) => [t.task, t]) : []);

  return [...taskMap.values()].map((t) => {
    const seed = seedByTask.get(t.id);
    return {
      task: t.id,
      size: t.size,
      kind: t.kind,
      type: t.type,
      prompt: seed?.prompt || t.prompt,
      check: seed?.check || describeTaskCheck(t),
      phase: seed?.phase || TASK_PHASES[t.id] || '',
    };
  });
}

function buildDashboardPhases(allRuns) {
  const seedPhases = readJsonSafe(path.join(dashboardSeedDir, 'phases.json'), []);
  const seedByPhase = new Map(Array.isArray(seedPhases) ? seedPhases.map((p) => [p.phase, p]) : []);
  const liveRuns = allRuns.filter((r) => r.status !== 'dry-run');
  const hasDryRuns = allRuns.some((r) => r.status === 'dry-run');

  const statuses = new Map();
  statuses.set('P0', hasDryRuns || liveRuns.length > 0 ? 'done' : 'next');

  for (const def of DEFAULT_PHASE_DEFS.slice(1, 5)) {
    const expectedRuns = def.tasks.length * ARMS.length;
    const phaseRuns = liveRuns.filter((r) => def.tasks.includes(r.task));
    const finishedKeys = new Set(
      phaseRuns.filter((r) => r.status === 'passed' || r.status === 'failed').map((r) => `${r.task}:${r.arm}`)
    );
    if (finishedKeys.size >= expectedRuns) {
      statuses.set(def.phase, 'done');
    } else if (phaseRuns.length > 0) {
      statuses.set(def.phase, 'running');
    } else {
      const prevIdx = DEFAULT_PHASE_DEFS.findIndex((p) => p.phase === def.phase) - 1;
      const prevStatus = statuses.get(DEFAULT_PHASE_DEFS[prevIdx].phase);
      statuses.set(def.phase, prevStatus === 'done' ? 'next' : 'planned');
    }
  }

  const relTasks = ['M3', 'M4', 'L1', 'L2'];
  const relLive = liveRuns.filter((r) => relTasks.includes(r.task));
  const relLiveRunIds = new Set(relLive.map((r) => r.run));
  const relScored = relLive.filter((r) => r.critic != null && r.blind != null);
  const relLiveKeys = relTasks
    .map((t) => readJsonSafe(path.join(KEYS_DIR, `${t}.json`), null))
    .filter((k) => k && Object.values(k.labels || {}).some((e) => relLiveRunIds.has(e.run)));
  const allRevealed = relTasks.every((t) => {
    const k = readJsonSafe(path.join(KEYS_DIR, `${t}.json`), null);
    return k && k.sealed === false && Object.values(k.labels || {}).some((e) => relLiveRunIds.has(e.run));
  });

  if (relLive.length >= relTasks.length * ARMS.length && relScored.length >= relLive.length && allRevealed) {
    statuses.set('P5', 'done');
  } else if (relLive.length > 0 && (relScored.length > 0 || relLiveKeys.length > 0)) {
    statuses.set('P5', 'running');
  } else {
    statuses.set('P5', statuses.get('P4') === 'done' ? 'next' : 'planned');
  }

  statuses.set('P6', statuses.get('P5') === 'done' ? 'next' : 'planned');

  return DEFAULT_PHASE_DEFS.map((def) => {
    const seed = seedByPhase.get(def.phase);
    return {
      phase: def.phase,
      what: seed?.what || def.what,
      spend: seed?.spend || def.spend,
      status: statuses.get(def.phase) || 'planned',
    };
  });
}

function buildResults(activeRuns, dryRunOnly) {
  const sizes = ['S', 'M', 'L'];
  const kinds = ['absolute', 'relative'];
  const taskIds = [...new Set(activeRuns.map((r) => r.task))].sort(sortTaskIds);

  const bySize = {};
  for (const size of sizes) {
    bySize[size] = summarizeByArm(activeRuns.filter((r) => r.size === size));
  }

  const byKind = {};
  for (const kind of kinds) {
    byKind[kind] = summarizeByArm(activeRuns.filter((r) => r.kind === kind));
  }

  const byTaskArm = {};
  for (const taskId of taskIds) {
    byTaskArm[taskId] = summarizeByArm(activeRuns.filter((r) => r.task === taskId));
  }

  return {
    generatedAt: new Date().toISOString(),
    dryRunOnly,
    totalRuns: activeRuns.length,
    scoredRuns: activeRuns.filter((r) => typeof r.quality === 'number' && Number.isFinite(r.quality)).length,
    tasks: taskIds,
    arms: ARMS,
    byArm: summarizeByArm(activeRuns),
    bySize,
    byKind,
    byTaskArm,
  };
}

// Fill gaps in a scored row from the run's own .bench/metrics.json.
function withMetrics(row) {
  if (!row.folder) return row;
  const metrics = readJsonSafe(path.join(row.folder, '.bench', 'metrics.json'), null);
  if (!metrics || typeof metrics !== 'object') return row;
  const out = { ...row };
  for (const key of ['tokens', 'usd', 'wallMs']) {
    if ((out[key] === null || out[key] === undefined) && Number.isFinite(metrics[key])) out[key] = metrics[key];
  }
  if ((out.minutes === null || out.minutes === undefined) && Number.isFinite(out.wallMs)) out.minutes = out.wallMs / 60000;
  if (out.reworks === undefined || out.reworks === null) out.reworks = 0;
  return out;
}

// bench/raw.jsonl (bench-task.js) wins over older rows from bench/out/raw.jsonl (bench.js).
function loadRawRuns(includeDryRun) {
  const byRun = new Map();
  if (fs.existsSync(RAW_FILE)) {
    for (const row of readRawRuns(RAW_FILE)) {
      if (row.status !== 'dry-run' || includeDryRun) byRun.set(row.run, row);
    }
  }
  if (fs.existsSync(taskRawFile)) {
    for (const row of readRawRuns(taskRawFile)) byRun.set(row.run, row);
  }
  return [...byRun.values()].map(withMetrics);
}

function runWorkerUsage(script) {
  try {
    const res = spawnSync(process.execPath, [path.join(__dirname, script), 'usage'], {
      encoding: 'utf8', timeout: 45000, windowsHide: true,
    });
    if (res.status !== 0) return null;
    const value = JSON.parse(res.stdout.trim().split('\n').pop());
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

// Same row shape as the seeded limits.json. Meters that cannot be read keep their old rows.
function buildLimits(previous) {
  const old = Array.isArray(previous) ? previous : [];
  const checkedAt = new Date().toISOString();
  const rows = [];
  for (const [meter, script] of [['Codex', 'codex.js'], ['agy', 'agy.js']]) {
    const usage = runWorkerUsage(script);
    for (const [key, window] of [['fiveHour', '5 hours'], ['week', 'Week']]) {
      const w = usage?.[key];
      if (w && Number.isFinite(w.usedPct)) {
        rows.push({ meter, window, usedPct: w.usedPct, resetsAt: w.resetsAt || '', checkedAt });
      } else {
        const prev = old.find((r) => r.meter === meter && r.window === window);
        if (prev) rows.push(prev);
      }
    }
  }
  const claude = old.filter((r) => r.meter === 'Claude');
  return [...claude, ...rows];
}

// Keep dashboard rows from earlier hand entry that this run has no data for.
function mergeDashboardRuns(fresh, previous) {
  const seen = new Set(fresh.map((r) => r.run));
  const kept = (Array.isArray(previous) ? previous : []).filter((r) => r && r.run && !seen.has(r.run));
  return [...fresh, ...kept].sort((a, b) =>
    sortTaskIds(a.task, b.task) || (a.repeat ?? 0) - (b.repeat ?? 0) || ARMS.indexOf(a.arm) - ARMS.indexOf(b.arm));
}

function main() {
  const { values } = parseArgs({
    options: {
      'include-dry-run': { type: 'boolean' },
      'skip-limits': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });

  if (values.help) {
    console.log('Usage: node scripts/bench-aggregate.js [--include-dry-run] [--skip-limits]');
    console.log('Reads bench/raw.jsonl (plus older bench/out/raw.jsonl), <run>/.bench/metrics.json and bench/out/scores.json.');
    console.log('Writes bench/out/results.json, bench/out/dashboard/{runs,tasks,phases}.json,');
    console.log('and memory/bench-dashboard/{runs,limits}.json (limits from codex.js and agy.js usage).');
    return;
  }

  const rawRuns = loadRawRuns(Boolean(values['include-dry-run']));
  const scores = readScores();
  const enriched = enrichRuns(rawRuns, scores);
  const liveRuns = enriched.filter((r) => r.status !== 'dry-run');
  const dryRunOnly = liveRuns.length === 0 && enriched.length > 0;
  const activeRuns = values['include-dry-run'] ? enriched : liveRuns;

  const results = buildResults(activeRuns, dryRunOnly);
  const dashRuns = toDashboardRuns(activeRuns);
  const dashTasks = buildDashboardTasks();
  const dashPhases = buildDashboardPhases(enriched);

  writeJsonFile(resultsFile, results);
  writeJsonFile(path.join(dashboardOutDir, 'runs.json'), dashRuns);
  writeJsonFile(path.join(dashboardOutDir, 'tasks.json'), dashTasks);
  writeJsonFile(path.join(dashboardOutDir, 'phases.json'), dashPhases);

  const runsFile = path.join(dashboardSeedDir, 'runs.json');
  const limitsFile = path.join(dashboardSeedDir, 'limits.json');
  const published = mergeDashboardRuns(dashRuns, readJsonSafe(runsFile, []));
  writeJsonFile(runsFile, published);
  const limits = values['skip-limits']
    ? readJsonSafe(limitsFile, [])
    : buildLimits(readJsonSafe(limitsFile, []));
  writeJsonFile(limitsFile, limits);

  console.log(`Aggregated ${activeRuns.length} runs (${dryRunOnly ? 'dry-run' : 'live'}) -> ${path.relative(REPO_DIR, resultsFile)}`);
  console.log(`Dashboard written (${dashRuns.length} runs, ${dashTasks.length} tasks, ${dashPhases.length} phases) -> ${path.relative(REPO_DIR, dashboardOutDir)}`);
  console.log(`Published ${published.length} runs and ${limits.length} limit rows -> ${path.relative(REPO_DIR, dashboardSeedDir)}`);
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
