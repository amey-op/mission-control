const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { buildReport, renderHtml } = require('./ledger-report')

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-report-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const boardsDir = path.join(root, 'boards')
  const tempDir = path.join(root, 'temp')
  const write = (file, value) => {
    const target = path.join(root, file)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, typeof value === 'string' ? value : JSON.stringify(value))
  }
  return {
    write,
    events: (board, events) => events.forEach((event, index) => write(`boards/${board}/events/${index}.json`, event)),
    usage: rows => write('boards/usage-log.json', { byAgent: { lifetime: { usd: 999 } }, byPhase: {}, rows }),
    report: () => buildReport({ boardsDir, tempDir }),
  }
}

const add = (id, tier, at) => ({ type: 'add', item: { id, title: id, tier, addedAt: at }, t: at })
const status = (id, status, t) => ({ type: 'status', id, status, t })
const handoff = (id, t) => ({ type: 'handoff', id, handoff: { summary: 'Ready' }, t })
const row = (runId, agent, tokens, usd, at) => ({ at, runId, agent, tokens, usd })

test('groups ledger rows by run and items by board, skipping benchmarks', t => {
  const f = fixture(t)
  f.usage([
    row('plan:10', 'lead', 100, 1, 51),
    row('plan:10', 'worker:shared/builder', 50, 0.5, 46),
    row('plan:10', 'other:scout', 60, 3, 26),
    row('plan:20', 'lead', 200, 2, 52),
    row('plan:20', 'worker:shared/writer', 25, 0.25, 48),
    row('plan:30', 'lead', 300, 30, 60),
    row('', 'lead', 300, 30, 60), null, 'malformed',
  ])
  f.events('real-a', [add('shared', 'sonnet', 10), add('second', 'inline', 10)])
  f.events('real-b', [add('shared', 'haiku', 20)])
  f.events('bench-lab', [add('shared', 'opus', 30)])
  f.write('boards/real-a/events/broken.json', '{')
  const { runs, totals } = f.report()
  assert.deepEqual(runs.map(({ runId, board, itemCount }) => [runId, board, itemCount]), [
    ['plan:20', 'real-b', 1], ['plan:10', 'real-a', 2],
  ])
  assert.deepEqual(totals.lead, { usd: 3, tokens: 300 })
  assert.deepEqual(totals.workers, { sonnet: { usd: 0.5, tokens: 50 }, haiku: { usd: 0.25, tokens: 25 } })
  assert.equal(totals.itemCount, 3)
  assert.equal(totals.estimatedOpusSoloUsd, 3.75)
})

test('finds historical worker tiers across boards and applies changes at the usage timestamp', t => {
  const f = fixture(t)
  f.usage([
    row('plan:100', 'lead', 100, 1, 180),
    row('plan:100', 'worker:shared/builder', 10, 0.1, 110),
    row('plan:100', 'worker:shared/builder', 20, 0.2, 130),
    row('plan:100', 'worker:shared/builder', 25, 0.25, 170),
    row('plan:100', 'worker:dispatch-only/writer', 30, 0.3, 140),
    row('plan:100', 'worker:future/builder', 40, 0.4, 150),
    row('plan:100', 'worker:other-board/builder', 50, 0.5, 160),
  ])
  f.events('older', [add('shared', 'opus', 10), add('other-board', 'sonnet', 15)])
  f.events('project', [
    add('shared', 'haiku', 20),
    { type: 'dispatch', id: 'shared', tier: 'sonnet', t: 130 },
    { type: 'escalate', id: 'shared', item: { id: 'shared', tier: 'opus' }, t: 160 },
    { type: 'dispatch', id: 'dispatch-only', tier: 'inline', t: 139 },
    add('future', 'haiku', 190),
  ])
  f.events('bench-lab', [add('shared', 'opus', 109), add('future', 'opus', 149), add('other-board', 'opus', 155)])
  const { runs: [run] } = f.report()
  assert.equal(run.board, 'project')
  assert.deepEqual(run.workers, {
    haiku: { usd: 0.1, tokens: 10 },
    sonnet: { usd: 0.7, tokens: 70 },
    opus: { usd: 0.25, tokens: 25 },
    inline: { usd: 0.3, tokens: 30 },
    unknown: { usd: 0.4, tokens: 40 },
  })
})

test('subtracts wall time from the summed working intervals, including rework', t => {
  const f = fixture(t)
  f.usage([row('plan:100', 'lead', 10, 1, 130), row('plan:100', 'lead', 10, 1, 220)])
  f.events('project', [
    add('one', 'sonnet', 100), add('two', 'sonnet', 100),
    status('one', 'doing', 110), status('two', 'doing', 120), status('one', 'doing', 125),
    handoff('one', 155), status('one', 'todo', 160), status('one', 'doing', 165), handoff('one', 200),
    handoff('two', 201), status('one', 'done', 210), { type: 'accept', id: 'two', t: 220 },
  ])
  const { runs: [run], totals } = f.report()
  assert.equal(run.wallMs, 110)
  assert.equal(run.serialMs, 45 + 35 + 81)
  assert.equal(run.parallelSavingMs, 51)
  assert.equal(totals.parallelSavingMs, 51)
})

test('uses Opus prices for recorded splits and the run lead rate for worker totals', t => {
  const f = fixture(t)
  f.usage([
    row('plan:100', 'lead', 1000, 0.01, 200),
    row('plan:100', 'worker:split/builder', { input: 100, output: 50, cacheRead: 30, cacheWrite: 20, cacheWrite1h: 10 }, 0.005, 171),
    row('plan:100', 'worker:total/builder', 100, 0.001, 172),
    row('plan:100', 'worker:board-split/builder', 100, 0.001, 173),
  ])
  f.events('project', ['split', 'total', 'c dx', 'gy'].flatMap((id, i) => [
    add(id, ['sonnet', 'haiku', 'codex', 'agy'][i], 100), status(id, 'doing', 120),
    handoff(id, 175), status(id, 'done', 190),
  ]))
  f.write('boards/project/events/board-split.json', {
    ...add('board-split', 'sonnet', 100),
    item: { id: 'board-split', tier: 'sonnet', addedAt: 100, usage: { input: 80, output: 20 } },
  })
  f.write('temp/mc-codex/c%20dx-0123456789abcdef.json', {
    status: 'done', heartbeatAt: 176, tokens: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 20 },
  })
  f.write('temp/mc-codex/c%20dx-ffffffffffffffff.json', { status: 'done', heartbeatAt: 109, tokens: 900 })
  f.write('temp/mc-agy/gy-0123456789abcdef.json', { status: 'done', startedAt: 123, tokens: 999 })
  const { runs: [run], totals } = f.report()
  assert.deepEqual(run.workers.codex, { usd: null, tokens: 120 })
  assert.deepEqual(run.workers.agy, { usd: null, tokens: 999 })
  const claude = (100 * 4 + 50 * 20 + 30 * 0.2 + 10 * 5 + 10 * 8) / 1e6
  const codex = (60 * 4 + 40 * 0.2 + 20 * 20) / 1e6
  const estimated = 0.01 + claude + 100 * (0.01 / 1000) + codex + (80 * 4 + 20 * 20) / 1e6
  assert.ok(Math.abs(run.estimatedOpusSoloUsd - estimated) < 1e-12)
  assert.equal(totals.estimatedOpusSoloUsd, run.estimatedOpusSoloUsd)
})

test('handles missing files and malformed lines, and keeps unavailable inputs explicit', t => {
  const f = fixture(t)
  assert.deepEqual(f.report().runs, [])
  f.write('boards/usage-log.json', `${JSON.stringify(row('unlinked<&>', 'worker:one', 10, 0.1, 130))}\n{broken\n`)
  const report = f.report()
  assert.equal(report.runs.length, 1)
  assert.equal(report.runs[0].board, null)
  assert.equal(report.runs[0].wallMs, null)
  assert.equal(report.runs[0].estimatedOpusSoloUsd, null)
  assert.match(renderHtml(report), /unlinked&lt;&amp;&gt;/)
})

test('recovers compacted task timings without borrowing an earlier run’s start', t => {
  const f = fixture(t)
  f.usage([row('plan:100', 'worker:stale/builder', 10, 0.1, 130), row('plan:100', 'lead', 10, 1, 180)])
  f.write('boards/project/events/snapshot.json', { files: ['duplicate.json'], events: [
    { ...add('stale', 'sonnet', 20), item: { id: 'stale', tier: 'sonnet', addedAt: 20,
      startedAt: 30, reviewAt: 140, endedAt: 175, handoff: {} } },
    { ...add('current', 'sonnet', 100), item: { id: 'current', tier: 'sonnet', addedAt: 100,
      startedAt: 110, reviewAt: 150, endedAt: 160, handoff: {} } },
  ] })
  f.write('boards/project/events/duplicate.json', add('current', 'sonnet', 100))
  const { runs: [run] } = f.report()
  assert.equal(run.itemCount, 2)
  assert.equal(run.wallMs, 65)
  assert.equal(run.serialMs, 40)
  assert.equal(run.parallelSavingMs, -25)
})
