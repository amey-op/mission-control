const test = require('node:test')
const assert = require('node:assert')
const { parseUsage, buildArgs, parseRunArgs } = require('./agy.js')

const future = h => new Date(Date.now() + h * 3600_000).toISOString().replace(/\.\d+Z$/, 'Z')

test('parseUsage reads both windows', () => {
  const a = future(2), b = future(100)
  const r = parseUsage(`Gemini Models\tWeekly Limit Remaining\t88%\t${b}\nGemini Models\tFive Hour Limit Remaining\t99%\t${a}\n`)
  assert.deepStrictEqual(r, { fiveHour: { usedPct: 1, resetsAt: a }, week: { usedPct: 12, resetsAt: b }, ok: true })
})

test('parseUsage is not ok at 90% used', () => {
  const r = parseUsage(`Weekly Limit Remaining 10% ${future(5)}\nFive Hour Limit Remaining 50% ${future(1)}`)
  assert.strictEqual(r.week.usedPct, 90)
  assert.strictEqual(r.ok, false)
})

test('parseUsage returns null on junk', () => assert.strictEqual(parseUsage('nope'), null))

test('level flag drives model and effort', () => {
  const a = buildArgs('hi', 'xhigh')
  assert.ok(a.includes('gemini-4-hydrogen-xhigh'))
  assert.strictEqual(a[a.indexOf('--effort') + 1], 'xhigh')
  assert.ok(buildArgs('hi', 'high').includes('gemini-4-hydrogen-high'))
  assert.throws(() => buildArgs('hi', 'low'))
})

test('parseRunArgs defaults to high', () => {
  assert.strictEqual(parseRunArgs(['d', 'b', '--detach']).level, 'high')
  const r = parseRunArgs(['d', 'b', '--level', 'xhigh', '--detach'])
  assert.deepStrictEqual([r.level, r.detach, r.pos], ['xhigh', true, ['d', 'b']])
  assert.throws(() => parseRunArgs(['d', 'b', '--level', 'max']))
})
