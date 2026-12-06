import { KIND, pace, resumable, spent, unpark } from './budget'
import type { readCodexUsage } from './codexusage'
import { fileUsageSink } from './orch'
import { homeOf, type Host } from './shared'
import { saveBudget, type BudgetStoreHost, type ShipCommandHost } from './shipcmd'
import { C } from './theme'
import type { Kit, UsagePeriod } from './ui/contract'
import { drawUsage, type BudgetView } from './ui/usage'
import { byChat, byDay, byProject, lastDays, scanFiles, spentSince, sumTotal, type UsageRow } from './usage'

export type UsageTabHost = Host & BudgetStoreHost & Pick<ShipCommandHost, 'bud' | 'budgetState'> & {
  ui: { invalidate: (component: 'ui.render') => void }
}

// The transcript cache, selected period, and ledger selection last for this mod load.
let usageRows: UsageRow[] | null = null
let usagePeriod: UsagePeriod = '7d'
// the chat picked in Usage; the ledger shows it until another is picked
let ledgerPick: string | null = null

/** Usage rows for the chosen period, read once on first use. */
async function periodRows(h: UsageTabHost): Promise<UsageRow[]> {
  let all: UsageRow[] = usageRows ?? []
  if (usageRows === null) {
    usageRows = [] // started: a slow read is not begun twice
    all = await loadUsage(h).catch(() => [] as UsageRow[])
  }
  const today = new Date(await h.clock.now()).toISOString().slice(0, 10)
  const p = usagePeriod
  return p === 'all' ? all : lastDays(all, today, p === 'today' ? 1 : p === '7d' ? 7 : 30)
}

/** Reads every transcript under ~/.claude/projects once; rows are one per project, chat and day. */
async function loadUsage(h: UsageTabHost) {
  const root = `${await homeOf(h)}/.claude/projects`
  const list = async (dir: string) => {
    try {
      return (await h.fs.list(dir)).map(e => e.name)
    } catch {
      return [] as string[]
    }
  }
  const files: Record<string, string> = {}
  const take = async (rel: string) => {
    try {
      files[rel] = String(await h.fs.read(`${root}/${rel}`))
    } catch {
      // unreadable transcript: skip
    }
  }
  for (const proj of await list(root)) {
    for (const name of await list(`${root}/${proj}`)) {
      if (name.endsWith('.jsonl')) await take(`${proj}/${name}`)
      else
        for (const f of await list(`${root}/${proj}/${name}/subagents`))
          if (f.endsWith('.jsonl')) await take(`${proj}/${name}/subagents/${f}`)
    }
  }
  const rows = scanFiles(files)
  usageRows = rows
  h.ui.invalidate('ui.render')
  return rows
}

/** The Usage tab's Budget section, from the stored budget, the latest rate-limit reading and the usage log. */
async function budgetView(h: UsageTabHost): Promise<BudgetView | undefined> {
  const b = await h.bud.budget.get()
  if (b === null) return undefined
  const reading = await h.bud.reading.get()
  const used = spent(b, reading)
  const windows: BudgetView['windows'] = []
  for (const [key, label] of [['fiveHour', '5-hour'], ['week', 'Weekly']] as const) {
    const w = b[key]
    if (!w) continue
    const r = reading.find(x => x.kind === KIND[key])
    windows.push({ key, label, used: used[key] ?? 0, cap: w.cap, ...(r ? { percentUsed: r.percentUsed } : {}), ...(r?.resetsAt ? { resetsAt: r.resetsAt } : {}) })
  }
  let tokens = 0
  try {
    tokens = spentSince(await (await fileUsageSink(h)).read(), b.setAt).tokens
  } catch {
    // no log yet
  }
  const later = (await h.bud.later.get()).map(q => ({ id: q.id, label: q.id, reason: q.reason, ready: resumable(q) }))
  return { windows, pace: pace(b, reading), tokens, later }
}

export async function renderUsageTab(h: UsageTabHost, kit: Kit, width: number) {
  const period = usagePeriod
  const rows = await periodRows(h)
  const budget = await budgetView(h)
  // read by the office tick at most once a minute; drawing never touches the disk
  let codex = null as Awaited<ReturnType<typeof readCodexUsage>>
  try {
    codex = (((await h.store.get('codexUsage')) as { value?: typeof codex } | undefined)?.value) ?? null
  } catch {
    codex = null
  }
  const usage = drawUsage(
    kit,
    {
      width,
      period,
      isLoaded: true,
      total: sumTotal(rows),
      days: byDay(rows).map(b => ({ day: b.key, tokens: b.tokens })),
      projects: byProject(rows).map(b => ({
        name: b.key,
        tokens: b.tokens,
        chat: byChat(rows.filter(r => r.project === b.key))[0]?.key,
      })),
      chats: byChat(rows).map(b => ({ id: b.key, tokens: b.tokens })),
      ...(budget ? { budget } : {}),
    },
    {
      resume: async id => {
        await h.budgetState.later.set(q => unpark(q, [id]))
        await saveBudget(h, 'later', await h.budgetState.later.get())
        h.ui.toast(`${id} is runnable again; the lead can dispatch it.`)
      },
      open: chat => {
        ledgerPick = chat
        return h.st.tab.set(() => 'ledger')
      },
      setPeriod: p => {
        usagePeriod = p
        h.ui.invalidate('ui.render')
      },
      refresh: async () => void (await loadUsage(h).catch(() => null)),
    },
  )
  const line = codex
    ? `Codex  ${codex.fiveHour.usedPct}% used (5h)  ${codex.week.usedPct}% used (week)`
    : 'Codex  Usage unavailable'
  return kit.Box({
    flexDirection: 'column',
    gap: 1,
    children: [kit.Text({ dimColor: !codex, color: codex?.ok === false ? C.red : undefined, wrap: 'truncate', children: line }), usage],
  })
}

export async function ledgerUsage(h: UsageTabHost) {
  const chat = ledgerPick ?? (await Promise.resolve(h.session.id()).catch(() => ''))
  const rows = await periodRows(h)
  return { chat, total: sumTotal(rows), mine: sumTotal(rows.filter(r => r.chat === chat)) }
}
