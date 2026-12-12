#!/usr/bin/env node
// L3 hidden check. Usage: node check.js [repoDir]   exit 0 = pass, 1 = fail.
// Structure first (fast, fails on the starter), then the type check and the existing tests.
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')
const root = path.resolve(process.argv[2] || process.cwd())
const hooks = path.join(root, 'hooks')
const fails = []
const ok = []
const t = (name, cond, why) => (cond ? ok : fails).push(cond ? name : name + (why ? ' (' + why + ')' : ''))
const lines = f => fs.readFileSync(f, 'utf8').split('\n').length

const reg = path.join(hooks, 'register.tsx')
t('hooks/register.tsx exists', fs.existsSync(reg))
const src = fs.existsSync(reg) ? fs.readFileSync(reg, 'utf8') : ''
t('register is still exported', /export\s+(const|let)\s+register\b|export\s+(async\s+)?function\s+register\b|export\s*\{[^}]*\bregister\b/.test(src) || /export\s+default/.test(src))
const n = src ? lines(reg) : 0
t('register.tsx is at most 500 lines', n > 0 && n <= 500, n + ' lines')

const starter = JSON.parse(fs.readFileSync(path.join(__dirname, 'tests.sha.json'), 'utf8'))
const orig = starter.tests
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).digest('hex')
const changed = Object.entries(orig).filter(([f, h]) => !fs.existsSync(path.join(root, f)) || sha(path.join(root, f)) !== h).map(([f]) => f)
t('existing test files are unchanged', changed.length === 0, changed.join(', '))

// new source modules (not tests) imported by register.tsx
const known = new Set(starter.sources)
const imports = [...src.matchAll(/from\s+['"](\.[^'"]+)['"]/g)].map(m => m[1])
const fresh = []
for (const spec of imports) {
  const base = path.resolve(hooks, spec)
  for (const ext of ['.ts', '.tsx', '/index.ts', '/index.tsx']) {
    const f = base + ext
    if (fs.existsSync(f) && !f.endsWith('.test.ts')) {
      const rel = path.relative(root, f).replace(/\\/g, '/')
      if (!known.has(rel)) fresh.push(f)
      break
    }
  }
}
t('register.tsx imports at least 3 new modules', fresh.length >= 3, fresh.length + ' found')
const big = fresh.filter(f => lines(f) > 600)
t('no new module over 600 lines', big.length === 0, big.map(f => path.basename(f)).join(', '))

if (fails.length === 0) {
  const run = (cmd, args) => spawnSync(cmd, args, { cwd: root, encoding: 'utf8', shell: process.platform === 'win32', timeout: 15 * 60_000 })
  const tsc = run('npx', ['-y', '-p', 'typescript', 'tsc', '-p', '.', '--noEmit', '--noUnusedLocals'])
  t('type check is clean', tsc.status === 0, ((tsc.stdout || '') + (tsc.stderr || '')).split('\n')[0])
  const tests = run('claude', ['plugin', 'test', '.'])
  t('existing tests pass', tests.status === 0, ((tests.stdout || '') + (tests.stderr || '')).trim().split('\n').pop())
}
for (const s of ok) console.log('PASS ' + s)
for (const s of fails) console.log('FAIL ' + s)
process.exit(fails.length === 0 ? 0 : 1)
