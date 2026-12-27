// Run one coding task on Codex (the lead's grunt-work worker) and report the result and the Codex plan usage.
// Usage:
//   node scripts/codex.js usage                       -> Codex 5h and weekly usage from the newest session log
//   node scripts/codex.js paths <dir> <item>           -> temporary briefFile and statusFile paths
//   node scripts/codex.js run <dir> <briefFile> [--detach]
//   node scripts/codex.js wait <statusFile> [seconds] -> prints the status, waiting up to 540 seconds
// The brief must say: exact files, what done looks like, no git. Codex runs in its workspace-write sandbox
// (writes only inside <dir>) with approvals off. Exit code 2 = Codex is over its limit or failed: do the work in Claude.
const { spawn } = require('child_process')
const { createHash } = require('crypto')
const { once } = require('events')
const fs = require('fs')
const path = require('path')
const os = require('os')
const { createInterface } = require('readline')
const { setTimeout: delay } = require('timers/promises')
const { findProgram, childEnv } = require('./platform')

// Fallback: the Codex app's folder name carries its version, so it moves on every app update: look it up each run.
function resolveExe({ platform = process.platform, env = process.env, home = os.homedir(), exists = fs.existsSync,
  exec = require('child_process').execFileSync } = {}) {
  if (env.CODEX_EXE) return env.CODEX_EXE
  if (platform !== 'win32') return findProgram('codex', { platform, env, home, exists })
  // The npm CLI first: it ships the Windows sandbox helper next to it. The app's own codex.exe (26.12+) does not,
  // so its workspace-write sandbox cannot start and every file write fails.
  const npmExe = path.win32.join(env.APPDATA || '', 'npm', 'node_modules', '@openai', 'codex', 'node_modules',
    '@openai', 'codex-win32-x64', 'vendor', 'x86_64-pc-windows-msvc', 'bin', 'codex.exe')
  if (exists(npmExe)) return npmExe
  try {
    const out = exec('powershell', ['-NoProfile', '-Command',
      "(Get-AppxPackage -Name 'OpenAI.Codex' | Sort-Object Version -Descending | Select-Object -First 1).InstallLocation"],
      { encoding: 'utf8', timeout: 15000 }).trim()
    const exe = out && path.win32.join(out, 'app', 'resources', 'codex.exe')
    if (exe && exists(exe)) return exe
  } catch {}
  return 'codex'
}
const MODEL = process.env.CODEX_MODEL || 'gpt-6.2-sol'
const LIMIT_PCT = 90 // at or over this in either window, the lead stops sending work to Codex
const RUN_ROOT = path.resolve(os.tmpdir(), 'mc-codex')

const workdirHash = dir => createHash('sha256').update(dir).digest('hex').slice(0, 16)
function runPaths(dir, item) {
  const base = path.join(RUN_ROOT, `${encodeURIComponent(item)}-${workdirHash(dir)}`)
  return { briefFile: `${base}.md`, statusFile: `${base}.json` }
}

function newestSession() {
  const root = path.join(os.homedir(), '.codex', 'sessions')
  let best = null
  const walk = d => {
    for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.name.endsWith('.jsonl')) {
        const t = fs.statSync(p).mtimeMs
        if (!best || t > best.t) best = { p, t }
      }
    }
  }
  walk(root)
  return best && best.p
}

function usage() {
  const f = newestSession()
  if (!f) return null
  const m = [...fs.readFileSync(f, 'utf8').matchAll(/"rate_limits":(\{.*?"secondary":\{[^}]*\})/g)].pop()
  if (!m) return null
  try {
    const r = JSON.parse(m[1] + '}')
    // a window whose reset time has passed is fresh again: 0% and no stale reset time
    const w = x => x && (x.resets_at * 1000 <= Date.now() ? { usedPct: 0 } : { usedPct: x.used_percent, resetsAt: new Date(x.resets_at * 1000).toISOString() })
    const out = { fiveHour: w(r.primary), week: w(r.secondary) }
    out.ok = (out.fiveHour?.usedPct ?? 0) < LIMIT_PCT && (out.week?.usedPct ?? 0) < LIMIT_PCT
    return out
  } catch {
    return null
  }
}

function writeStatus(file, status) {
  // Replace the status atomically so wait never reads a partially written report.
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

async function runCodex(dir, briefFile, onReport, onChild) {
  const before = usage()
  if (before && !before.ok) {
    return { exitCode: null, report: { ok: false, reason: 'codex over limit', usage: before } }
  }
  const brief = fs.readFileSync(briefFile, 'utf8') + '\n\nRules: do not run git. Edit only the files named. End with a short report: files changed, checks run.'
  const exe = resolveExe()
  const child = spawn(exe, ['exec', '--json', '-m', MODEL, '-s', 'workspace-write', '-c', 'approval_policy="never"',
    '--skip-git-repo-check', '-C', dir, '-'], { env: childEnv(), timeout: 30 * 60_000, windowsHide: true })
  let message = '', tokens = null, error = null, stderr = ''
  child.on('error', err => { error = err.message })
  child.stdin.on('error', err => { if (err.code !== 'EPIPE') error = err.message })
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr = (stderr + chunk).slice(-500) })
  const closed = new Promise(resolve => child.once('close', (code, signal) => resolve({ code, signal })))
  child.stdin.end(brief)
  if (child.pid) onChild?.(child.pid)

  try {
    for await (const line of createInterface({ input: child.stdout, crlfDelay: Infinity })) {
      let d
      try { d = JSON.parse(line) } catch { continue }
      if (d?.type === 'item.completed' && d.item?.type === 'agent_message') {
        message = d.item.text
        onReport?.(message)
      }
      if (d?.type === 'turn.completed') tokens = d.usage
      if (d?.type === 'error' || d?.type === 'turn.failed') error = JSON.stringify(d).slice(0, 500)
    }
  } catch (err) {
    error = err.message
    child.stdout.resume()
  }
  const { code, signal } = await closed
  const ok = code === 0 && !error
  return { exitCode: code, report: { ok, message, tokens, error: error || (ok ? null : stderr || `Codex exited with ${signal || code}`) } }
}

async function main([cmd, arg, briefFile, mode, file]) {
  if (cmd === 'usage') return console.log(JSON.stringify(usage()))
  if (cmd === 'paths' && arg && briefFile && !mode) {
    fs.mkdirSync(RUN_ROOT, { recursive: true })
    return console.log(JSON.stringify(runPaths(path.resolve(arg), briefFile)))
  }
  if (cmd === 'wait' && arg && !mode) {
    const seconds = briefFile === undefined ? 540 : Number(briefFile)
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 540) throw new Error('wait seconds must be between 0 and 540')
    return console.log(JSON.stringify(await waitForStatus(arg, seconds)))
  }
  if (cmd !== 'run' || !arg || !briefFile || (mode && mode !== '--detach' && !(mode === '--detached-worker' && file))) {
    throw new Error('usage: node scripts/codex.js usage | paths <dir> <item> | run <dir> <briefFile> [--detach] | wait <statusFile> [seconds<=540]')
  }

  const dir = path.resolve(arg)
  const running = { status: 'running', exitCode: null, lastReport: '' }
  if (mode === '--detach') {
    const brief = path.parse(path.resolve(briefFile))
    const statusFile = brief.dir === RUN_ROOT && brief.ext === '.md' && brief.name.endsWith(`-${workdirHash(dir)}`)
      ? path.join(RUN_ROOT, `${brief.name}.json`)
      : runPaths(dir, brief.name.replace(/^\.codex-brief-/, '')).statusFile
    fs.mkdirSync(RUN_ROOT, { recursive: true })
    const worker = spawn(process.execPath, [__filename, 'run', dir, path.resolve(briefFile), '--detached-worker', statusFile], {
      detached: true, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true,
    })
    worker.stdin.on('error', () => {})
    try {
      await once(worker, 'spawn')
      writeStatus(statusFile, { ...running, runnerPid: worker.pid, heartbeatAt: Date.now() })
      // Release the worker only after its initial status is on disk.
      worker.stdin.end('start')
      worker.unref()
    } catch (err) {
      worker.stdin.destroy()
      writeStatus(statusFile, { ...running, status: 'failed', error: err.message })
    }
    return console.log(JSON.stringify({ statusFile }))
  }

  if (mode === '--detached-worker') {
    const { done } = await process.stdin[Symbol.asyncIterator]().next()
    if (done) return
    running.runnerPid = process.pid
    const updateStatus = updates => {
      const current = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (current.status === 'running' && current.runnerPid === running.runnerPid) {
        writeStatus(file, { ...running, ...updates, heartbeatAt: Date.now() })
      }
    }
    const heartbeat = setInterval(updateStatus, 30_000)
    heartbeat.unref()
    try {
      const { exitCode, report } = await runCodex(dir, briefFile, lastReport => {
        running.lastReport = lastReport
        updateStatus()
      }, childPid => {
        running.childPid = childPid
        updateStatus()
      })
      updateStatus({ status: report.ok ? 'done' : 'failed', exitCode, error: report.reason || report.error })
    } catch (err) {
      updateStatus({ status: 'failed', error: err.message })
    } finally {
      clearInterval(heartbeat)
    }
    return
  }

  const { report } = await runCodex(dir, briefFile)
  console.log(JSON.stringify({ ...report, usage: report.usage ?? usage() }))
  process.exitCode = report.ok ? 0 : 2
}

if (require.main === module) {
  main(process.argv.slice(2)).catch(err => {
    console.error(err.message)
    process.exitCode = 1
  })
}
module.exports = { resolveExe }
