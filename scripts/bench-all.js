#!/usr/bin/env node
'use strict';

// Runs the benchmark runner (bench.js), then the aggregator (bench-aggregate.js).
// Flags are forwarded to bench.js. The aggregator only receives --include-dry-run,
// which is forwarded when given. Run from the repository root.

const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repo = path.resolve(__dirname, '..');
const aggregatorFlags = new Set(['--include-dry-run']);

function run(script, args) {
  const result = spawnSync(process.execPath, [path.join(repo, 'scripts', script), ...args], {
    cwd: repo,
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  return result.status === null ? 1 : result.status;
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log('Usage: node scripts/bench-all.js [--tasks S1,S2] [--arms A,B,C] [--repeats 1] [--dry-run] [--keep] [--include-dry-run]');
    console.log('Runs scripts/bench.js with the flags above, then scripts/bench-aggregate.js.');
    console.log('Only --include-dry-run is passed on to the aggregator.');
    return 0;
  }

  const runnerStatus = run('bench.js', args);
  if (runnerStatus !== 0) {
    console.error(`bench.js exited with ${runnerStatus}; skipping aggregation.`);
    return runnerStatus;
  }

  const aggregatorArgs = args.filter(arg => aggregatorFlags.has(arg));
  return run('bench-aggregate.js', aggregatorArgs);
}

if (require.main === module) {
  try {
    process.exitCode = main();
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}

module.exports = { main };
