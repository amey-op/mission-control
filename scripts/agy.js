// Run one coding task on agy (Antigravity CLI, the second worker tier after Codex) and report the result and plan usage.
// Usage:
//   node scripts/agy.js usage                          -> agy 5h and weekly usage from `agy usage`
//   node scripts/agy.js paths <dir> <item>             -> temporary briefFile and statusFile paths
//   node scripts/agy.js run <dir> <briefFile> [--level high|xhigh] [--detach]
//   node scripts/agy.js wait <statusFile> [seconds]    -> prints the status, waiting up to 540 seconds
// The brief must say: exact files, what done looks like, no git. Exit code 2 = agy is over its limit or failed: fall back to Claude.
const { spawn, execFileSync } = require('child_process')
const { createHash } = require('crypto')
const fs = require('fs')
const path = require('path')
const os = require('os')
const { setTimeout: delay } = require('timers/promises')

const EXE = process.env.AGY_EXE || 'agy'
const LIMIT_PCT = 90 // at or over this used in either window, the lead stops sending work to agy
const LEVELS = ['high', 'xhigh']
const RUN_ROOT = path.resolve(os.tmpdir(), 'mc-agy')

const workdirHash = dir => createHash('sha256').update(dir).digest('hex').slice(0, 16)
function runPaths(dir, item) {
  const base = path.join(RUN_ROOT, `${encodeURIComponent(item)}-${workdirHash(dir)}`)
  return { briefFile: `${base}.md`, statusFile: `${base}.json` }
}

// Lines look like: "Gemini Models<TAB>Five Hour Limit Remaining<TAB>99%<TAB>2026-12-10T11:30:11Z"
function parseUsage(text) {
  const win = re => {
    const m = String(text).match(re)
    if (!m) return undefined
    const resetsAt = Date.parse(m[2]) <= Date.now() ? undefined : m[2]
    return resetsAt ? { usedPct: 100 - Number(m[1]), resetsAt } : { usedPct: Date.parse(m[2]) <= Date.now() ? 0 : 100 - Number(m[1]) }
  }
  const pat = name => new RegExp(`${name}\\s+Limit\\s+Remaining\\s+(\\d+(?:\\.\\d+)?)%\\s+(\\S+)`, 'i')
  const out = { fiveHour: win(pat('Five\\s+Hour')), week: win(pat('Weekly')) }
  if (!out.fiveHour && !out.week) return null
  out.ok = (out.fiveHour?.usedPct ?? 0) < LIMIT_PCT && (out.week?.usedPct ?? 0) < LIMIT_PCT
  return out
}

function usage() {
  try {
    return parseUsage(execFileSync(EXE, ['usage'], { encoding: 'utf8', timeout: 30_000, windowsHide: true }))
  } catch {
    return null
  }
}

function buildArgs(brief, level) {
  if (!LEVELS.includes(level)) throw new Error('--level must be high or xhigh')
  return ['-p', brief, '--output-format', 'json', '--model', `gemini-4-hydrogen-${level}`, '--effort', level,
    '--mode', 'accept-edits', '--dangerously-skip-permissions', '--print-timeout', '0']
}

/** Read agy usage and save it where the Office reads it (the mod cannot run processes). Never throws. */
function saveUsage() {
  let value = null
  try { value = usage() } catch { return null }
  try {
    const dir = path.join(os.homedir(), '.claude', 'boards', 'office')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'agy-usage.json'), JSON.stringify({ at: Date.now(), value }))
  } catch {}
  return value
}

function writeStatus(file, status) {
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(status))
  fs.renameSync(tmp, file)
}

async function waitForStatus(file, seconds) {
  const deadline = performance.now() + seconds * 1000
  for (;;) {
    const status = JSON.parse(fs.readFileSync(file, 'utf8'))
    const remaining = deadline - performance.now()
    if (status.status !== 'running' || remaining <= 0) return status
    await delay(Math.min(500, remaining))
  }
}

function runAgy(dir, briefFile, level) {
  const before = usage()
  if (before && !before.ok) return Promise.resolve({ exitCode: null, report: { ok: false, reason: 'agy over limit', usage: before } })
  const brief = fs.readFileSync(briefFile, 'utf8') + '\n\nRules: do not run git. Edit only the files named. End with a short report: files changed, checks run.'
  return new Promise(resolve => {
    let out = '', err = '', error = null
    const child = spawn(EXE, buildArgs(brief, level), { cwd: dir, timeout: 30 * 60_000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    child.on('error', e => { error = e.message })
    child.stdout.setEncoding('utf8').on('data', c => { out += c })
    child.stderr.setEncoding('utf8').on('data', c => { err = (err + c).slice(-500) })
    child.once('close', (code, signal) => {
      let message = out.trim()
      try {
        const j = JSON.parse(out)
        message = typeof j.response === 'string' ? j.response : message
        if (j.is_error || j.error) error = error || String(j.error || message).slice(0, 500)
      } catch { /* keep raw text */ }
      const ok = code === 0 && !error
      resolve({ exitCode: code, report: { ok, message, error: error || (ok ? null : err || `agy exited with ${signal || code}`) } })
    })
  })
}

function parseRunArgs(rest) {
  let level = 'high', detach = false, worker = null
  const pos = []
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--level') level = rest[++i]
    else if (rest[i] === '--detach') detach = true
    else if (rest[i] === '--detached-worker') worker = rest[++i]
    else pos.push(rest[i])
  }
  if (!LEVELS.includes(level)) throw new Error('--level must be high or xhigh')
  return { level, detach, worker, pos }
}

async function main([cmd, ...rest]) {
  if (cmd === 'usage') return console.log(JSON.stringify(saveUsage()))
  if (cmd === 'paths' && rest.length === 2) {
    fs.mkdirSync(RUN_ROOT, { recursive: true })
    return console.log(JSON.stringify(runPaths(path.resolve(rest[0]), rest[1])))
  }
  if (cmd === 'wait' && rest.length >= 1 && rest.length <= 2) {
    const seconds = rest[1] === undefined ? 540 : Number(rest[1])
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 540) throw new Error('wait seconds must be between 0 and 540')
    return console.log(JSON.stringify(await waitForStatus(rest[0], seconds)))
  }
  const { level, detach, worker, pos } = cmd === 'run' ? parseRunArgs(rest) : {}
  if (cmd !== 'run' || pos.length !== 2) {
    throw new Error('usage: node scripts/agy.js usage | paths <dir> <item> | run <dir> <briefFile> [--level high|xhigh] [--detach] | wait <statusFile> [seconds<=540]')
  }
  const dir = path.resolve(pos[0]), briefFile = path.resolve(pos[1])
  const running = { status: 'running', exitCode: null, lastReport: '' }

  if (detach) {
    const brief = path.parse(briefFile)
    const statusFile = brief.dir === RUN_ROOT && brief.ext === '.md' && brief.name.endsWith(`-${workdirHash(dir)}`)
      ? path.join(RUN_ROOT, `${brief.name}.json`)
      : runPaths(dir, brief.name).statusFile
    fs.mkdirSync(RUN_ROOT, { recursive: true })
    writeStatus(statusFile, running)
    saveUsage()
    const child = spawn(process.execPath, [__filename, 'run', dir, briefFile, '--level', level, '--detached-worker', statusFile], {
      detached: true, stdio: 'ignore', windowsHide: true,
    })
    try {
      await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject) })
      child.unref()
    } catch (err) {
      writeStatus(statusFile, { ...running, status: 'failed', error: err.message })
    }
    return console.log(JSON.stringify({ statusFile }))
  }

  if (worker) {
    try {
      const { exitCode, report } = await runAgy(dir, briefFile, level)
      writeStatus(worker, { status: report.ok ? 'done' : 'failed', exitCode, lastReport: report.message || '', error: report.reason || report.error })
      saveUsage()
    } catch (err) {
      writeStatus(worker, { ...running, status: 'failed', error: err.message })
      saveUsage()
    }
    return
  }

  const { report } = await runAgy(dir, briefFile, level)
  console.log(JSON.stringify({ ...report, usage: report.usage ?? saveUsage() }))
  process.exitCode = report.ok ? 0 : 2
}

if (require.main === module) {
  main(process.argv.slice(2)).catch(err => {
    console.error(err.message)
    process.exitCode = 1
  })
}
module.exports = { parseUsage, buildArgs, parseRunArgs }
