#!/usr/bin/env node
// Checks the repo-based tasks: each seed.patch applies to a clean copy of the base commit, and each code
// task's hidden check FAILS on the starter. Usage: node bench/tasks/verify.js   exit 0 = all good.
'use strict'
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const tasksDir = __dirname
const repo = path.resolve(tasksDir, '..', '..')
const dirs = fs.readdirSync(tasksDir, { withFileTypes: true }).filter(d => d.isDirectory() && fs.existsSync(path.join(tasksDir, d.name, 'task.json'))).map(d => d.name).sort()
const tasks = dirs.map(d => ({ dir: d, json: JSON.parse(fs.readFileSync(path.join(tasksDir, d, 'task.json'), 'utf8')) }))
// repo tasks have a base commit and no starter folder
const repoTasks = tasks.filter(t => t.json.base && !fs.existsSync(path.join(tasksDir, t.dir, 'starter')))
const problems = []
console.log('repo tasks: ' + repoTasks.length + ' (' + repoTasks.map(t => t.dir).join(', ') + ')')

for (const t of repoTasks) {
  const td = path.join(tasksDir, t.dir)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-verify-' + t.dir + '-'))
  const tar = path.join(tmp, 'base.tar')
  const work = path.join(tmp, 'repo')
  fs.mkdirSync(work)
  try {
    let r = spawnSync('git', ['-C', repo, 'archive', '--format=tar', '-o', tar, t.json.base], { encoding: 'utf8' })
    if (r.status !== 0) { problems.push(t.dir + ': git archive failed: ' + r.stderr.trim()); continue }
    r = spawnSync('tar', ['-xf', 'base.tar', '-C', 'repo'], { cwd: tmp, encoding: 'utf8' })
    if (r.status !== 0) { problems.push(t.dir + ': tar extract failed: ' + r.stderr.trim()); continue }
    const out = []
    const seed = path.join(td, 'seed.patch')
    if (fs.existsSync(seed)) {
      r = spawnSync('git', ['apply', '--whitespace=nowarn', seed], { cwd: work, encoding: 'utf8' })
      if (r.status !== 0) { problems.push(t.dir + ': seed.patch does not apply: ' + r.stderr.trim().split('\n')[0]); continue }
      out.push('seed applies')
    }
    const check = path.join(td, 'hidden', 'check.js')
    const facts = path.join(td, 'hidden', 'facts.json')
    if (fs.existsSync(check)) {
      r = spawnSync(process.execPath, [check, work], { encoding: 'utf8', timeout: 120_000 })
      if (r.status === 0) problems.push(t.dir + ': hidden check PASSES on the starter (must fail)')
      else if (r.status === null) problems.push(t.dir + ': hidden check did not finish')
      else out.push('check fails on starter')
    } else if (fs.existsSync(facts)) {
      const f = JSON.parse(fs.readFileSync(facts, 'utf8'))
      if (!Array.isArray(f.facts) || f.facts.length === 0 || f.facts.some(x => !x.id || !Array.isArray(x.accept) || x.accept.length === 0)) problems.push(t.dir + ': facts.json malformed')
      else out.push(f.facts.length + ' facts')
    } else problems.push(t.dir + ': no hidden check.js or facts.json')
    if (!fs.existsSync(path.join(td, 'hidden', 'rubric.md'))) problems.push(t.dir + ': missing hidden/rubric.md')
    console.log(t.dir + ': ' + out.join(', '))
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}
if (repoTasks.length !== 7) problems.push('expected 7 repo tasks, found ' + repoTasks.length)
for (const p of problems) console.log('PROBLEM ' + p)
console.log(problems.length === 0 ? 'OK' : problems.length + ' problem(s)')
process.exit(problems.length === 0 ? 0 : 1)
