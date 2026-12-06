// Run one coding task on Codex (the lead's grunt-work worker) and report the result and the Codex plan usage.
// Usage:
//   node scripts/codex.js usage                       -> Codex 5h and weekly usage from the newest session log
//   node scripts/codex.js run <dir> <briefFile>       -> runs `codex exec` in <dir> with the brief, prints the
//                                                        final message, tokens and usage as JSON
// The brief must say: exact files, what done looks like, no git. Codex runs in its workspace-write sandbox
// (writes only inside <dir>) with approvals off. Exit code 2 = Codex is over its limit or failed: do the work in Claude.
const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const os = require('os')

const EXE = process.env.CODEX_EXE ||
  'C:/Program Files/WindowsApps/OpenAI.Codex_26.1201.5006.0_x64__2p2nqsd0c76g0/app/resources/codex.exe'
const MODEL = process.env.CODEX_MODEL || 'gpt-6.2-sol'
const LIMIT_PCT = 90 // at or over this in either window, the lead stops sending work to Codex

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

const [cmd, dir, briefFile] = process.argv.slice(2)
if (cmd === 'usage') {
  console.log(JSON.stringify(usage()))
  process.exit(0)
}
if (cmd !== 'run' || !dir || !briefFile) {
  console.error('usage: node scripts/codex.js usage | run <dir> <briefFile>')
  process.exit(1)
}
const before = usage()
if (before && !before.ok) {
  console.log(JSON.stringify({ ok: false, reason: 'codex over limit', usage: before }))
  process.exit(2)
}
const brief = fs.readFileSync(briefFile, 'utf8') + '\n\nRules: do not run git. Edit only the files named. End with a short report: files changed, checks run.'
const res = spawnSync(EXE, ['exec', '--json', '-m', MODEL, '-s', 'workspace-write', '-c', 'approval_policy="never"',
  '--skip-git-repo-check', '-C', dir, '-'], { input: brief, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 30 * 60_000 })
let message = '', tokens = null, error = null
for (const line of String(res.stdout || '').split('\n')) {
  try {
    const d = JSON.parse(line)
    if (d.type === 'item.completed' && d.item?.type === 'agent_message') message = d.item.text
    if (d.type === 'turn.completed') tokens = d.usage
    if (d.type === 'error' || d.type === 'turn.failed') error = JSON.stringify(d).slice(0, 500)
  } catch {}
}
const ok = res.status === 0 && !error
console.log(JSON.stringify({ ok, message, tokens, error: error || (res.status !== 0 ? String(res.stderr || '').slice(-500) : null), usage: usage() }))
process.exit(ok ? 0 : 2)
