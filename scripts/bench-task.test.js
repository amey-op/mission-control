'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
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

function writeTranscript(config, folder, name, records, age = 0) {
  const slug = folder.replace(/[^a-zA-Z0-9-]/g, '-');
  const file = path.join(config.projectsDir, slug, `${name}.jsonl`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, records.map(record => JSON.stringify(record)).join('\n') + '\n{"partial":');
  const modified = (Date.now() - age) / 1_000;
  fs.utimesSync(file, modified, modified);
}

function assistant(id, second, model, content, usage) {
  return { type: 'assistant', timestamp: `2026-12-01T00:00:0${second}.000Z`,
    message: { id, model, content, usage } };
}

test('launch reserves one fresh repeat for all arms and refuses a competing task', t => {
  const { config, run } = fixture(t);
  assert.deepEqual(run('--status'), []);
  const lock = path.join(config.runsDir, '.lock');
  fs.mkdirSync(path.join(config.runsDir, 'S1-A-r2'), { recursive: true });
  fs.writeFileSync(lock, 'other');
  assert.throws(() => run('--task', 'S1'), /Another bench-task is running/);
  assert.equal(fs.readFileSync(lock, 'utf8'), 'other');
  fs.unlinkSync(lock);

  const folders = run('--task', 'S1', '--repeat', '2', '--model', 'opus');
  assert.deepEqual(folders.map(folder => path.basename(folder)), ['S1-A-r3', 'S1-B-r3', 'S1-C-r3']);
  for (const [index, folder] of folders.entries()) {
    const metadata = JSON.parse(fs.readFileSync(path.join(folder, '.bench', 'launch.json')));
    assert.equal(metadata.folder, folder);
    assert.equal(metadata.arm, 'ABC'[index]);
    assert.equal(metadata.model, 'opus');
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
  const [first, second] = run('--task', 'S1');
  const promptRecord = { type: 'user', timestamp: '2026-12-01T00:00:00.000Z', message: { content: prompt } };
  const agent = { type: 'tool_use', id: 'agent-1', name: 'Agent' };
  const dispatch = { type: 'tool_use', id: 'dispatch-1', name: 'mcp__mission-control__dispatch' };
  const sonnet = 'claude-sonnet-5-5';
  const haiku = 'claude-haiku-4-5-20251001';
  const usage = { input_tokens: 1000, output_tokens: 50, cache_read_input_tokens: 2000,
    cache_creation_input_tokens: 300, cache_creation: { ephemeral_1h_input_tokens: 200 } };
  writeTranscript(config, first, 'old', [assistant('old', 1, haiku, [], { input_tokens: 99999 })], 180_000);
  writeTranscript(config, second, 'idle', [promptRecord], 180_000);
  writeTranscript(config, first, 'latest', [promptRecord,
    assistant('m1', 2, sonnet, [agent], usage),
    assistant('m1', 3, sonnet, [agent, dispatch], { ...usage, output_tokens: 100 }),
    assistant('m2', 6, sonnet, [{ type: 'text', text: 'Final answer' }]),
  ]);
  writeTranscript(config, first, 'latest/subagents/agent-1', [
    assistant('child', 4, haiku, [], { input_tokens: 10, output_tokens: 4 }),
  ]);
  assert.deepEqual(run('--status').map(row => row.state), ['running', 'idle', 'idle']);
  const metrics = run('--collect', 'S1-A-r1');
  assert.equal(metrics.transcript, 'latest.jsonl');
  assert.deepEqual(metrics.byModel[sonnet], { input: 1000, output: 100, cacheRead: 2000, cacheWrite: 300, usd: 0.00425 });
  assert.deepEqual(metrics.byModel[haiku], { input: 10, output: 4, cacheRead: 0, cacheWrite: 0, usd: 0.00003 });
  assert.equal(metrics.tokens, 3414);
  assert.ok(Math.abs(metrics.usd - 0.00428) < 1e-12);
  assert.equal(metrics.wallMs, 6000);
  assert.equal(metrics.turns, 2);
  assert.equal(metrics.workerCalls, 2);
  assert.equal(metrics.missionControlDispatch, true);
  const persisted = JSON.parse(fs.readFileSync(path.join(first, '.bench', 'metrics.json')));
  assert.equal(persisted.tokens, metrics.tokens);
  assert.deepEqual(run('--status', '--task', 'S1').map(row => row.state), ['done', 'idle', 'idle']);
  writeTranscript(config, first, 'resumed', [promptRecord]);
  fs.utimesSync(path.join(config.projectsDir, first.replace(/[^a-zA-Z0-9-]/g, '-'), 'resumed.jsonl'), new Date(), new Date(Date.now() + 1000));
  assert.equal(run('--status')[0].state, 'running');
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
