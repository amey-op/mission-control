'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { main } = require('./bench-blind');

const runs = ['L5-A-r1', 'L5-B-r1', 'L5-C-r2'];
const labels = ['X', 'Y', 'Z'];
const criteria = '1. Completeness: all modules present.\n2. Correctness: totals stay accurate.';
const hidden = 'Verify secret gate output.';
const skipped = ['.bench', '.git', '.claude', 'node_modules', 'data', 'src/.tool-cache'];

function fixture(t) {
  const root = fs.mkdtempSync(path.join(__dirname, '..', '.bench-blind-test-'));
  t.after(() => {
    if (path.relative(root, fs.realpathSync(root)) === '') fs.rmSync(root, { recursive: true });
  });
  const config = {
    runsDir: path.join(root, 'runs'),
    blindDir: path.join(root, 'blind'),
    tasksDir: path.join(root, 'bench', 'tasks'),
    keysDir: path.join(root, 'bench', 'keys'),
    rawFile: path.join(root, 'bench', 'out', 'raw.jsonl'),
    stdout: { write: message => { output += message; } },
  };
  let output = '';
  const rubricDir = path.join(config.tasksDir, 'L5', 'hidden');
  fs.mkdirSync(rubricDir, { recursive: true });
  fs.writeFileSync(path.join(rubricDir, 'rubric.md'), `# Rubric\n\n${criteria}\n\n## Hidden checks\n\n1. ${hidden}\n`);
  for (const [index, run] of runs.entries()) {
    const folder = path.join(config.runsDir, run);
    for (const name of skipped) {
      const skippedDir = path.join(folder, name);
      fs.mkdirSync(skippedDir, { recursive: true });
      fs.writeFileSync(path.join(skippedDir, 'ignored.txt'), 'tool output');
    }
    fs.writeFileSync(path.join(folder, 'src', 'app.txt'), run);
    fs.writeFileSync(path.join(folder, '.gitignore'), 'data/\n');
    fs.writeFileSync(path.join(folder, '.mission-control.json'), '{}');
    const start = `node app${index}.js`;
    const readme = index === 0 ? `Start command: ${start}` : `Start command: \`${start}\`\nSet \`PORT\` to change ports.`;
    fs.writeFileSync(path.join(folder, 'README.md'), readme + '\n');
  }
  return {
    root,
    destination: path.join(config.blindDir, 'L5'),
    runsDir: config.runsDir,
    scorerKey: path.join(config.keysDir, 'L5.json'),
    register(...ids) {
      fs.mkdirSync(path.dirname(config.rawFile), { recursive: true });
      fs.writeFileSync(config.rawFile, ids.map(id => JSON.stringify({ run: id })).join('\n') + '\n');
    },
    run(...args) {
      output = '';
      main(['--task', 'L5', ...args], config);
      return output;
    },
  };
}

test('creates three blind copies and a rating guide while keeping the key out of stdout', t => {
  const { destination, register, run, runsDir, scorerKey } = fixture(t);
  register(...runs);
  const stdout = run('--runs', runs.join(','));
  assert.deepEqual(fs.readdirSync(destination).sort(), ['.key.json', 'RATE.md', ...labels].sort());
  const key = JSON.parse(fs.readFileSync(path.join(destination, '.key.json'), 'utf8'));
  assert.equal(key.task, 'L5');
  assert.equal(key.repeat, 1);
  assert.equal(key.sealed, true);
  assert.equal(key.revealedAt, null);
  assert.equal(new Date(key.createdAt).toISOString(), key.createdAt);
  assert.deepEqual(JSON.parse(fs.readFileSync(scorerKey, 'utf8')), key);
  assert.deepEqual(Object.keys(key.labels).sort(), labels);
  assert.deepEqual(Object.values(key.labels).map(entry => entry.run).sort(), runs);
  assert.ok(!stdout.includes(key.createdAt));

  const guide = fs.readFileSync(path.join(destination, 'RATE.md'), 'utf8');
  assert.ok(guide.includes(criteria));
  assert.ok(!guide.includes(hidden));
  for (const label of labels) {
    const folder = path.join(destination, label);
    const original = key.labels[label].run;
    assert.deepEqual(key.labels[label], { arm: original.split('-')[1], run: original, folder: path.join(runsDir, original) });
    const section = guide.split(`## ${label}\n`)[1].split('\n## ')[0];
    assert.equal(fs.readFileSync(path.join(folder, 'src', 'app.txt'), 'utf8'), original);
    assert.ok(fs.existsSync(path.join(folder, '.gitignore')));
    for (const name of [...skipped, '.mission-control.json']) {
      assert.ok(!fs.existsSync(path.join(folder, name)), `${name} should be skipped`);
    }
    assert.ok(!stdout.includes(original));
    assert.ok(!guide.includes(original));
    assert.ok(section.includes(`node app${runs.indexOf(original)}.js`));
    assert.equal(section.includes('set `PORT`'), original !== runs[0]);
    assert.ok(section.includes('Run one app at a time'));
    assert.ok(section.includes(`\`node scripts/bench-score.js --set task=L5 label=${label} blind=<1-10>\``));
  }
  assert.deepEqual(JSON.parse(run('--reveal')), key);
});

test('refuses an existing destination and replaces it only with --force', t => {
  const { destination, run, runsDir, scorerKey } = fixture(t);
  const args = ['--runs', runs.join(',')];
  run(...args);
  const stale = path.join(destination, 'stale.txt');
  fs.writeFileSync(stale, 'old output');
  assert.throws(() => run(...args), /already exists/);

  const source = path.join(runsDir, runs[0], 'README.md');
  fs.writeFileSync(source, 'Missing start command');
  assert.throws(() => run(...args, '--force'), /Missing Start command/);
  assert.ok(fs.existsSync(stale));

  fs.writeFileSync(source, 'Start command: `node app0.js`\n');
  run(...args, '--force');
  assert.ok(!fs.existsSync(stale));
  assert.deepEqual(fs.readdirSync(destination).sort(), ['.key.json', 'RATE.md', ...labels].sort());
  assert.equal(fs.readFileSync(scorerKey, 'utf8'), fs.readFileSync(path.join(destination, '.key.json'), 'utf8'));
});

test('preserves the existing blind bundle if the replacement scorer key cannot be published', t => {
  const { destination, run, scorerKey } = fixture(t);
  const args = ['--runs', runs.join(',')];
  run(...args);
  const previousKey = fs.readFileSync(scorerKey, 'utf8');
  fs.unlinkSync(scorerKey);
  fs.mkdirSync(scorerKey);

  assert.throws(() => run(...args, '--force'), { syscall: 'rename', dest: scorerKey });
  assert.equal(fs.readFileSync(path.join(destination, '.key.json'), 'utf8'), previousKey);
});

test('the scorer records blind ratings by label without printing the source runs', t => {
  const { destination, register, root, run, scorerKey } = fixture(t);
  run('--runs', runs.join(','));
  const key = JSON.parse(fs.readFileSync(scorerKey, 'utf8'));
  const scripts = path.join(root, 'scripts');
  fs.mkdirSync(scripts);
  for (const name of ['bench-score.js', 'bench-sandbox.js', 'bench-guard.js']) {
    fs.copyFileSync(path.join(__dirname, name), path.join(scripts, name));
  }
  register(key.labels.X.run);

  const guide = fs.readFileSync(path.join(destination, 'RATE.md'), 'utf8');
  const command = 'node scripts/bench-score.js --set task=L5 label=Y blind=<1-10> --force';
  assert.ok(guide.includes(`\`${command}\``));
  const regularArgs = ['scripts/bench-score.js', '--set', 'task=L5', 'label=X', 'blind=8'];
  const fallbackArgs = command.replace('<1-10>', '7').split(' ').slice(1);
  for (const args of [regularArgs, fallbackArgs]) {
    const stdout = execFileSync(process.execPath, args, { cwd: root, encoding: 'utf8' });
    assert.ok(stdout.includes('Saved scores for L5 label'));
    assert.ok(runs.every(runId => !stdout.includes(runId)));
  }
  const scores = JSON.parse(fs.readFileSync(path.join(root, 'bench', 'out', 'scores.json'), 'utf8'));
  assert.equal(scores[key.labels.X.run].blind, 8);
  assert.equal(scores[key.labels.Y.run].blind, 7);
});

test('rejects duplicate or foreign runs before writing output', t => {
  const { destination, run } = fixture(t);
  assert.throws(() => run('--runs', 'L5-A-r1,L5-A-r1,L5-C-r2'), /three distinct run IDs/);
  assert.throws(() => run('--runs', 'L4-A-r1,L5-B-r1,L5-C-r2'), /three distinct run IDs/);
  assert.ok(!fs.existsSync(destination));
});
