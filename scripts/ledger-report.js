const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const externalTiers = ['codex', 'agy']
const workerId = agent => /^worker:([^/]+)/.exec(agent)?.[1]
const count = value => Number.isFinite(value) && value >= 0 ? value : 0
const time = value => {
  const ms = typeof value === 'string' ? Date.parse(value) : value
  return Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? ms : null
}
const runStart = id => time(Number(/(?:^plan:|@)(\d+)$/.exec(id)?.[1]))

function jsonFiles(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter(entry => entry.isFile() && entry.name.endsWith('.json')).map(entry => entry.name).sort()
  } catch { return [] }
}

function parse(text) {
  try { return JSON.parse(text) } catch { return null }
}

function readRecords(file) {
  let text
  try { text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '') } catch { return [] }
  const data = parse(text)
  if (data !== null) return Array.isArray(data) ? data : [data]
  // Recover individual records when a line in a JSONL log is incomplete.
  return text.split(/\r?\n/).map(line => parse(line.trim().replace(/,$/, ''))).filter(Boolean)
}

function collectRuns(boardsDir) {
  const runs = new Map()
  for (const data of readRecords(path.join(boardsDir, 'usage-log.json'))) {
    for (const row of Array.isArray(data?.rows) ? data.rows : [data]) {
      if (typeof row?.runId !== 'string' || !row.runId.trim() || typeof row.agent !== 'string') continue
      if (!runs.has(row.runId)) {
        runs.set(row.runId, { runId: row.runId, start: runStart(row.runId), first: Infinity, last: -Infinity,
          rows: [], boards: new Set(), items: [] })
      }
      const run = runs.get(row.runId)
      const at = time(row.at)
      if (at !== null) {
        run.first = Math.min(run.first, at)
        run.last = Math.max(run.last, at)
      }
      if (typeof row.board === 'string' && row.board) run.boards.add(row.board)
      run.rows.push(row)
    }
  }
  return runs
}

function readEvents(dir) {
  const records = jsonFiles(dir).flatMap(file => readRecords(path.join(dir, file)).map(data => ({ file, data })))
  const covered = new Set(records.flatMap(({ data }) => Array.isArray(data?.files) ? data.files : []))
  const eventOrder = event => event.type === 'add' ? 0 : event.status === 'doing' ? 1 : event.type === 'handoff' ? 2 : 3
  return records.flatMap(({ file, data }) => Array.isArray(data?.events) ? data.events : covered.has(file) ? [] : [data])
    .filter(event => time(event?.t) !== null && typeof (event.item?.id ?? event.id) === 'string')
    .sort((a, b) => time(a.t) - time(b.t) || eventOrder(a) - eventOrder(b))
}

function boardItems(events) {
  const items = []
  const latest = new Map()
  for (const event of events) {
    const id = event.item?.id ?? event.id
    if (event.type === 'add' && event.item) {
      const item = { ...event.item, id, runId: event.runId ?? event.item.runId,
        added: time(event.item.addedAt) ?? time(event.t), by: event.by, events: [] }
      latest.set(id, [...(latest.get(id) ?? []), item])
      items.push(item)
    } else {
      const candidates = latest.get(id) ?? []
      const eligible = candidates.filter(item => !event.runId || !item.runId || item.runId === event.runId)
      const item = eligible.findLast(item => event.runId && item.runId === event.runId) ??
        eligible.findLast(item => item.by === event.by) ?? eligible.at(-1)
      if (item) {
        item.runId ??= event.runId
        item.events.push(event)
      }
    }
  }
  return items
}

function linkBoards(boardsDir, runs) {
  const tierHistory = new Map()
  let boards
  try { boards = fs.readdirSync(boardsDir, { withFileTypes: true }).filter(entry => entry.isDirectory()) } catch { return tierHistory }
  const byWorker = new Map()
  for (const run of runs.values()) {
    for (const id of new Set(run.rows.map(row => workerId(row.agent)).filter(Boolean))) {
      if (!byWorker.has(id)) byWorker.set(id, [])
      byWorker.get(id).push(run)
    }
  }
  for (const { name } of boards) {
    const cohorts = new Map()
    const events = readEvents(path.join(boardsDir, name, 'events'))
    if (!name.startsWith('bench-')) {
      for (const event of events) {
        if (!['add', 'dispatch', 'escalate'].includes(event.type)) continue
        const { item } = event
        const tier = event.tier ?? item?.tier
        if (typeof tier !== 'string' || !tier) continue
        const id = item?.id ?? event.id
        if (!tierHistory.has(id)) tierHistory.set(id, [])
        tierHistory.get(id).push({ board: name, at: time(event.t), tier, runId: event.runId ?? item?.runId ??
          (event.type === 'add' && time(item?.addedAt) !== null ? `plan:${time(item.addedAt)}` : null) })
      }
    }
    for (const item of boardItems(events)) {
      const key = JSON.stringify([item.by, item.added])
      if (!cohorts.has(key)) cohorts.set(key, [])
      cohorts.get(key).push(item)
    }
    for (const items of cohorts.values()) {
      const matches = new Map()
      for (const item of items) {
        // The local plan stamps every item with its creation time before mirroring it.
        const explicit = item.runId
        const plan = runs.get(explicit ?? `plan:${item.added}`)
        if (plan) {
          matches.set(item, plan)
        } else if (!explicit) {
          const activity = [item.startedAt, item.reviewAt, item.endedAt, ...item.events.map(event => event.t)].map(time)
          const possible = (byWorker.get(item.id) ?? []).filter(run => activity.some(at =>
            at !== null && at >= (run.start ?? run.first) && at <= run.last))
          if (possible.length === 1) matches.set(item, possible[0])
        }
      }
      const cohortRuns = new Set(matches.values())
      for (const item of items) {
        const run = matches.get(item) ?? (!item.runId && cohortRuns.size === 1 ? cohortRuns.values().next().value : null)
        if (!run) continue
        run.boards.add(name)
        run.items.push({ ...item, board: name, ...itemTiming(item, run) })
      }
    }
  }
  for (const history of tierHistory.values()) history.sort((a, b) => a.at - b.at)
  return tierHistory
}

function tierAt(history, row, board) {
  const at = time(row.at)
  if (at === null || !history) return undefined
  const eligible = history.filter(entry => entry.at <= at && (!row.board || row.board === entry.board))
  const explicit = eligible.findLast(entry => entry.runId === row.runId)
  // A later dispatch can omit the run identifier even when its add identifies the run.
  const preferredBoard = explicit?.board ?? board
  return (eligible.findLast(entry => entry.board === preferredBoard) ?? eligible.at(-1))?.tier
}

function itemTiming(item, run) {
  let first = null, last = null, serialMs = null, start = null
  const attempts = []
  const exact = item.runId === run.runId || item.added === run.start
  const inRun = value => {
    const at = time(value)
    return at !== null && (exact || (at >= (run.start ?? run.first) && at <= run.last))
  }
  const events = item.events.filter(event => inRun(event.t))
  if (!events.some(event => event.status === 'doing') && inRun(item.startedAt)) {
    events.unshift({ status: 'doing', t: item.startedAt })
  }
  if (!events.some(event => event.type === 'handoff') && item.handoff && inRun(item.reviewAt)) {
    events.push({ type: 'handoff', t: item.reviewAt })
  }
  if (!events.some(event => event.status === 'done' || event.type === 'accept') && inRun(item.endedAt)) {
    events.push({ status: 'done', t: item.endedAt })
  }
  for (const event of events.sort((a, b) => time(a.t) - time(b.t))) {
    const at = time(event.t)
    if (event.status === 'doing' && start === null) {
      start = at
      first ??= start
    }
    if (event.type === 'handoff' && start !== null) serialMs = (serialMs ?? 0) + at - start
    if (event.status === 'done' || event.type === 'accept' || event.status === 'accept') last = at
    if (start !== null && (event.type === 'handoff' || event.type === 'accept' || ['todo', 'done', 'accept'].includes(event.status))) {
      attempts.push({ start, end: at })
      start = null
    }
  }
  if (start !== null) attempts.push({ start, end: Infinity })
  return { first, last, serialMs, attempts }
}

// Standard Opus 5.5 prices in USD per million tokens.
// https://platform.claude.com/docs/en/about-claude/pricing
function tokenUsage(record) {
  const usage = record?.tokens && typeof record.tokens === 'object' ? record.tokens : record?.usage ?? record
  const input = usage?.input ?? usage?.input_tokens
  const output = usage?.output ?? usage?.output_tokens
  const cacheRead = count(usage?.cacheRead ?? usage?.cache_read_input_tokens ?? usage?.cached_input_tokens)
  const cacheWrite1h = count(usage?.cacheWrite1h ?? usage?.cache_creation?.ephemeral_1h_input_tokens)
  const cacheWrite = count(usage?.cacheWrite ?? usage?.cache_creation_input_tokens ??
    (count(usage?.cache_creation?.ephemeral_5m_input_tokens) + cacheWrite1h))
  const split = [input, output].some(Number.isFinite) || cacheRead > 0 || cacheWrite > 0
  // Codex counts cached input inside input_tokens. Claude reports it separately.
  const uncached = Math.max(0, count(input) - (Number.isFinite(usage?.cached_input_tokens) ? cacheRead : 0))
  const tokens = uncached + count(output) + cacheRead + cacheWrite
  const total = Math.max(count(record?.tokens ?? usage?.total_tokens), tokens)
  return {
    tokens: total,
    splitTokens: split ? tokens : 0,
    opusUsd: split ? (4 * uncached + 20 * count(output) + 0.2 * cacheRead + 5 * cacheWrite +
      3 * Math.min(cacheWrite, cacheWrite1h)) / 1e6 : 0,
  }
}

function statusUsage(tempDir, runs) {
  const byItem = new Map()
  for (const run of runs) {
    for (const item of run.items) {
      if (!byItem.has(item.id)) byItem.set(item.id, [])
      byItem.get(item.id).push({ run, item })
    }
  }
  const attributed = new Map()
  for (const tier of externalTiers) {
    const dir = path.join(tempDir, `mc-${tier}`)
    for (const file of jsonFiles(dir)) {
      const status = readRecords(path.join(dir, file))[0]
      const filenameId = file.match(/^(.*)-[a-f0-9]{16}\.json$/i)?.[1]
      let id = status?.itemId ?? status?.id
      try { id ??= filenameId && decodeURIComponent(filenameId) } catch { continue }
      if (typeof status?.status !== 'string') continue
      const usage = tokenUsage(status)
      if (!usage.tokens) continue
      const started = time(status.startedAt)
      const heartbeat = time(status.heartbeatAt ?? status.heartbeat)
      const candidates = (byItem.get(id) ?? []).filter(({ run, item }) => {
        if ((status.runId && status.runId !== run.runId) || (status.board && status.board !== item.board)) return false
        if (status.runId) return true
        // A heartbeat may fall after a handoff, but must precede the item's acceptance.
        return item.attempts.some(({ start, end }) => started !== null ? started >= start && started <= end :
          heartbeat !== null && heartbeat >= start && heartbeat <= Math.max(end, item.last ?? end))
      })
      if (candidates.length !== 1) continue
      const [{ run, item }] = candidates
      const key = JSON.stringify([run.runId, item.board, item.id, tier])
      const previous = attributed.get(key)
      const at = heartbeat ?? started ?? -Infinity
      if (!previous || at > previous.at) attributed.set(key, { run, tier, usage, id, at })
    }
  }
  return [...attributed.values()]
}

const emptyUsage = () => ({ usd: 0, tokens: 0 })
function addUsage(target, usage) {
  if (usage.usd === null) target.usd = null
  else if (target.usd !== null) target.usd += usage.usd
  target.tokens += usage.tokens
}

function summarizeRun(run, statuses, tierHistory) {
  const board = run.boards.size === 1 ? run.boards.values().next().value : null
  const items = run.items.filter(item => item.board === board)
  const byId = new Map(items.map(item => [item.id, item]))
  const lead = emptyUsage()
  const workers = new Map()
  const addWorker = (tier, usage, usd) => {
    if (!workers.has(tier)) workers.set(tier, emptyUsage())
    addUsage(workers.get(tier), { usd: externalTiers.includes(tier) ? null : count(usd), tokens: usage.tokens })
    if (tier !== 'agy') {
      workerOpusUsd += usage.opusUsd
      blendedTokens += usage.tokens - usage.splitTokens
    }
  }
  let workerOpusUsd = 0, blendedTokens = 0
  const loggedExternal = new Set()
  const claudeByItem = new Map()
  for (const row of run.rows) {
    const usage = tokenUsage(row)
    if (row.agent === 'lead') {
      addUsage(lead, { usd: count(row.usd), tokens: usage.tokens })
    } else if (workerId(row.agent)) {
      const id = workerId(row.agent)
      const itemTier = tierAt(tierHistory.get(id), row, board)
      // Claude logs worker turns even when the board still shows an earlier external tier.
      const tier = row.tier ?? (externalTiers.includes(itemTier) && count(row.usd) ? 'claude' : itemTier) ?? 'unknown'
      if (externalTiers.includes(tier)) {
        loggedExternal.add(JSON.stringify([id, tier]))
      } else {
        const itemUsage = claudeByItem.get(id) ?? { tokens: 0, splitTokens: 0 }
        itemUsage.tokens += usage.tokens
        itemUsage.splitTokens += usage.splitTokens
        claudeByItem.set(id, itemUsage)
      }
      addWorker(tier, usage, row.usd)
    }
  }
  for (const [id, logged] of claudeByItem) {
    const usage = tokenUsage(byId.get(id)?.usage)
    // A cumulative item split can price its ledger rows if their token totals agree.
    if (!logged.splitTokens && usage.splitTokens && logged.tokens === usage.splitTokens) {
      workerOpusUsd += usage.opusUsd
      blendedTokens -= usage.splitTokens
    }
  }
  for (const { tier, usage, id } of statuses) {
    if (!loggedExternal.has(JSON.stringify([id, tier]))) addWorker(tier, usage, 0)
  }
  const starts = items.map(item => item.first).filter(at => at !== null)
  const ends = items.map(item => item.last).filter(at => at !== null)
  const duration = Math.max(...ends) - Math.min(...starts)
  const wallMs = duration >= 0 ? duration : null
  const serialMs = sumKnown(items.map(item => item.serialMs))
  const at = run.start ?? time(run.first)
  return {
    runId: run.runId, date: at === null ? null : new Date(at).toISOString().slice(0, 10), board,
    itemCount: board === null ? null : byId.size, lead, workers: Object.fromEntries(workers),
    wallMs, serialMs, parallelSavingMs: wallMs === null || serialMs === null ? null : serialMs - wallMs,
    estimatedOpusSoloUsd: blendedTokens && !lead.tokens ? null : lead.usd + workerOpusUsd +
      (lead.tokens ? blendedTokens * lead.usd / lead.tokens : 0),
  }
}

function sumKnown(values) {
  const known = values.filter(value => value !== null)
  return known.length ? known.reduce((sum, value) => sum + value, 0) : null
}

function buildReport({ boardsDir = path.join(os.homedir(), '.claude', 'boards'), tempDir = os.tmpdir() } = {}) {
  const runs = collectRuns(boardsDir)
  const tierHistory = linkBoards(boardsDir, runs)
  const statuses = statusUsage(tempDir, runs.values())
  const results = [...runs.values()].filter(run => ![...run.boards].some(board => board.startsWith('bench-')))
    .sort((a, b) => (b.start ?? time(b.first) ?? -Infinity) - (a.start ?? time(a.first) ?? -Infinity) || a.runId.localeCompare(b.runId))
    .map(run => summarizeRun(run, statuses.filter(status => status.run === run), tierHistory))
  const lead = emptyUsage()
  const workers = new Map()
  for (const run of results) {
    addUsage(lead, run.lead)
    for (const [tier, usage] of Object.entries(run.workers)) {
      if (!workers.has(tier)) workers.set(tier, emptyUsage())
      addUsage(workers.get(tier), usage)
    }
  }
  const totals = { runCount: results.length, lead, workers: Object.fromEntries(workers) }
  for (const field of ['itemCount', 'wallMs', 'serialMs', 'parallelSavingMs', 'estimatedOpusSoloUsd']) {
    totals[field] = sumKnown(results.map(run => run[field]))
  }
  return { runs: results, totals }
}

const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;',
  '"': '&quot;', "'": '&#39;' })[char])
const number = value => value.toLocaleString('en-US')
const usd = value => value === null ? '—' : `$${value.toFixed(4)}`
const duration = value => value === null ? '—' : `${(value / 60000).toFixed(2)} min`

function renderHtml({ runs, totals }) {
  const maximum = Math.max(1, ...runs.flatMap(run => [run.wallMs, run.serialMs]))
  const headings = ['Date / board / run', 'Items', 'Lead', 'Workers by tier', 'Wall', 'Serial', 'Parallel saving', 'Estimated Opus-solo', 'Time comparison']
  const cell = (index, value) => `<td data-label="${headings[index]}">${value}</td>`
  const amounts = ({ usd: cost, tokens }, tier) => `${externalTiers.includes(tier) ? 'Unpriced' : usd(cost)} · ${number(tokens)} tokens`
  const bar = (value, kind) => value === null ? '' : `<span class="${kind}" style="width:${100 * value / maximum}%"></span>`
  const row = (run, total = false) => {
    const name = total ? `Totals · ${number(run.runCount)} runs` :
      `${escape(run.date ?? '—')} · ${escape(run.board ?? 'Unknown board')}<small>${escape(run.runId)}</small>`
    const tiers = Object.entries(run.workers).sort(([a], [b]) => a.localeCompare(b))
      .map(([tier, usage]) => `<div><strong>${escape(tier)}</strong> ${amounts(usage, tier)}</div>`).join('')
    return `<tr>${cell(0, name)}${cell(1, run.itemCount === null ? '—' : number(run.itemCount))}${cell(2, amounts(run.lead))}
      ${cell(3, tiers || '—')}${cell(4, duration(run.wallMs))}${cell(5, duration(run.serialMs))}
      ${cell(6, duration(run.parallelSavingMs))}${cell(7, usd(run.estimatedOpusSoloUsd))}
      ${cell(8, total || (run.wallMs === null && run.serialMs === null) ? '—' :
        `<div class="bars" aria-hidden="true">${bar(run.wallMs, 'wall')}${bar(run.serialMs, 'serial')}</div>`)}</tr>`
  }
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Mission Control ledger report</title>
<style>
  *{box-sizing:border-box}body{margin:0;background:#f3f6f8;color:#182b36;font:15px/1.45 system-ui,sans-serif}
  main{max-width:1440px;margin:auto;padding:clamp(16px,3vw,40px)}h1{margin:0 0 8px;font-size:clamp(24px,4vw,36px)}
  p{max-width:78ch;margin:0 0 12px}table{width:100%;table-layout:fixed;border-collapse:collapse;background:white;font-size:14px}
  th,td{text-align:left;vertical-align:top;padding:9px;border-bottom:1px solid #d9e2e8;overflow-wrap:anywhere}
  th{background:#203c4b;color:white;overflow-wrap:normal}small{display:block;color:#475d69}tfoot{background:#e2edf3;font-weight:600}
  th:nth-child(1){width:23%}th:nth-child(2){width:5%}th:nth-child(3){width:12%}th:nth-child(4){width:16%}
  th:nth-child(5),th:nth-child(6){width:7%}th:nth-child(7){width:9%}th:nth-child(8){width:11%}th:nth-child(9){width:10%}
  tbody tr:nth-child(even){background:#f7fafb}.bars{min-width:64px;padding-top:4px}
  .bars span{display:block;height:6px;margin-bottom:4px;border-radius:4px}.wall{background:#267d9a}.serial{background:#80629e}
  @media(max-width:960px){
    table,tbody,tfoot,tr,td{display:block}table{background:transparent}thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
    tbody tr,tfoot tr{margin-bottom:12px;background:white;border:1px solid #d9e2e8;border-radius:8px;padding:4px 12px}
    td{display:grid;grid-template-columns:minmax(0,41%) minmax(0,1fr);gap:8px;padding:6px 0}
    td:before{content:attr(data-label);font-weight:600}td:first-child,td:nth-child(4){display:block}
    td:first-child:before{display:none}td:nth-child(4):before{display:block}td:last-child{border:0}.bars{min-width:0}
  }
</style>
<main><h1>Mission Control ledger report</h1>
<p>Estimated Opus-solo cost adds logged lead cost to Claude and Codex worker tokens at Opus 5.5 rates, using the run’s lead cost per token for tokens without a recorded split. Codex and agy actual costs are unpriced.</p>
<p>Blue bars show wall time and purple bars show serial time on the same scale. A dash indicates unavailable data. Totals sum the available values. Worker token counts reflect recorded usage.</p>
${runs.length ? '' : '<p>No runs were found.</p>'}
<table><thead><tr>${headings.map(label => `<th scope="col">${label}</th>`).join('')}</tr></thead>
<tbody>${runs.map(run => row(run)).join('')}</tbody><tfoot>${row(totals, true)}</tfoot></table></main></html>`
}

if (require.main === module) {
  const report = buildReport()
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(report, null, 2))
  } else {
    const output = path.resolve(__dirname, '../memory/bench-dashboard/ledger-report.html')
    fs.mkdirSync(path.dirname(output), { recursive: true })
    fs.writeFileSync(output, renderHtml(report), 'utf8')
    console.log(output)
  }
}

module.exports = { buildReport, renderHtml }
