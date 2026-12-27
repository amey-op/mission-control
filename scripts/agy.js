// Run one coding task on agy (Antigravity CLI, the second worker tier after Codex) and report the result and plan usage.
// Usage:
//   node scripts/agy.js usage                          -> agy 5h and weekly usage from `agy usage`
//   node scripts/agy.js paths <dir> <item>             -> temporary briefFile and statusFile paths
//   node scripts/agy.js run <dir> <briefFile> [--level high|xhigh] [--detach]
//   node scripts/agy.js wait <statusFile> [seconds]    -> prints the status, waiting up to 540 seconds
// The brief must say: exact files, what done looks like, no git. Exit code 2 = agy is over its limit or failed: fall back to Claude.
const { spawn, execFileSync } = require('child_process')
const { createHash } = require('crypto')
const { once } = require('events')
const fs = require('fs')
const path = require('path')
const os = require('os')
const { setTimeout: delay } = require('timers/promises')
const { findProgram, childEnv } = require('./platform')

function resolveExe({ env = process.env, ...inputs } = {}) {
  return env.AGY_EXE || findProgram('agy', { env, ...inputs })
}
const EXE = resolveExe()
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
    return parseUsage(execFileSync(EXE, ['usage'], { env: childEnv(), encoding: 'utf8', timeout: 30_000, windowsHide: true }))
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

function runnerDied({ runnerPid, heartbeatAt }) {
  const heartbeat = typeof heartbeatAt === 'string' ? Date.parse(heartbeatAt) : heartbeatAt
  if (Number.isFinite(heartbeat) && Date.now() - heartbeat > 120_000) return true
  if (!Number.isInteger(runnerPid) || runnerPid <= 0) return false
  try {
    process.kill(runnerPid, 0)
    return false
  } catch (err) {
    return err.code === 'ESRCH'
  }
}

async function waitForStatus(file, seconds) {
  const deadline = performance.now() + seconds * 1000
  for (;;) {
    const snapshot = fs.readFileSync(file, 'utf8')
    const status = JSON.parse(snapshot)
    if (status.status !== 'running') return status
    if (runnerDied(status)) {
      // The runner may have written its final report during the liveness check.
      if (fs.readFileSync(file, 'utf8') !== snapshot) continue
      const failed = { ...status, status: 'failed', error: 'worker process died without a report' }
      writeStatus(file, failed)
      return failed
    }
    const remaining = deadline - performance.now()
    if (remaining <= 0) return status
    await delay(Math.min(500, remaining))
  }
}

function runAgy(dir, briefFile, level, onChild) {
  const before = usage()
  if (before && !before.ok) return Promise.resolve({ exitCode: null, report: { ok: false, reason: 'agy over limit', usage: before } })
  const brief = fs.readFileSync(briefFile, 'utf8') + '\n\nRules: do not run git. Edit only the files named. End with a short report: files changed, checks run.'
  return new Promise(resolve => {
    let out = '', err = '', error = null
    const child = spawn(EXE, buildArgs(brief, level), { cwd: dir, env: childEnv(), timeout: 30 * 60_000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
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
    if (child.pid) onChild?.(child.pid)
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
    saveUsage()
    const child = spawn(process.execPath, [__filename, 'run', dir, briefFile, '--level', level, '--detached-worker', statusFile], {
      detached: true, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true,
    })
    child.stdin.on('error', () => {})
    try {
      await once(child, 'spawn')
      writeStatus(statusFile, { ...running, runnerPid: child.pid, heartbeatAt: Date.now() })
      // Release the worker only after its initial status is on disk.
      child.stdin.end('start')
      child.unref()
    } catch (err) {
      child.stdin.destroy()
      writeStatus(statusFile, { ...running, status: 'failed', error: err.message })
    }
    return console.log(JSON.stringify({ statusFile }))
  }

  if (worker) {
    const { done } = await process.stdin[Symbol.asyncIterator]().next()
    if (done) return
    running.runnerPid = process.pid
    const updateStatus = updates => {
      const current = JSON.parse(fs.readFileSync(worker, 'utf8'))
      if (current.status === 'running' && current.runnerPid === running.runnerPid) {
        writeStatus(worker, { ...running, ...updates, heartbeatAt: Date.now() })
      }
    }
    const heartbeat = setInterval(updateStatus, 30_000)
    heartbeat.unref()
    try {
      const { exitCode, report } = await runAgy(dir, briefFile, level, childPid => {
        running.childPid = childPid
        updateStatus()
      })
      updateStatus({ status: report.ok ? 'done' : 'failed', exitCode, lastReport: report.message || '', error: report.reason || report.error })
    } catch (err) {
      updateStatus({ status: 'failed', error: err.message })
    } finally {
      clearInterval(heartbeat)
    }
    saveUsage()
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
module.exports = { parseUsage, buildArgs, parseRunArgs, resolveExe }
