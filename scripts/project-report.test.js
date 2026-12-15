'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { buildReport, renderHtml } = require('./project-report');

const at = minute => new Date(Date.UTC(2026, 11, 10, 0, minute)).toISOString();
const message = (cwd, minute, id, model, usage) => ({ cwd, timestamp: at(minute), type: 'assistant', message: { id, model, usage } });
const event = (cwd, minute) => ({ cwd, timestamp: at(minute), type: 'user' });
const meta = (id, cwd, minute, source = 'cli') => ({ type: 'session_meta', timestamp: at(minute),
  payload: { id, cwd, timestamp: at(minute), source, originator: source === 'exec' ? 'codex_exec' : 'codex_cli' } });
const tokens = (minute, total) => ({ type: 'event_msg', timestamp: at(minute), payload: { type: 'token_count',
  info: total && { total_token_usage: total, last_token_usage: { input_tokens: 111, output_tokens: 222 } } } });
const prompt = (minute, message) => ({ type: 'event_msg', timestamp: at(minute), payload: { type: 'user_message', message } });
const marker = 'Rules: do not run git. Edit only the files named. End with a short report: files changed, checks run.';
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != ${expected}`);

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'project-report-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return {
    write(file, ...records) {
      const target = path.join(home, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, records.map(record => typeof record === 'string' ? record : JSON.stringify(record)).join('\n'));
    },
    report: since => buildReport({ home, since }),
  };
}

test('groups Claude by transcript cwd, resolves folder fallbacks and deduplicates shared messages', t => {
  const f = fixture(t);
  const cwd = 'C:\\Dev\\Alpha-App';
  const opus = 'claude-opus-5-5';
  const sonnet = 'claude-sonnet-5-5';
  const haiku = 'claude-haiku-5-5';
  const root = '.claude/projects/C--Dev-Alpha-App';
  f.write(`${root}/lead.jsonl`, message(cwd, 0, 'lead', opus, { input_tokens: 999 }), '{',
    message('c:/dev/ALPHA-app/', 1, 'lead', opus, { input_tokens: 100, output_tokens: 10 }));
  f.write(`${root}/lead/subagents/agent-a.jsonl`,
    message('c:/dev/other', 1, 'lead', opus, { input_tokens: 900 }),
    message('c:/dev/other', 2, 'shared-worker', sonnet, { input_tokens: 888 }),
    message('c:/dev/other', 3, 'haiku', haiku, { input_tokens: 110_000 }));
  f.write(`${root}/lead/subagents/agent-z.jsonl`, message(undefined, 4, 'shared-worker', sonnet,
    { input_tokens: 10, output_tokens: 2, cache_read_input_tokens: 20, cache_creation_input_tokens: 12,
      cache_creation: { ephemeral_1h_input_tokens: 4 } }));
  f.write('.claude/projects/C--dev-bench-runs-x/job.jsonl', message(undefined, 0, 'bench', opus, { input_tokens: 11 }));
  f.write('.claude/projects/C--unused/a.jsonl', message('C:/Users/Me/AppData/Local/Temp/job', 0, 'temp', opus, { input_tokens: 13 }));
  f.write('.claude/projects/%2Fhome%2Fme%2Fwith-dash/a.jsonl', message(undefined, 0, 'url', opus, { input_tokens: 17 }));

  const { projects, totals } = f.report();
  assert.deepEqual(projects.map(project => [project.project, project.totalTokens]),
    [['c:/dev/other', 110_000], ['c:/dev/alpha-app', 154], ['benchmarks', 24], ['/home/me/with-dash', 17]]);
  assert.deepEqual(Object.keys(projects[0].claudeWorkers), [haiku]);
  near(projects[0].actualClaudeUsd, 0.055);
  const alpha = projects[1];
  assert.equal(alpha.claudeLead.tokens, 110);
  assert.equal(alpha.claudeWorkers[sonnet].tokens, 44);
  near(alpha.actualClaudeUsd, 0.000678);
  near(alpha.estimatedOpusSoloUsd, 0.000756);
  assert.equal(totals.totalTokens, 110_195);
});

test('takes the last cumulative Codex count and recognizes the launcher prompt', t => {
  const f = fixture(t);
  const cwd = '/work/report';
  f.write('.codex/sessions/2026/12/10/mc.jsonl', meta('mc', cwd, 0, 'exec'), prompt(1, `Build it\n\n${marker}`),
    tokens(2, { input_tokens: 100, cached_input_tokens: 90, output_tokens: 5 }),
    tokens(3, { input_tokens: 200, cached_input_tokens: 125, output_tokens: 34, reasoning_output_tokens: 21 }), tokens(4, null));
  f.write('.codex/sessions/2026/12/10/direct.jsonl', meta('direct', '"/WORK/report/"', 5, 'exec'), prompt(6, 'Direct exec'),
    tokens(7, { input_tokens: 80, cached_input_tokens: 10, output_tokens: 4, reasoning_output_tokens: 2 }));
  f.write('.codex/sessions/2026/12/10/empty.jsonl', meta('empty', cwd, 8), prompt(9, marker));

  const { projects: [project], totals } = f.report();
  assert.deepEqual(project.codex.mcWorker, { input: 75, cacheRead: 125, cacheWrite: 0, output: 34,
    reasoningOutput: 21, tokens: 234, sessions: 1, meteredSessions: 1, opusEquivalentUsd: 0.001005 });
  assert.equal(project.codex.direct.tokens, 84);
  assert.equal(project.codex.direct.sessions, 2);
  assert.equal(project.codex.direct.meteredSessions, 1);
  assert.equal(project.totalTokens, 318);
  near(project.estimatedOpusSoloUsd, 0.001367);
  assert.deepEqual(totals.codex, project.codex);
});

test('prices Fable lead and worker tokens in benchmark and overall totals', t => {
  const f = fixture(t);
  const cwd = 'C:/dev/bench-runs/test';
  const fable = 'claude-fable-5-2';
  const root = '.claude/projects/C--dev-bench-runs-test';
  const lead = message(cwd, 0, 'lead', fable, { input_tokens: 100, output_tokens: 10,
    cache_read_input_tokens: 50, cache_creation_input_tokens: 20, cache_creation: { ephemeral_1h_input_tokens: 5 } });
  f.write(`${root}/split.jsonl`, lead, message(cwd, 1, 'lead-copy', fable));
  f.write(`${root}/split/subagents/worker.jsonl`, { ...lead, cwd: '/work/actual' },
    message('/work/actual', 1, 'lead-copy', fable, { output_tokens: 5 }),
    message('/work/actual', 2, 'worker', fable, { cache_read_input_tokens: 100 }));
  f.write(`${root}/same.jsonl`, event(cwd, 0));
  f.write(`${root}/same/subagents/worker.jsonl`, message(cwd, 1, 'worker', fable, { output_tokens: 100 }));

  const { projects: [bench, actual], totals } = f.report();
  assert.equal(bench.project, 'benchmarks');
  near(bench.claudeLead.usd, 0.00167);
  near(bench.claudeWorkers[fable].usd, 0.004);
  near(bench.estimatedOpusSoloUsd, 0.00367);
  assert.equal(actual.claudeWorkers[fable].tokens, 100);
  near(actual.claudeWorkers[fable].usd, 0.00008);
  near(totals.actualClaudeUsd, 0.00575);
  near(totals.estimatedOpusSoloUsd, 0.00369);
});

test('merges event timelines per project and source and drops gaps over 30 minutes', t => {
  const f = fixture(t);
  const cwd = '/work/report';
  const root = '.claude/projects/-work-report';
  f.write(`${root}/a.jsonl`, event(cwd, 70), event(cwd, 0), event(cwd, 1_440));
  f.write(`${root}/b.jsonl`, event(cwd, 10), event(cwd, 40), event(cwd, 101), event(cwd, 1_445));
  f.write(`${root}/a/subagents/one.jsonl`, event(cwd, 0), event(cwd, 31), event(cwd, 35));
  f.write('.codex/sessions/2026/12/10/a.jsonl', meta('a', cwd, 0), prompt(1, 'A'));
  f.write('.codex/sessions/2026/12/10/b.jsonl', meta('b', cwd, 31), prompt(62, 'B'));
  f.write('.codex/sessions/2026/12/11/c.jsonl', meta('c', cwd, 1_440), prompt(1_443, 'C'));

  const full = f.report();
  assert.deepEqual(full.totals.activeMs, { claudeLead: 75 * 60_000, claudeWorkers: 4 * 60_000, codex: 34 * 60_000, agy: 0 });
  const filtered = f.report('2026-12-11');
  assert.deepEqual(filtered.totals.activeMs, { claudeLead: 5 * 60_000, claudeWorkers: 0, codex: 3 * 60_000, agy: 0 });
  assert.equal(filtered.totals.codex.direct.sessions, 1);
  assert.throws(() => f.report('2026-02-30'), /valid YYYY-MM-DD/);
});

test('counts opaque Antigravity sessions and aggregates logged planner steps once', t => {
  const f = fixture(t);
  const agy = '.gemini/antigravity-cli';
  const cwd = '/work/<project>';
  f.write(`${agy}/brain/one/.system_generated/logs/transcript.jsonl`,
    { type: 'USER_INPUT', content: `Project folder: ${cwd}. Work ONLY inside it;`, created_at: at(0) },
    { type: 'PLANNER_RESPONSE', created_at: at(1), step_index: 1, total_tokens: 1000 },
    { type: 'PLANNER_RESPONSE', created_at: at(2), step_index: 1, input_tokens: 10, cache_read_tokens: 30, output_tokens: 5 });
  f.write(`${agy}/conversations/one.db`);
  f.write('.gemini/antigravity/conversations/two.db');

  const report = f.report();
  assert.deepEqual(report.projects[0].agy, { sessions: 1, meteredSessions: 1, tokens: 45 });
  assert.equal(report.projects[0].estimatedOpusSoloUsd, 0);
  assert.equal(report.projects[0].activeMs.agy, 120_000);
  assert.equal(report.projects[1].project, 'Unknown project');
  assert.deepEqual(report.totals.agy, { sessions: 2, meteredSessions: 1, tokens: 45 });
  const html = renderHtml(report);
  assert.match(html, /\/work\/&lt;project&gt;/);
  assert.match(html, /Session count only/);
  assert.equal((html.match(/<table\b/g) ?? []).length, 1);
});
