type SessionEntry = { name: string; kind: 'file' | 'dir' | 'other'; mtimeMs: number }
type UsageFs = {
  list(path: string): Promise<readonly SessionEntry[]>
  read(path: string): Promise<unknown>
}

type UsageWindow = { usedPct: number; resetsAt?: string }
export type CodexUsage = { fiveHour: UsageWindow; week: UsageWindow; ok: boolean }

type RateWindow = { used_percent?: unknown; resets_at?: unknown }
type RateLimits = { primary?: RateWindow | null; secondary?: RateWindow | null }

function usageWindow(w: RateWindow | null | undefined, now: number): UsageWindow | null {
  if (typeof w?.used_percent !== 'number' || !Number.isFinite(w.used_percent) || typeof w.resets_at !== 'number') return null
  const reset = new Date(w.resets_at * 1000)
  if (!Number.isFinite(reset.getTime())) return null
  if (reset.getTime() <= now) return { usedPct: 0 }
  return { usedPct: w.used_percent, resetsAt: reset.toISOString() }
}

/** Read the last rate-limit snapshot in the most recently modified Codex session. */
export async function readCodexUsage(fs: UsageFs, home: string, now = Date.now()): Promise<CodexUsage | null> {
  if (!home) return null
  let newest: { path: string; mtimeMs: number } | undefined
  const walk = async (dir: string) => {
    for (const entry of await fs.list(dir)) {
      const path = `${dir}/${entry.name}`
      if (entry.kind === 'dir') await walk(path)
      else if (entry.kind === 'file' && entry.name.endsWith('.jsonl') && (!newest || entry.mtimeMs > newest.mtimeMs)) {
        newest = { path, mtimeMs: entry.mtimeMs }
      }
    }
  }

  try {
    await walk(`${home.replace(/\\/g, '/').replace(/\/+$/, '')}/.codex/sessions`)
    if (!newest) return null
    const lines = String(await fs.read(newest.path)).split('\n')
    for (const line of lines.reverse()) {
      if (!line.includes('"rate_limits"')) continue
      let limits: RateLimits | null | undefined
      try {
        const row = JSON.parse(line) as { rate_limits?: RateLimits; payload?: { rate_limits?: RateLimits } } | null
        limits = row?.payload?.rate_limits ?? row?.rate_limits
      } catch {
        continue // a session can be read while its last line is being written
      }
      if (limits == null) continue
      const fiveHour = usageWindow(limits.primary, now)
      const week = usageWindow(limits.secondary, now)
      if (!fiveHour || !week) return null
      return { fiveHour, week, ok: fiveHour.usedPct < 90 && week.usedPct < 90 }
    }
  } catch {
    // Codex sessions may be absent or unreadable.
  }
  return null
}
