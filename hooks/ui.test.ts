import { expect, mock, test } from 'claude-code/testing'

import { drawLedger } from './ui/ledger'
import { drawUsage } from './ui/usage'

const PANE = {
  plugin: 'mission-control',
  component: 'Pane',
  requestId: 'mission-control',
  props: {
    title: 'Mission Control',
    isFocused: false,
    bodyColumns: 70,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    maxRows: 40,
  },
} as const

const BAND = {
  plugin: 'mission-control',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isWorking: false, maxRows: 6 },
} as const

test('the pane draws every tab on terminal and desktop', async ($, on) => {
  mock.clock(on)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface } as never)
    for (const tab of ['board', 'skills', 'ledger', 'work']) {
      await (ui as { press: (a: { key: string }) => Promise<void> }).press({ key: `tab-${tab}` })
      await (ui as { drawn: () => Promise<unknown> }).drawn()
    }
    await (ui as { unmount: () => Promise<void> }).unmount()
  }
})

test('the band draws on terminal and desktop', async ($, on) => {
  mock.clock(on)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface } as never)
    await (ui as { drawn: () => Promise<unknown> }).drawn()
    await (ui as { unmount: () => Promise<void> }).unmount()
  }
})

test('plan, approve, dispatch and review end to end', async ($, on) => {
  mock.clock(on)
  const submitted: string[] = []
  let spawned = 0
  on('ui.toast' as never, (() => ({ value: null })) as never)
  on('fs.exists' as never, (() => ({ value: true })) as never)
  on('session.cwd' as never, (() => ({ value: 'C:/proj' })) as never)
  on('ui.open' as never, (() => ({ value: { isPlaced: true } })) as never)
  on('prompt.submit' as never, ((_$: unknown, e: { text: string }) => {
    submitted.push(e.text)
    return { text: e.text }
  }) as never)
  on('agent.spawn' as never, (() => ({ model: 'haiku', agentId: `ag${++spawned}` })) as never)
  const saved: unknown[] = []
  on('store.set' as never, ((_$: unknown, e: { key: string; value: unknown }) => {
    if (e.key === 'codingOrder') saved.push(e.value)
    return { value: undefined }
  }) as never)

  const call = (tool: string, input: Record<string, unknown>) =>
    ($.tool as unknown as { call: (a: Record<string, unknown>) => Promise<{ result?: string; deny?: string }> }).call({
      tool,
      ...input,
    })

  // propose_plan with Orchestrate off turns it on rather than refusing
  const off = await call('mcp__mission-control__propose_plan', { goal: 'x', items: [{ id: 'A1', title: 't', goal: 'g', tier: 'haiku' }] })
  expect(off.deny ?? '').not.toContain('Orchestrate mode is off')


  const bad = await call('mcp__mission-control__propose_plan', {
    goal: 'x',
    items: [{ id: 'A1', title: 't', goal: 'g', tier: 'haiku', deps: ['ZZ'] }],
  })
  expect(bad.deny).toContain('unknown item')

  const noFolder = await call('mcp__mission-control__propose_plan', {
    goal: 'x',
    items: [{ id: 'A1', title: 't', goal: 'g', tier: 'haiku' }],
  })
  expect(noFolder.deny).toContain('absolute path')
  const relFolder = await call('mcp__mission-control__propose_plan', {
    goal: 'x',
    workdir: 'my/project',
    items: [{ id: 'A1', title: 't', goal: 'g', tier: 'haiku' }],
  })
  expect(relFolder.deny).toContain('absolute path')

  const plan = await call('mcp__mission-control__propose_plan', {
    goal: 'Add a button',
    workdir: 'C:/proj',
    items: [
      { id: 'A1', title: 'Find usages', goal: 'grep', files: ['a.ts'], tier: 'haiku', size: 'S', check: 'list' },
      { id: 'A2', title: 'Edit file', goal: 'edit', files: ['b.ts'], deps: ['A1'], tier: 'sonnet', size: 'M', check: 'tests' },
      { id: 'A3', title: 'Second lookup', goal: 'grep', files: ['c.ts'], tier: 'sonnet', size: 'S', check: '' },
      { id: 'A4', title: 'Tiny rename', goal: 'rename', files: ['d.ts'], tier: 'inline', size: 'S', check: '' },
    ],
  })
  expect(plan.result).toContain('Plan shown')
  expect(plan.result).toContain('folder C:/proj')

  // nothing may be dispatched before the user approves
  const early = await call('mcp__mission-control__dispatch', { ids: ['A1'] })
  expect(early.deny).toContain('not approved')

  const pane = (await $.ui.mount({ ...PANE, surface: 'terminal' } as never)) as unknown as {
    press: (a: { key: string }) => Promise<void>
    find: (q: { text: RegExp }) => Promise<unknown>
  }
  await pane.press({ key: 'tab-board' })
  expect(await pane.find({ text: /Find usages/ })).toBeDefined()
  // the coding-order control cycles the presets and is saved
  expect(await pane.find({ text: /Coding: Codex > agy > Claude/ })).toBeDefined()
  await pane.press({ key: 'coding-order' })
  expect(await pane.find({ text: /Coding: agy > Codex > Claude/ })).toBeDefined()
  expect(saved).toEqual([['agy', 'codex', 'claude']])
  await pane.press({ key: 'A3-t-haiku' })
  await pane.press({ key: 'ok' })
  expect(submitted.some(t => t.includes('Plan approved'))).toBe(true)

  const sent = await call('mcp__mission-control__dispatch', { ids: ['A1', 'A2', 'A3', 'A4'] })
  expect(sent.result).toContain('A1: started on haiku')
  expect(sent.result).toContain('A2: waiting for A1')
  expect(sent.result).toContain('A3: started on haiku')
  expect(sent.result).toContain('A4: is marked inline')
  expect(spawned).toBe(2)

  // inline work is accepted by the harness; running work cannot be reviewed yet
  const reviewed = await call('mcp__mission-control__review', {
    reviews: [
      { id: 'A4', verdict: 'accept', notes: 'done inline' },
      { id: 'A1', verdict: 'rework', notes: 'x' },
      { id: 'A9', verdict: 'accept' },
    ],
  })
  expect(reviewed.result).toContain('A4: accepted')
  expect(reviewed.result).toContain('A1: is doing')
  expect(reviewed.result).toContain('A9: no such item')

  const status = await call('mcp__mission-control__board_status', {})
  expect(status.result).toContain('A4 [inline S] Tiny rename | status: done')
  expect(status.result).toContain('A1 [haiku S] Find usages | status: doing')
})

test('the project config is applied on the first prompt even when no window is attached yet', async ($, on) => {
  mock.clock(on)
  on('ui.toast' as never, (() => ({ value: null })) as never)
  on('ui.open' as never, (() => ({ deny: 'no-surface' })) as never)
  on('session.cwd' as never, (() => ({ value: 'C:/proj' })) as never)
  on('session.id' as never, (() => ({ value: 'abc123def' })) as never)
  on('fs.read' as never, (() => ({ value: '{"board":"proj-board","orchestrate":true,"git":"leave"}' })) as never)
  on('prompt.submit' as never, ((_$: unknown, e: { text: string }) => ({ text: e.text })) as never)

  await ($.prompt as unknown as { submit: (a: { text: string }) => Promise<unknown> }).submit({ text: 'go' })

  const pane = (await $.ui.mount({ ...PANE, surface: 'terminal' } as never)) as unknown as {
    press: (a: { key: string }) => Promise<void>
    find: (q: { text: RegExp }) => Promise<unknown>
  }
  await pane.press({ key: 'tab-board' })
  expect(await pane.find({ text: /Shared: proj-board/ })).toBeDefined()
  await pane.press({ key: 'v-plan' })
  expect(await pane.find({ text: /On\. Send your task/ })).toBeDefined()
})

test('the ledger shows one chat in tokens with no dollars', () => {
  const part = (name: string) => (props: Record<string, unknown>) => ({ name, props })
  const kit = { Box: part('Box'), Text: part('Text'), Button: part('Button') } as never
  const tok = (n: number) => ({ input: n, output: 0, cacheRead: 0, cacheWrite: 0 })
  const mk = (id: string, chat: string, orch: boolean) =>
    ({
      id,
      title: `task ${id}`,
      chat,
      chatTitle: `chat ${chat}`,
      level: 'small',
      score: 1,
      startedAt: 0,
      endedAt: 60000,
      usd: 4.5,
      toolCalls: 2,
      subToolCalls: 1,
      main: tok(1000),
      sub: tok(500),
      agents: 0,
      models: [],
      orch: orch ? { items: 1, saved: 1, coord: 1, verdict: 'x' } : undefined,
    }) as never
  const history = [mk('a', 'c1', true), mk('b', 'c1', false), mk('c', 'c2', false)]
  const acts = { copy: () => undefined, clear: () => undefined }
  const text = JSON.stringify(
    drawLedger(kit, { width: 70, usd: 9, pct: 10, task: null, history, chat: 'c1' }, acts as never),
  )
  expect(text).toContain('TOTALS')
  expect(text.includes('task a')).toBe(false)
  expect(text.includes('TASKS IN THIS CHAT')).toBe(false)
  expect(text.includes('ORCHESTRATED VS INLINE')).toBe(false)
  expect(text.includes('chat c1')).toBe(true) // the picker still lists chats
  expect(text.includes('logged')).toBe(false)
  expect(text.includes('$')).toBe(false)
})

test('the Usage tab draws on both surfaces with no dollars', async ($, on) => {
  mock.clock(on)
  on('session.id' as never, (() => ({ value: 'abc123def' })) as never)
  for (const surface of ['terminal', 'desktop']) {
    const pane = (await $.ui.mount({ ...PANE, surface } as never)) as unknown as {
      press: (a: { key: string }) => Promise<void>
      find: (q: { text: RegExp }) => Promise<unknown>
    }
    await pane.press({ key: 'tab-usage' })
    const shown = await pane.find({ text: /tokens|Reading transcripts|No usage in this period/ }).catch(() => null)
    expect(shown == null).toBe(false)
    const dollar = await pane.find({ text: /\$[0-9]/ }).catch(() => null)
    expect(dollar == null).toBe(true)
  }
})

test('the Usage tab shows the budget in points and tokens, resume only when ready', () => {
  const part = (name: string) => (props: Record<string, unknown>) => ({ name, props })
  const kit = { Box: part('Box'), Text: part('Text'), Button: part('Button') } as never
  const budget = {
    windows: [
      { key: 'fiveHour', label: '5h', used: 12, cap: 30, percentUsed: 42, resetsAt: '14:00' },
      { key: 'week', label: 'week', used: 3, cap: 10, percentUsed: 20 },
    ],
    pace: 'slow' as const,
    tokens: 123456,
    later: [
      { id: 'a', label: 'task a', reason: 'five_hour', ready: true },
      { id: 'b', label: 'task b', reason: 'week', ready: false },
    ],
  }
  const base = { width: 70, period: 'today' as const, isLoaded: true, total: 5, days: [], projects: [] }
  const acts = { setPeriod: () => undefined, refresh: () => undefined, resume: () => undefined }
  const text = JSON.stringify(drawUsage(kit, { ...base, budget }, acts as never))
  expect(text).toContain('BUDGET')
  expect(text).toContain('12/30 pts')
  expect(text).toContain('"width":"40%"')
  expect(text).toContain('plan 42% used')
  expect(text).toContain('slow')
  expect(text).toContain('after reset')
  expect(text.split('"label":"Resume"').length - 1).toBe(1)
  expect(text.includes('$')).toBe(false)
  expect(JSON.stringify(drawUsage(kit, base, acts as never)).includes('BUDGET')).toBe(false)
})
