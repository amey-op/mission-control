'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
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

function* jsonLines(file) {
  for (const [index, line] of fs.readFileSync(file, 'utf8').split('\n').entries()) {
    let record;
    try { record = JSON.parse(line); } catch { continue; }
    yield [record, index + 1];
  }
}

const leadAliases = new Map([['opus', 'opus-5-5'], ['sonnet', 'sonnet-5-5']]);

// Standard API rates per million tokens.
// https://platform.claude.com/docs/en/about-claude/pricing
function estimate(model, usage) {
  const family = leadAliases.get(model) ?? model.replace(/^claude-/, '');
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

function summarizeUsage(messages) {
  const byModel = Object.create(null);
  let tokens = 0;
  let usd = 0;
  for (const { model, usage } of messages) {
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
  return { byModel, tokens, usd: tokens ? usd : null };
}

function summarizeTranscript(transcript, fallbackModel = 'unknown', externalByTier = {}) {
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
    for (const [record, lineNumber] of jsonLines(file)) {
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
      if (message.usage && message.model !== '<synthetic>' && (isMain || !usageByMessage.get(id)?.lead)) {
        const lead = mainMessages.has(id);
        usageByMessage.set(id, { lead, model: message.model || (lead ? fallbackModel : 'unknown'), usage: message.usage });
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

  const messages = [...usageByMessage.values()];
  const lead = summarizeUsage(messages.filter(message => message.lead));
  const workerMessages = new Map();
  for (const message of messages.filter(message => !message.lead)) {
    const tier = /^(?:claude-)?(opus|sonnet|haiku)(?:-|$)/.exec(message.model)?.[1] ?? 'claude';
    if (!workerMessages.has(tier)) workerMessages.set(tier, []);
    workerMessages.get(tier).push(message);
  }
  const claudeByTier = Object.fromEntries([...workerMessages].map(([tier, group]) => [tier, summarizeUsage(group)]));
  const workers = { byTier: { ...claudeByTier, ...externalByTier } };
  const meteredClaude = [lead, ...Object.values(claudeByTier)].filter(usage => usage.tokens > 0);
  const tokens = Object.values(workers.byTier).reduce((sum, usage) => sum + (usage.tokens ?? 0), lead.tokens);
  const usd = meteredClaude.length && meteredClaude.every(usage => usage.usd !== null) ?
    meteredClaude.reduce((sum, usage) => sum + usage.usd, 0) : null;
  const total = { tokens, usd };
  const { byModel } = summarizeUsage(messages);

  const dispatch = 'mcp__mission-control__dispatch';
  const tools = [...toolCalls.values()];
  return { answer: answerParts.join('\n'), metrics: {
    transcript: path.basename(transcript.file), transcriptMtimeMs: transcript.mtimeMs,
    lead, workers, total, byModel, tokens, usd,
    wallMs: Number.isFinite(first) ? last - first : null,
    turns: mainMessages.size,
    workerCalls: tools.filter(name => /^(Agent|Task|Worker|spawn_agent)$/i.test(name) || name === dispatch).length,
    missionControlDispatch: tools.includes(dispatch),
  } };
}

function externalTokens(usage) {
  if (Number.isFinite(usage)) return usage;
  if (Number.isFinite(usage?.total_tokens)) return usage.total_tokens;
  const counts = [usage?.input_tokens, usage?.output_tokens].filter(Number.isFinite);
  return counts.length ? counts.reduce((sum, count) => sum + count, 0) : null;
}

function* recentTranscripts(folder, since) {
  for (const entry of entries(folder)) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) yield* recentTranscripts(file, since);
    if (entry.isFile() && entry.name.endsWith('.jsonl') &&
        fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs >= since) yield file;
  }
}

// Both wrappers append this line to the brief.
const workerBriefRule = 'Rules: do not run git. Edit only the files named. End with a short report: files changed, checks run.';

function codexUsage(root, folder, since) {
  const sessions = new Map();
  for (const file of recentTranscripts(root, since)) {
    const rows = jsonLines(file);
    const [meta] = rows.next().value ?? [];
    if (meta?.type !== 'session_meta') continue;
    const { cwd, source, originator, id, timestamp } = meta.payload ?? {};
    if (typeof cwd !== 'string' || path.relative(folder, cwd) || (source !== 'exec' && originator !== 'codex_exec') ||
        Date.parse(timestamp ?? meta.timestamp) < since) continue;
    let tokens = null;
    let prompt;
    for (const [record] of rows) {
      if (record?.type === 'event_msg' && record.payload?.type === 'user_message') {
        prompt ??= record.payload.message;
      }
      const usage = record?.type === 'token_usage_record' ? record.payload?.thread_token_usage :
        record?.type === 'event_msg' && record.payload?.type === 'token_count' ?
          record.payload.info?.total_token_usage : null;
      tokens = externalTokens(usage) ?? tokens;
    }
    if (typeof prompt === 'string' && !prompt.trimEnd().endsWith(workerBriefRule)) continue;
    sessions.set(id || file, tokens);
  }
  return [...sessions.values()];
}

function agyUsage(root, folder, since, briefs) {
  const sessions = [];
  for (const entry of entries(root)) {
    if (!entry.isDirectory()) continue;
    const file = path.join(root, entry.name, '.system_generated', 'logs', 'transcript.jsonl');
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    if (!stat?.isFile() || stat.mtimeMs < since) continue;
    const rows = jsonLines(file);
    const [input] = rows.next().value ?? [];
    if (input?.type !== 'USER_INPUT' || !input.content || typeof input.content !== 'string' || Date.parse(input.created_at) < since) continue;
    const prompt = input.content;
    const workdir = /^Project folder: (.+?)\. Work ONLY inside it;/m.exec(prompt)?.[1];
    const truncated = input.truncated_fields?.includes('content');
    const matchesWorkdir = workdir && !path.relative(folder, workdir);
    const matchesBrief = prompt.trimEnd().endsWith(workerBriefRule) &&
      (matchesWorkdir || briefs.some(brief => prompt.startsWith(brief)));
    if (!matchesBrief && !(truncated && briefs.some(brief => brief.startsWith(prompt)))) continue;
    const steps = new Map();
    for (const [record, line] of rows) {
      if (record?.type !== 'PLANNER_RESPONSE') continue;
      const tokens = externalTokens(record);
      if (tokens !== null) steps.set(record.step_index ?? -line, tokens);
    }
    sessions.push(steps.size ? [...steps.values()].reduce((sum, tokens) => sum + tokens, 0) : null);
  }
  return sessions;
}

function externalWorkers(folder, startedAt, {
  tmpDir = os.tmpdir(),
  codexSessionsDir = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions'),
  agyBrainDir = path.join(os.homedir(), '.gemini', 'antigravity-cli', 'brain'),
} = {}) {
  const start = Date.parse(startedAt);
  const since = Number.isFinite(start) ? start : -Infinity;
  const suffix = `-${createHash('sha256').update(path.resolve(folder)).digest('hex').slice(0, 16)}.json`;
  const byTier = {};
  for (const tier of ['codex', 'agy']) {
    const statusDir = path.join(tmpDir, `mc-${tier}`);
    const statusFiles = entries(statusDir).filter(entry => entry.isFile() && entry.name.endsWith(suffix))
      .map(entry => path.join(statusDir, entry.name))
      .filter(file => fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs >= since);
    const reports = statusFiles.map(file => readJson(file, null));
    const briefs = tier === 'agy' ? statusFiles.map(file => file.slice(0, -5) + '.md')
      .filter(file => fs.statSync(file, { throwIfNoEntry: false })?.isFile())
      .map(file => fs.readFileSync(file, 'utf8').trim()).filter(Boolean) : [];
    const native = tier === 'codex' ? codexUsage(codexSessionsDir, folder, since) :
      agyUsage(agyBrainDir, folder, since, briefs);
    const runs = Math.max(native.length, reports.length);
    if (!runs) continue;
    const nativeCounts = native.filter(Number.isFinite);
    const reportCounts = reports.map(report => externalTokens(report?.tokens) ?? externalTokens(report?.usage))
      .filter(Number.isFinite);
    // Both sources can describe the same launches. Use the more complete token record.
    const counts = nativeCounts.length >= reportCounts.length ? nativeCounts : reportCounts;
    byTier[tier] = { runs, tokens: counts.length ? counts.reduce((sum, tokens) => sum + tokens, 0) : null,
      usd: null, status: 'external, not priced', unmeteredRuns: runs - counts.length };
  }
  return byTier;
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

module.exports = { entries, newestTranscript, summarizeTranscript, externalWorkers, readJson, grade };
