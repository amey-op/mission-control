'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { entries, summarizeTranscript } = require('./bench-metrics');

const idleMs = 30 * 60_000;
const unknownProject = 'Unknown project';
const workerRule = 'Rules: do not run git. Edit only the files named. End with a short report: files changed, checks run.';
const sources = ['claudeLead', 'claudeWorkers', 'codex', 'agy'];
const codexKinds = ['mcWorker', 'direct'];
const tokenFields = ['input', 'cacheRead', 'cacheWrite', 'output'];
const fableModel = 'claude-fable-5-2';

function normalizeFolder(folder) {
  const slashes = folder.trim().replace(/^"(.*)"$/, '$1').replaceAll('\\', '/').toLowerCase();
  const normalized = path.posix.normalize(slashes).replace(/(?<!:)\/$/, '') || '/';
  return slashes.startsWith('//') ? '/' + normalized : normalized;
}

function projectKey(folder) {
  if (typeof folder !== 'string' || !folder.trim()) return unknownProject;
  const project = normalizeFolder(folder);
  const temporary = normalizeFolder(os.tmpdir());
  if (project === temporary || project.startsWith(temporary + '/') ||
      /(?:^|\/)(bench-runs|temp|tmp|scratch-workspaces)(?:\/|$)/.test(project) ||
      /^(?:\/private)?\/var\/folders\/[^/]+\/[^/]+\/t(?:\/|$)/.test(project)) return 'benchmarks';
  return project;
}

const encodeFolder = folder => folder.replace(/[^a-zA-Z0-9-]/g, '-').toLowerCase();

function decodeFolder(slug, folders) {
  if (folders.has(slug.toLowerCase())) return folders.get(slug.toLowerCase());
  try {
    const decoded = decodeURIComponent(slug);
    if (decoded !== slug) return decoded;
  } catch { /* Older folder names use dash substitution. */ }
  if (/(?:^|-)(bench-runs|scratch-workspaces)(?:-|$)/i.test(slug)) return 'benchmarks';
  const drive = /^([a-z])--/i.exec(slug);
  return (drive ? `${drive[1]}:/` + slug.slice(3) : slug).replaceAll('-', '/');
}

function* filesIn(folder, recursive = false) {
  for (const entry of entries(folder)) {
    const file = path.join(folder, entry.name);
    if (entry.isFile() && entry.name.endsWith('.jsonl')) yield file;
    if (recursive && entry.isDirectory()) yield* filesIn(file, true);
  }
}

function* rows(file) {
  for (const [index, line] of fs.readFileSync(file, 'utf8').split('\n').entries()) {
    if (!line.trim()) continue;
    let record;
    try { record = JSON.parse(line); } catch { continue; }
    if (record && typeof record === 'object') yield [record, index + 1];
  }
}

const count = value => Number.isFinite(value) && value >= 0 ? value : 0;
const tokenCount = usage => tokenFields.reduce((sum, key) => sum + usage[key], 0);
const emptyUsage = () => ({ input: 0, cacheRead: 0, cacheWrite: 0, output: 0, tokens: 0, usd: 0 });
const opusUsd = ({ input, cacheRead, cacheWrite, output, cacheWrite1h = 0 }) =>
  4 * (input + 0.05 * cacheRead + 1.25 * cacheWrite + 0.75 * cacheWrite1h + 5 * output) / 1_000_000;
const fableUsd = ({ input, cacheRead, cacheWrite, output, cacheWrite1h }) =>
  (8 * input + 0.8 * cacheRead + 10 * (cacheWrite - cacheWrite1h) + 16 * cacheWrite1h + 40 * output) / 1_000_000;

function addUsage(target, sample, usd) {
  for (const key of tokenFields) target[key] += sample[key];
  target.tokens = tokenCount(target);
  target.usd = target.usd === null || usd === null ? null : target.usd + usd;
}

function addModel(models, model, sample) {
  if (tokenCount(sample)) addUsage(models[model] ??= emptyUsage(), sample, sample.usd);
}

function claudeSample(usage) {
  return {
    input: count(usage.input_tokens), output: count(usage.output_tokens),
    cacheRead: count(usage.cache_read_input_tokens), cacheWrite: count(usage.cache_creation_input_tokens),
    cacheWrite1h: count(usage.cache_creation?.ephemeral_1h_input_tokens),
  };
}

function scanClaude(file, start, folders) {
  const times = [];
  const ids = new Set();
  const messages = new Map();
  let cwd;
  for (const [record, line] of rows(file)) {
    if (!cwd && typeof record.cwd === 'string' && record.cwd.trim()) cwd = record.cwd;
    const time = Date.parse(record.timestamp);
    if (start !== -Infinity && !(time >= start)) continue;
    if (Number.isFinite(time)) times.push(time);
    if (record.type !== 'assistant' || !record.message || record.message.model === '<synthetic>') continue;
    const { model, usage } = record.message;
    const id = record.message.id || record.uuid || `${file}:${line}`;
    ids.add(id);
    if (usage) messages.set(id, { model: model || 'unknown', usage: claudeSample(usage) });
  }
  if (cwd) folders.set(encodeFolder(cwd), cwd);
  return { file, cwd, times, ids, messages };
}

function claudeMetrics(file, start) {
  const stages = start === -Infinity ? undefined : [{ startedAt: new Date(start).toISOString() }];
  return summarizeTranscript({ file }, 'unknown', {}, stages, () => [{ byTier: {}, last: -Infinity }]).metrics;
}

function priceFable(models, messages) {
  if (models[fableModel]) {
    models[fableModel].usd = 0;
    for (const { model, usage } of messages) {
      if (model === fableModel) models[fableModel].usd += fableUsd(usage);
    }
  }
  return models;
}

// The native summary prices full transcripts. Only overlaps in split-project sessions need a subtraction.
function duplicateUsd(model, usage) {
  if (model === fableModel) return fableUsd(usage);
  const family = model.replace(/^claude-/, '');
  const { input, output, cacheRead, cacheWrite, cacheWrite1h } = usage;
  if (family === 'opus' || family.startsWith('opus-5-5')) return opusUsd(usage);
  let rate;
  if (family.startsWith('opus')) rate = /^opus-4(?:-[01](?:-|$)|$|-\d{8}$)/.test(family) ? 15 : 5;
  if (family.startsWith('sonnet')) rate = /^sonnet-4(?:-|$)/.test(family) ? 3 : 2;
  if (family.startsWith('haiku')) rate = family.startsWith('haiku-5-5') ?
    (input + cacheRead + cacheWrite > 100_000 ? 0.5 : 0.1) : 1;
  if (rate === undefined) return null;
  const cacheFactor = family === 'sonnet' || /^sonnet-5-5(?:-|$)/.test(family) ? 0.05 : 0.1;
  return rate * (input + 5 * output + cacheFactor * cacheRead + 1.25 * cacheWrite + 0.75 * cacheWrite1h) / 1_000_000;
}

function collectClaude(root, start, getProject, folders) {
  const sessions = [];
  for (const { name } of entries(root).filter(entry => entry.isDirectory())) {
    const folder = path.join(root, name);
    const mains = new Map([...filesIn(folder)].map(file => [path.basename(file, '.jsonl'), file]));
    const ids = new Set([...mains.keys(), ...entries(folder).filter(entry => entry.isDirectory()).map(entry => entry.name)]);
    for (const id of ids) {
      const main = mains.has(id) ? scanClaude(mains.get(id), start, folders) : null;
      const workers = [...filesIn(path.join(folder, id, 'subagents'))].map(file => scanClaude(file, start, folders));
      if (main || workers.length) sessions.push({ name, main, workers });
    }
  }
  for (const { name, main, workers } of sessions) {
    const fallback = decodeFolder(name, folders);
    const lead = main && (main.times.length || main.ids.size) ? getProject(main.cwd || fallback) : null;
    if (lead) lead.times.claudeLead.push(...main.times);
    const selected = new Map();
    for (const worker of workers) {
      if (!worker.times.length && !worker.messages.size) continue;
      worker.project = getProject(worker.cwd || fallback);
      worker.project.times.claudeWorkers.push(...worker.times);
      for (const [id, message] of worker.messages) {
        if (main?.messages.has(id) || selected.get(id)?.lead) continue;
        selected.set(id, { worker, message, lead: main?.ids.has(id) });
      }
    }
    const leadCopies = [];
    const workerMessages = [];
    for (const { worker, message, lead: isLead } of selected.values()) {
      if (isLead) {
        leadCopies.push(message);
      } else {
        workerMessages.push(message);
        worker.project.workerOpusUsd += opusUsd(message.usage);
      }
    }
    const metrics = lead ? claudeMetrics(main.file, start) : null;
    if (lead) {
      const usage = combineModels(priceFable(metrics.lead.byModel, [...main.messages.values(), ...leadCopies]));
      addUsage(lead.claudeLead, usage, usage.usd);
    }
    if (lead && workers.every(worker => !worker.project || worker.project === lead)) {
      for (const tier of Object.values(metrics.workers.byTier)) {
        for (const [model, sample] of Object.entries(priceFable(tier.byModel, workerMessages))) {
          addModel(lead.claudeWorkers, model, sample);
        }
      }
      continue;
    }
    for (const worker of workers) {
      if (!worker.project || !worker.messages.size) continue;
      const models = priceFable(claudeMetrics(worker.file, start).lead.byModel, worker.messages.values());
      for (const [id, { model, usage }] of worker.messages) {
        if (!tokenCount(usage) || selected.get(id)?.worker === worker && !selected.get(id).lead) continue;
        const cost = duplicateUsd(model, usage);
        const subtraction = Object.fromEntries(tokenFields.map(key => [key, -usage[key]]));
        addUsage(models[model], subtraction, cost === null ? null : -cost);
      }
      for (const [model, sample] of Object.entries(models)) addModel(worker.project.claudeWorkers, model, sample);
    }
  }
}

function combineModels(models) {
  const total = emptyUsage();
  for (const sample of Object.values(models)) addUsage(total, sample, sample.usd);
  return total;
}

const emptyCodex = () => ({ ...emptyUsage(), sessions: 0, meteredSessions: 0, reasoningOutput: 0 });

function codexSample(usage) {
  if (!Number.isFinite(usage?.input_tokens) || !Number.isFinite(usage?.output_tokens)) return null;
  // Cached input and reasoning output are already included in the Codex totals.
  const cacheRead = Math.min(count(usage.cached_input_tokens), count(usage.input_tokens));
  return { input: count(usage.input_tokens) - cacheRead, cacheRead, cacheWrite: 0,
    output: count(usage.output_tokens), reasoningOutput: count(usage.reasoning_output_tokens) };
}

function collectCodex(root, start, getProject) {
  const sessions = new Map();
  for (const file of filesIn(root, true)) {
    let meta, metaTime, usage, usageTime, eventPrompt, responsePrompt;
    const times = [];
    for (const [record] of rows(file)) {
      const p = record.payload;
      if (record.type === 'session_meta') {
        meta = p;
        metaTime = Date.parse(p?.timestamp ?? record.timestamp);
        if (start !== -Infinity && !(metaTime >= start)) break;
      }
      const time = record.type === 'session_meta' ? metaTime : Date.parse(record.timestamp);
      if (Number.isFinite(time)) times.push(time);
      if (record.type === 'event_msg' && p?.type === 'user_message') eventPrompt ??= p.message;
      if (record.type === 'response_item' && p?.role === 'user' && responsePrompt === undefined) {
        responsePrompt = p.content?.find?.(item => item?.type === 'input_text' &&
          typeof item.text === 'string' && item.text.trimEnd().endsWith(workerRule))?.text;
      }
      if (record.type === 'event_msg' && p?.type === 'token_count') {
        const sample = codexSample(p.info?.total_token_usage);
        if (sample) {
          usage = sample;
          usageTime = Number.isFinite(time) ? time : metaTime;
        }
      }
    }
    if (!meta || start !== -Infinity && !(metaTime >= start)) continue;
    const prompt = eventPrompt ?? responsePrompt;
    const kind = (meta.source === 'exec' || meta.originator === 'codex_exec') &&
      typeof prompt === 'string' && prompt.trimEnd().endsWith(workerRule) ? 'mcWorker' : 'direct';
    const id = meta.id || file;
    const previous = sessions.get(id);
    if (!previous || usage && (!previous.usage || !(usageTime < previous.usageTime))) {
      sessions.set(id, { cwd: meta.cwd, kind, times, usage, usageTime });
    }
    if (previous) sessions.get(id).times = times.concat(previous.times);
  }
  for (const { cwd, kind, times, usage } of sessions.values()) {
    const project = getProject(cwd);
    project.times.codex.push(...times);
    const bucket = project.codex[kind];
    bucket.sessions++;
    if (!usage) continue;
    bucket.meteredSessions++;
    bucket.reasoningOutput += usage.reasoningOutput;
    addUsage(bucket, usage, opusUsd(usage));
  }
}

function agyWorkingDir(call) {
  let args = call?.args;
  if (typeof args === 'string') {
    try { args = JSON.parse(args); } catch { return undefined; }
  }
  return args?.Cwd || args?.cwd || args?.working_directory;
}

function collectAgy(root, start, getProject) {
  const sessions = new Map();
  for (const { name } of entries(root).filter(entry => entry.isDirectory() && entry.name.startsWith('antigravity'))) {
    const app = path.join(root, name);
    const logged = new Set();
    for (const entry of entries(path.join(app, 'brain')).filter(entry => entry.isDirectory())) {
      const file = path.join(app, 'brain', entry.name, '.system_generated', 'logs', 'transcript.jsonl');
      if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) continue;
      logged.add(entry.name);
      const times = [];
      const steps = new Map();
      let cwd, briefFolder, toolFolder;
      for (const [record, line] of rows(file)) {
        const time = Date.parse(record.created_at ?? record.timestamp);
        if (typeof record.cwd === 'string' && record.cwd.trim()) cwd ??= record.cwd;
        if (record.type === 'USER_INPUT' && typeof record.content === 'string') {
          briefFolder ??= /^Project folder: (.+?)\. Work ONLY inside it;/m.exec(record.content)?.[1];
        }
        for (const call of Array.isArray(record.tool_calls) ? record.tool_calls : []) toolFolder ||= agyWorkingDir(call);
        if (start !== -Infinity && !(time >= start)) continue;
        if (Number.isFinite(time)) times.push(time);
        if (record.type !== 'PLANNER_RESPONSE') continue;
        const split = [record.input_tokens, record.cache_read_tokens, record.cache_write_tokens, record.output_tokens];
        const tokens = record.total_tokens ?? (split.some(Number.isFinite) ? split.reduce((sum, value) => sum + count(value), 0) : null);
        if (Number.isFinite(tokens)) steps.set(record.step_index ?? line, tokens);
      }
      if (start !== -Infinity && !times.length) continue;
      const tokens = steps.size ? [...steps.values()].reduce((sum, value) => sum + value, 0) : null;
      const previous = sessions.get(entry.name);
      if (!previous?.times.length || tokens !== null) {
        sessions.set(entry.name, { cwd: cwd || briefFolder || toolFolder || previous?.cwd, times, tokens });
      }
    }
    for (const entry of entries(path.join(app, 'conversations'))) {
      if (!entry.isFile() || !/\.(db|pb)$/.test(entry.name)) continue;
      const id = path.parse(entry.name).name;
      const file = path.join(app, 'conversations', entry.name);
      if (!logged.has(id) && !sessions.has(id) && fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs >= start) {
        sessions.set(id, { times: [], tokens: null });
      }
    }
  }
  for (const { cwd, times, tokens } of sessions.values()) {
    const project = getProject(cwd);
    project.times.agy.push(...times);
    project.agy.sessions++;
    if (tokens !== null) {
      project.agy.meteredSessions++;
      project.agy.tokens = (project.agy.tokens ?? 0) + tokens;
    }
  }
}

function activeTime(times) {
  times.sort((a, b) => a - b);
  let active = 0;
  for (let i = 1; i < times.length; i++) {
    const gap = times[i] - times[i - 1];
    if (gap <= idleMs) active += gap;
  }
  return active;
}

function newProject(project) {
  return { project, claudeLead: emptyUsage(), claudeWorkers: Object.create(null), workerOpusUsd: 0,
    codex: { mcWorker: emptyCodex(), direct: emptyCodex() }, agy: { sessions: 0, meteredSessions: 0, tokens: null },
    times: Object.fromEntries(sources.map(source => [source, []])),
    activeMs: Object.fromEntries(sources.map(source => [source, 0])),
  };
}

function summarizeProject({ times, workerOpusUsd, ...project }) {
  const claudeWorkersTotal = combineModels(project.claudeWorkers);
  const { claudeLead, agy, codex } = project;
  const codexTokens = codex.mcWorker.tokens + codex.direct.tokens;
  const codexOpusUsd = codex.mcWorker.usd + codex.direct.usd;
  return { ...project, claudeWorkersTotal,
    codex: Object.fromEntries(codexKinds.map(kind => {
      const { usd, ...usage } = codex[kind];
      return [kind, { ...usage, opusEquivalentUsd: usd }];
    })),
    totalTokens: claudeLead.tokens + claudeWorkersTotal.tokens + codexTokens + (agy.tokens ?? 0),
    actualClaudeUsd: claudeLead.usd === null || claudeWorkersTotal.usd === null ? null : claudeLead.usd + claudeWorkersTotal.usd,
    estimatedOpusSoloUsd: claudeLead.usd === null ? null : claudeLead.usd + workerOpusUsd + codexOpusUsd,
  };
}

function buildReport({ home = os.homedir(), since } = {}) {
  const start = since === undefined ? -Infinity : Date.parse(since);
  if (since !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(since) || !Number.isFinite(start) ||
      new Date(start).toISOString().slice(0, 10) !== since)) throw new Error('--since requires a valid YYYY-MM-DD date');
  const projects = new Map();
  const workspace = path.resolve(__dirname, '..');
  const folders = new Map([[encodeFolder(workspace), workspace]]);
  const getProject = folder => {
    const project = projectKey(folder);
    if (typeof folder === 'string' && (path.posix.isAbsolute(folder) || path.win32.isAbsolute(folder))) {
      folders.set(encodeFolder(folder), folder);
    }
    if (!projects.has(project)) projects.set(project, newProject(project));
    return projects.get(project);
  };
  collectCodex(path.join(home, '.codex', 'sessions'), start, getProject);
  collectAgy(path.join(home, '.gemini'), start, getProject);
  collectClaude(path.join(home, '.claude', 'projects'), start, getProject, folders);
  const totals = newProject('Totals');
  for (const project of projects.values()) {
    addUsage(totals.claudeLead, project.claudeLead, project.claudeLead.usd);
    for (const [model, sample] of Object.entries(project.claudeWorkers)) addModel(totals.claudeWorkers, model, sample);
    totals.workerOpusUsd += project.workerOpusUsd;
    for (const kind of codexKinds) {
      const usage = project.codex[kind];
      const total = totals.codex[kind];
      addUsage(total, usage, usage.usd);
      for (const key of ['sessions', 'meteredSessions', 'reasoningOutput']) total[key] += usage[key];
    }
    totals.agy.sessions += project.agy.sessions;
    totals.agy.meteredSessions += project.agy.meteredSessions;
    if (project.agy.tokens !== null) totals.agy.tokens = (totals.agy.tokens ?? 0) + project.agy.tokens;
    for (const source of sources) {
      project.activeMs[source] = activeTime(project.times[source]);
      totals.activeMs[source] += project.activeMs[source];
    }
  }
  return { since: since ?? null, projects: [...projects.values()].map(summarizeProject)
    .sort((a, b) => b.totalTokens - a.totalTokens || a.project.localeCompare(b.project)), totals: summarizeProject(totals) };
}

const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;',
  '"': '&quot;', "'": '&#39;' })[char]);
const number = value => value.toLocaleString('en-US');
const usd = value => value === null ? 'Unavailable' : `$${value.toFixed(4)}`;
const duration = ms => ms >= 3_600_000 ? `${(ms / 3_600_000).toFixed(1)} h` : `${(ms / 60_000).toFixed(1)} min`;

function renderHtml({ since, projects, totals }) {
  const heading = ['Project', 'Total tokens', 'Claude lead', 'Claude workers', 'Codex', 'Antigravity', 'Active time', 'Actual Claude', 'Estimated Opus-solo'];
  const maximum = Math.max(1, projects[0]?.totalTokens ?? 0);
  const usage = ({ tokens, usd: cost }) => `${number(tokens)} tokens <small>${usd(cost)}</small>`;
  const codex = ({ tokens, sessions, meteredSessions, opusEquivalentUsd }, label) => !sessions ? '' :
    `<div><b>${label}</b><small>${number(sessions)} sessions${meteredSessions > 0 && meteredSessions < sessions ?
      ` · ${number(sessions - meteredSessions)} without tokens` : ''}</small>${meteredSessions ?
      `${number(tokens)} tokens <small>${usd(opusEquivalentUsd)} Opus equivalent</small>` : '<small>Session count only</small>'}</div>`;
  const row = (project, total = false) => {
    const timeLabels = ['Lead', 'Claude workers', 'Codex', 'Antigravity'];
    const name = project.project.split('/').at(-1) || project.project;
    const folder = name === project.project ? escape(name) : `<b>${escape(name)}</b><small>${escape(project.project)}</small>`;
    const cells = [
      `${number(project.totalTokens)}${total ? '' : `<meter min="0" max="${maximum}" value="${project.totalTokens}" aria-hidden="true"></meter>`}`,
      project.claudeLead.tokens ? usage(project.claudeLead) : '—',
      Object.entries(project.claudeWorkers).sort(([a], [b]) => a.localeCompare(b))
        .map(([model, sample]) => `<div><b>${escape(model)}</b><small>${number(sample.tokens)} tokens · ${usd(sample.usd)}</small></div>`).join('') || '—',
      codex(project.codex.mcWorker, 'MC worker') + codex(project.codex.direct, 'Direct') || '—',
      project.agy.sessions ? `${number(project.agy.sessions)} sessions<small>${project.agy.tokens === null ? 'Session count only' :
        `${number(project.agy.tokens)} tokens · ${number(project.agy.meteredSessions)} metered`}</small>` : '—',
      sources.map((source, index) => `<small>${timeLabels[index]} · ${duration(project.activeMs[source])}</small>`).join(''),
      usd(project.actualClaudeUsd), usd(project.estimatedOpusSoloUsd),
    ];
    return `<tr role="row"><th scope="row" role="rowheader">${folder}</th>${cells.map((cell, index) =>
      `<td role="cell" data-label="${heading[index + 1]}"><div>${cell}</div></td>`).join('')}</tr>`;
  };
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Project usage report</title>
<style>
  *{box-sizing:border-box}body{margin:0;background:#f2f5f7;color:#182b36;font:15px/1.45 system-ui,sans-serif}
  main{max-width:1480px;margin:auto;padding:clamp(16px,3vw,36px)}h1{margin:0 0 10px;font-size:clamp(25px,4vw,36px)}
  p{max-width:92ch;margin:0 0 13px}table{width:100%;table-layout:fixed;border-collapse:collapse;background:#fff;font-size:14px}
  th,td{text-align:left;vertical-align:top;padding:9px;border-bottom:1px solid #d6e1e7;overflow-wrap:anywhere}
  thead th{background:#203c4b;color:#fff}thead th:first-child{width:17%}thead th:nth-child(4){width:15%}
  thead th:nth-child(5),thead th:nth-child(7){width:12%}thead th:nth-child(8),thead th:nth-child(9){width:9%}
  tbody tr:nth-child(even){background:#f8fafb}tfoot{background:#e2edf3;font-weight:650}
  b,small{display:block}small{color:#435b68}th small{font-weight:400}td div+div{margin-top:7px}
  meter{display:block;width:100%;height:10px;margin-top:5px;accent-color:#1a796b}
  @media(max-width:1000px){
    table,tbody,tfoot,tr{display:block}table{background:transparent}thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
    tbody tr,tfoot tr{margin-bottom:12px;background:white;border:1px solid #d6e1e7;border-radius:8px;padding:4px 12px}
    tbody tr:nth-child(even){background:white}tfoot tr{background:#e2edf3}th[scope=row]{display:block;padding:9px 0}
    td{display:grid;grid-template-columns:minmax(0,42%) minmax(0,1fr);gap:8px;padding:6px 0}
    td:before{content:attr(data-label);font-weight:600}td:last-child{border:0}
  }
</style>
<main><h1>Project usage report</h1>
<p>${since ? `Since ${escape(since)} (UTC). Codex sessions are selected by start date. ` : ''}Codex runs on your plan. Its tokens are shown with an Opus 5.5 equivalent. The solo estimate adds logged Claude lead cost to Claude worker and Codex tokens at Opus 5.5 rates.</p>
<p>Active time adds consecutive event gaps of up to 30 minutes per project and source. Antigravity sessions without logged tokens are counted by session.</p>
${projects.length ? '' : '<p>No usage logs matched.</p>'}
<table role="table" aria-label="Usage by project"><thead role="rowgroup"><tr role="row">${heading.map(label => `<th scope="col" role="columnheader">${label}</th>`).join('')}</tr></thead>
<tbody role="rowgroup">${projects.map(project => row(project)).join('')}</tbody><tfoot role="rowgroup">${row(totals, true)}</tfoot></table></main></html>`;
}

if (require.main === module) {
  try {
    const { values } = parseArgs({ options: { since: { type: 'string' }, json: { type: 'boolean' } } });
    const report = buildReport({ since: values.since });
    if (values.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      const output = path.resolve(__dirname, '../memory/bench-dashboard/project-report.html');
      fs.mkdirSync(path.dirname(output), { recursive: true });
      fs.writeFileSync(output, renderHtml(report), 'utf8');
      console.log(output);
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { buildReport, renderHtml };
