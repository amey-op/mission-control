'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { createHash } = require('node:crypto');
const { main } = require('./bench-task');

const prompt = 'Give a short answer.';

function fixture(t, id = 'S1', facts) {
  const root = fs.mkdtempSync(path.join(__dirname, '..', '.bench-task-test-'));
  t.after(() => {
    if (path.relative(root, fs.realpathSync(root)) === '') fs.rmSync(root, { recursive: true });
  });
  const config = {
    runsDir: path.join(root, 'runs'), tasksDir: path.join(root, 'tasks'),
    projectsDir: path.join(root, 'projects'), rawFile: path.join(root, 'raw.jsonl'),
    workerLogs: {
      tmpDir: path.join(root, 'tmp'), codexSessionsDir: path.join(root, 'codex'), agyBrainDir: path.join(root, 'agy'),
    },
    createSandbox(task, arm, repeat) {
      const run = `${task.id}-${arm}-r${repeat}`;
      const folder = path.join(config.runsDir, run);
      fs.mkdirSync(folder);
      return { run, folder, repeat };
    },
  };
  const taskDir = path.join(config.tasksDir, id);
  const hidden = path.join(taskDir, 'hidden');
  fs.mkdirSync(hidden, { recursive: true });
  fs.writeFileSync(path.join(taskDir, 'task.json'), JSON.stringify({ id, prompt, size: 'S', kind: 'absolute' }));
  if (facts) {
    fs.writeFileSync(path.join(hidden, 'facts.json'), JSON.stringify(facts));
  } else {
    fs.writeFileSync(path.join(hidden, 'check.js'), 'process.exitCode = process.cwd() === process.argv[2] && require("node:fs").existsSync("solution.txt") ? 0 : 1;\n');
  }
  return { config, run: (...args) => main(args, config) };
}

function writeJsonl(file, records) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, records.map(record => JSON.stringify(record)).join('\n') + '\n{"partial":');
}

function writeTranscript(config, folder, name, records, age = 0) {
  const slug = folder.replace(/[^a-zA-Z0-9-]/g, '-');
  const file = path.join(config.projectsDir, slug, `${name}.jsonl`);
  writeJsonl(file, records);
  const modified = (Date.now() - age) / 1_000;
  fs.utimesSync(file, modified, modified);
}

function assistant(id, second, model, content, usage) {
  return { type: 'assistant', timestamp: timestamp(second),
    message: { id, model, content, usage } };
}

const epoch = Date.UTC(2026, 11, 1);

function timestamp(second) {
  return new Date(epoch + second * 1000).toISOString();
}

function stagedFixture(t) {
  t.mock.timers.enable({ apis: ['Date'], now: epoch });
  const { config, run } = fixture(t, 'L5');
  const task = path.join(config.tasksDir, 'L5');
  const perModule = [
    { stage: 1, modules: ['contacts'], prompt: 'Implement contacts.' },
    { stage: 2, modules: ['invoices'], prompt: 'Implement invoices.' },
  ];
  const batched = [{ stage: 1, modules: ['contacts', 'invoices'], prompt: 'Implement contacts and invoices.' }];
  fs.writeFileSync(path.join(task, 'stages.json'), JSON.stringify({ perModule, batched }));
  fs.writeFileSync(path.join(task, 'hidden', 'check.js'), `
const fs = require('node:fs');
const [folder, flag, modules] = process.argv.slice(2);
if (folder !== process.cwd() || flag !== '--modules' || !modules) process.exit(2);
console.log(modules);
process.exitCode = modules.split(',').every(module => fs.existsSync(module + '.txt')) ? 0 : 1;
`);
  const folders = run('--task', 'L5');
  return { config, run, folders, perModule, batched, at: second => t.mock.timers.setTime(epoch + second * 1000) };
}

test('staged runs save the arm plan, enforce stage order, and score completed modules cumulatively', t => {
  const { run, folders, perModule, batched, at } = stagedFixture(t);
  const readBench = (folder, name) => JSON.parse(fs.readFileSync(path.join(folder, '.bench', name), 'utf8'));
  const [folder] = folders;
  const id = 'L5-A-r1';
  assert.deepEqual(folders.map(dir => readBench(dir, 'stages.json')), [perModule, batched, batched]);
  assert.throws(() => run('--stage-done', id), /No open stage/);
  assert.equal(run('--next-stage', id), perModule[0].prompt);
  assert.throws(() => run('--next-stage', id), /still open/);
  assert.throws(() => run('--score', id), /No completed stages/);
  assert.deepEqual(readBench(folder, 'stages-log.json'), [
    { stage: 1, modules: ['contacts'], startedAt: timestamp(0) },
  ]);

  at(9);
  assert.equal(run('--stage-done', id).endedAt, timestamp(9));
  assert.throws(() => run('--stage-done', id), /No open stage/);
  fs.writeFileSync(path.join(folder, 'contacts.txt'), 'done');
  const partial = run('--score', id);
  assert.equal(partial.pass, true);
  assert.equal(partial.stagesComplete, false);
  assert.match(partial.stageChecks[0].checks[0].output, /^contacts\s+Exit: 0$/);
  assert.throws(() => run('--task', 'L5'), /L5-A-r1 is unscored/);

  at(30);
  assert.equal(run('--next-stage', id), perModule[1].prompt);
  at(39);
  run('--stage-done', id);
  assert.throws(() => run('--next-stage', id), /All stages are done/);
  const failed = run('--score', id);
  assert.equal(failed.pass, false);
  assert.equal(failed.stagesComplete, true);
  assert.deepEqual(failed.stageChecks[0], partial.stageChecks[0]);
  assert.deepEqual(failed.stageChecks[1].modules, ['contacts', 'invoices']);
  assert.match(failed.stageChecks[1].checks[0].output, /^contacts,invoices\s+Exit: 1$/);
  fs.writeFileSync(path.join(folder, 'invoices.txt'), 'done');
  const passed = run('--score', id);
  assert.equal(passed.pass, true);
  assert.deepEqual(readBench(folder, 'checks.json').stages, passed.stageChecks);
});

test('collection splits one lead session and its worker events into two active windows', t => {
  const { config, run, folders: [folder], at } = stagedFixture(t);
  const id = 'L5-A-r1';
  run('--next-stage', id);
  at(9);
  run('--stage-done', id);
  at(30);
  run('--next-stage', id);
  const opus = 'claude-opus-5-5';
  const sonnet = 'claude-sonnet-5-5';
  const sample = (id, second, model, tokens) => assistant(id, second, model, [], { input_tokens: tokens });
  writeTranscript(config, folder, 'lead', [
    sample('before', -1, opus, 99), sample('first', 2, opus, 10), sample('gap', 15, opus, 99),
    sample('second', 31, opus, 20), { type: 'progress', timestamp: timestamp(34) },
  ]);
  writeTranscript(config, folder, 'lead/subagents/worker', [
    sample('first', 2, opus, 10), sample('one', 6, sonnet, 4), sample('one', 7, sonnet, 5),
    sample('gap-worker', 16, sonnet, 99), sample('two', 32, sonnet, 8),
  ]);
  writeJsonl(path.join(config.workerLogs.codexSessionsDir, 'external.jsonl'), [
    { type: 'session_meta', timestamp: timestamp(31), payload: { cwd: folder, source: 'exec' } },
    { type: 'token_usage_record', timestamp: timestamp(36), payload: { thread_token_usage: { total_tokens: 3 } } },
  ]);
  const open = run('--collect', id);
  assert.equal(open.stages[1].endedAt, undefined);
  assert.equal(open.stages[1].wallMs, 6000);

  at(39);
  run('--stage-done', id);
  writeTranscript(config, folder, 'lead/subagents/late', [sample('late', 40, sonnet, 99)]);
  const metrics = run('--collect', id);
  assert.deepEqual(metrics.stages.map(stage => ({
    stage: stage.stage, lead: stage.lead.tokens, workers: stage.workers.tokens,
    tokens: stage.total.tokens, wallMs: stage.wallMs, idleMs: stage.idleMs,
  })), [
    { stage: 1, lead: 10, workers: 5, tokens: 15, wallMs: 7000, idleMs: 0 },
    { stage: 2, lead: 20, workers: 11, tokens: 31, wallMs: 6000, idleMs: 0 },
  ]);
  for (const stage of metrics.stages) {
    assert.equal(stage.total.usd, stage.lead.usd + stage.workers.usd);
  }
  assert.equal(metrics.stages[1].workers.byTier.codex.tokens, 3);
  assert.equal(metrics.total.tokens, 46);
  assert.equal(metrics.total.usd, metrics.stages[0].total.usd + metrics.stages[1].total.usd);
  assert.equal(metrics.wallMs, 13_000);
  assert.equal(metrics.turns, 2);
  const persisted = JSON.parse(fs.readFileSync(path.join(folder, '.bench', 'metrics.json'), 'utf8'));
  assert.deepEqual(persisted.stages, JSON.parse(JSON.stringify(metrics.stages)));
  fs.writeFileSync(path.join(folder, 'contacts.txt'), 'done');
  fs.writeFileSync(path.join(folder, 'invoices.txt'), 'done');
  const scored = run('--score', id);
  assert.deepEqual(scored.stages, metrics.stages);
  assert.deepEqual(scored.stageChecks.map(({ modules, pass }) => [modules, pass]), [
    [['contacts'], true], [['contacts', 'invoices'], true],
  ]);
});

test('collection subtracts a four-hour lead transcript gap from stage time', t => {
  const { config, run, folders: [folder], at } = stagedFixture(t);
  const id = 'L5-A-r1';
  const idleSeconds = 4 * 60 * 60;
  run('--next-stage', id);
  at(idleSeconds + 40);
  run('--stage-done', id);

  writeTranscript(config, folder, 'lead', [
    assistant('start', 10, 'claude-opus-5-5', []),
    { type: 'progress', timestamp: timestamp(20) },
    assistant('resume', idleSeconds + 30, 'claude-opus-5-5', []),
    { type: 'progress', timestamp: timestamp(idleSeconds + 20) },
  ]);
  writeTranscript(config, folder, 'lead/subagents/worker', [
    { type: 'progress', timestamp: timestamp(idleSeconds / 2) },
  ]);

  const metrics = run('--collect', id);
  assert.equal(metrics.stages[0].wallMs, 30_000);
  assert.equal(metrics.stages[0].idleMs, idleSeconds * 1000);
  assert.equal(metrics.wallMs, 30_000);
});

test('launch reserves one fresh repeat for all arms and refuses a competing task', t => {
  const { config, run } = fixture(t);
  assert.deepEqual(run('--status'), []);
  const lock = path.join(config.runsDir, '.lock');
  fs.mkdirSync(path.join(config.runsDir, 'S1-A-r2'), { recursive: true });
  fs.writeFileSync(lock, 'other');
  assert.throws(() => run('--task', 'S1'), /Another bench-task is running/);
  assert.equal(fs.readFileSync(lock, 'utf8'), 'other');
  fs.unlinkSync(lock);

  const folders = run('--task', 'S1', '--repeat', '2', '--model', 'sonnet');
  assert.deepEqual(folders.map(folder => path.basename(folder)), ['S1-A-r3', 'S1-B-r3', 'S1-C-r3']);
  for (const [index, folder] of folders.entries()) {
    const metadata = JSON.parse(fs.readFileSync(path.join(folder, '.bench', 'launch.json')));
    assert.equal(metadata.folder, folder);
    assert.equal(metadata.arm, 'ABC'[index]);
    assert.equal(metadata.model, 'sonnet');
    assert.ok(Number.isFinite(Date.parse(metadata.startedAt)));
    assert.equal(metadata.prompt, prompt + '\n');
    assert.equal(fs.readFileSync(path.join(folder, '.bench', 'prompt.md'), 'utf8'), metadata.prompt);
  }
  assert.equal(fs.existsSync(lock), false);
  assert.throws(() => run('--task', 'S1'), /still active/);
  assert.deepEqual(run('--status').map(row => row.state), ['idle', 'idle', 'idle', 'idle']);
  assert.throws(() => run('--collect', '../S1-A-r3'), /Invalid run/);
  assert.throws(() => run('--collect', 'S1-A-r3'), /No transcript/);
});

test('collection chooses the newest session, deduplicates usage and includes its subagent', t => {
  const { config, run } = fixture(t);
  const folders = run('--task', 'S1');
  for (const folder of folders) {
    assert.equal(JSON.parse(fs.readFileSync(path.join(folder, '.bench', 'launch.json'))).model, 'opus');
  }
  const [first, second] = folders;
  const promptRecord = { type: 'user', timestamp: '2026-12-01T00:00:00.000Z', message: { content: prompt } };
  const agent = { type: 'tool_use', id: 'agent-1', name: 'Agent' };
  const dispatch = { type: 'tool_use', id: 'dispatch-1', name: 'mcp__mission-control__dispatch' };
  const opus = 'claude-opus-5-5';
  const sonnet = 'claude-sonnet-5-5';
  const usage = { input_tokens: 1000, output_tokens: 50, cache_read_input_tokens: 2000,
    cache_creation_input_tokens: 300, cache_creation: { ephemeral_1h_input_tokens: 200 } };
  writeTranscript(config, first, 'old', [assistant('old', 1, sonnet, [], { input_tokens: 99999 })], 180_000);
  writeTranscript(config, second, 'idle', [promptRecord], 180_000);
  writeTranscript(config, first, 'latest', [promptRecord,
    assistant('m1', 2, opus, [agent], usage),
    assistant('m1', 3, opus, [agent, dispatch], { ...usage, output_tokens: 100 }),
    assistant('m2', 6, opus, [{ type: 'text', text: 'Final answer' }]),
  ]);
  writeTranscript(config, first, 'latest/subagents/agent-1', [
    assistant('m1', 2, opus, [], usage),
    assistant('child', 4, sonnet, [], { input_tokens: 10, output_tokens: 2 }),
    assistant('child', 5, sonnet, [], { input_tokens: 10, output_tokens: 4 }),
  ]);
  assert.deepEqual(run('--status').map(row => row.state), ['running', 'idle', 'idle']);
  const metrics = run('--collect', 'S1-A-r1');
  assert.equal(metrics.transcript, 'latest.jsonl');
  assert.equal(metrics.lead.tokens, 3400);
  assert.deepEqual(metrics.lead.byModel[opus], { input: 1000, output: 100, cacheRead: 2000, cacheWrite: 300, usd: 0.0085 });
  const worker = metrics.workers.byTier.sonnet;
  assert.equal(worker.tokens, 14);
  assert.deepEqual(worker.byModel[sonnet], { input: 10, output: 4, cacheRead: 0, cacheWrite: 0, usd: 0.00006 });
  assert.equal(metrics.total.tokens, 3414);
  assert.ok(Math.abs(metrics.total.usd - 0.00856) < 1e-12);
  assert.deepEqual({ tokens: metrics.tokens, usd: metrics.usd }, metrics.total);
  assert.equal(metrics.wallMs, 6000);
  assert.equal(metrics.turns, 2);
  assert.equal(metrics.workerCalls, 2);
  assert.equal(metrics.missionControlDispatch, true);
  const persisted = JSON.parse(fs.readFileSync(path.join(first, '.bench', 'metrics.json')));
  assert.deepEqual(persisted.total, metrics.total);
  assert.deepEqual(persisted.workers.byTier.sonnet.byModel[sonnet], worker.byModel[sonnet]);
  assert.deepEqual(run('--status', '--task', 'S1').map(row => row.state), ['done', 'idle', 'idle']);
  writeTranscript(config, first, 'resumed', [promptRecord]);
  fs.utimesSync(path.join(config.projectsDir, first.replace(/[^a-zA-Z0-9-]/g, '-'), 'resumed.jsonl'), new Date(), new Date(Date.now() + 1000));
  assert.equal(run('--status')[0].state, 'running');
});

test('collection prices each Haiku 5.5 request below 100K at the low rate', t => {
  const { config, run } = fixture(t);
  const [folder] = run('--task', 'S1');
  const haiku = 'claude-haiku-5-5';
  const usage = { input_tokens: 60_000, output_tokens: 100 };
  writeTranscript(config, folder, 'session', [
    assistant('first', 1, haiku, [], usage),
    assistant('second', 2, haiku, [], usage),
  ]);

  const metrics = run('--collect', 'S1-A-r1');
  assert.equal(metrics.byModel[haiku].usd, 0.0121);
  assert.deepEqual(metrics.total, { tokens: 120_200, usd: 0.0121 });
});

test('arm B collection and scoring add Sonnet worker usage to the lead', t => {
  const { config, run } = fixture(t, 'M1');
  const [, folder] = run('--task', 'M1', '--model', 'sonnet');
  const sonnet = 'claude-sonnet-5-5';
  writeTranscript(config, folder, 'session', [assistant('lead', 1, sonnet,
    [{ type: 'tool_use', id: 'agent-1', name: 'Agent' }], {
      input_tokens: 84, output_tokens: 7427, cache_read_input_tokens: 3212130,
      cache_creation_input_tokens: 206986, cache_creation: { ephemeral_1h_input_tokens: 72720 },
    })]);
  writeTranscript(config, folder, 'session/subagents/agent-1', [assistant('worker', 2, sonnet, [], {
    input_tokens: 6840, output_tokens: 33098, cache_read_input_tokens: 543400,
  })]);

  const metrics = run('--collect', 'M1-B-r1');
  const worker = metrics.workers.byTier.sonnet;
  assert.equal(metrics.lead.tokens, 3426627);
  assert.equal(metrics.lead.usd.toFixed(3), '1.022');
  assert.equal(worker.tokens, 583338);
  assert.equal(worker.usd, 0.399);
  assert.deepEqual(metrics.total, {
    tokens: metrics.lead.tokens + worker.tokens,
    usd: metrics.lead.usd + worker.usd,
  });
  const persisted = JSON.parse(fs.readFileSync(path.join(folder, '.bench', 'metrics.json'), 'utf8'));
  assert.deepEqual(persisted.total, metrics.total);

  fs.writeFileSync(path.join(folder, 'solution.txt'), 'done');
  const score = run('--score', 'M1-B-r1');
  assert.equal(score.pass, true);
  assert.deepEqual({ tokens: score.tokens, usd: score.usd }, metrics.total);
});

test('collection includes external tokens and marks an unmetered run in the matching tier', t => {
  const { config, run } = fixture(t);
  const [other, , folder] = run('--task', 'S1');
  const { tmpDir, codexSessionsDir, agyBrainDir } = config.workerLogs;
  const status = (tier, workdir, item, report) => {
    const hash = createHash('sha256').update(workdir).digest('hex').slice(0, 16);
    const dir = path.join(tmpDir, `mc-${tier}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${item}-${hash}.json`), JSON.stringify(report));
  };
  const codexLog = (id, cwd, source, ...records) => {
    writeJsonl(path.join(codexSessionsDir, '2026', `${id}.jsonl`), [
      { type: 'session_meta', payload: { id, cwd, source } }, ...records,
    ]);
  };
  const count = usage => ({ type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: usage } } });
  const userMessage = message => ({ type: 'event_msg', payload: { type: 'user_message', message } });
  writeTranscript(config, folder, 'lead', [assistant('lead', 1, undefined, [], { input_tokens: 100 })]);
  codexLog('first', folder, 'exec', userMessage('Brief\n\nRules: do not run git. Edit only the files named. End with a short report: files changed, checks run.'),
    count({ total_tokens: 10 }), count({ input_tokens: 20, cached_input_tokens: 10, output_tokens: 5 }));
  codexLog('second', folder, 'exec', { type: 'token_usage_record', payload: { thread_token_usage: { total_tokens: 30 } } });
  codexLog('other', other, 'exec', count({ total_tokens: 1000 }));
  codexLog('interactive', folder, 'cli', count({ total_tokens: 1000 }));
  codexLog('unwrapped', folder, 'exec', userMessage('Unrelated work'), count({ total_tokens: 1000 }));
  status('codex', folder, 'first', { status: 'done', tokens: { total_tokens: 25 } });
  status('agy', folder, 'unmetered', { status: 'done', lastReport: 'Finished.' });
  status('agy', other, 'unrelated', { status: 'done', tokens: 1000 });

  const metrics = run('--collect', 'S1-C-r1');
  assert.deepEqual(metrics.workers.byTier.codex,
    { runs: 2, tokens: 55, usd: null, status: 'external, not priced', unmeteredRuns: 0 });
  assert.deepEqual(metrics.workers.byTier.agy,
    { runs: 1, tokens: null, usd: null, status: 'external, not priced', unmeteredRuns: 1 });
  assert.deepEqual(metrics.total, { tokens: 155, usd: 0.0004 });

  writeJsonl(path.join(agyBrainDir, 'conversation', '.system_generated', 'logs', 'transcript.jsonl'), [
    { type: 'USER_INPUT', content: `Project folder: ${folder}. Work ONLY inside it; every path below is relative to it.\n\n` +
      'Rules: do not run git. Edit only the files named. End with a short report: files changed, checks run.' },
    { type: 'PLANNER_RESPONSE', step_index: 1, input_tokens: 8, cache_read_tokens: 6, output_tokens: 2 },
    { type: 'PLANNER_RESPONSE', step_index: 2, input_tokens: 10, output_tokens: 3 },
  ]);
  const updated = run('--collect', 'S1-C-r1');
  assert.equal(updated.workers.byTier.agy.tokens, 23);
  assert.deepEqual(updated.total, { tokens: 178, usd: 0.0004 });
});

test('score runs the copied check, appends pass and fail rows, and permits the next repeat', t => {
  const { config, run } = fixture(t);
  const [first] = run('--task', 'S1');
  assert.equal(fs.existsSync(path.join(first, 'hidden')), false);
  fs.writeFileSync(path.join(first, 'solution.txt'), 'done');
  assert.equal(run('--score', 'S1-A-r1').pass, true);
  assert.equal(run('--score', 'S1-B-r1').pass, false);
  assert.throws(() => run('--task', 'S1'), /S1-C-r1 is unscored/);
  assert.equal(run('--score', 'S1-C-r1').status, 'failed');
  assert.equal(run('--score', 'S1-A-r1').pass, true);
  assert.ok(fs.existsSync(path.join(first, 'hidden', 'check.js')));
  const rows = fs.readFileSync(config.rawFile, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(rows.map(row => row.pass), [true, false, false, true]);
  assert.deepEqual(run('--status').map(row => row.state), ['done', 'done', 'done']);
  assert.equal(path.basename(run('--task', 'S1')[0]), 'S1-A-r2');
});

test('fact scoring uses the final transcript answer', t => {
  const { config, run } = fixture(t, 'S2', { facts: [{ id: 'result', accept: ['expected phrase'] }] });
  const [folder] = run('--task', 'S2');
  writeTranscript(config, folder, 'facts', [
    assistant('draft', 1, 'claude-sonnet-4-6', [{ type: 'text', text: 'Working on it.' }]),
    assistant('final', 2, 'claude-sonnet-4-6', [{ type: 'text', text: 'The expected phrase appears.' }]),
    assistant('final', 3, 'claude-sonnet-4-6', [{ type: 'text', text: 'Second paragraph.' }]),
  ]);
  const row = run('--score', 'S2-A-r1');
  assert.equal(row.pass, true);
  assert.equal(row.turns, 2);
  assert.equal(row.wallMs, 2000);
  assert.equal(fs.readFileSync(path.join(folder, '.bench', 'answer.txt'), 'utf8'),
    'The expected phrase appears.\nSecond paragraph.');
});
