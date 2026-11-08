import { expect, mock, test } from 'claude-code/testing'

import { crtSource, floorFits, floorSig, nextFloor, selectionName, splitRow, svgSize, GAP_PX } from './office'
import { FRAME_REGIONS } from './scene'
import { buildPeople } from './people'
import type { Item } from '../../types'

const PANE = {
  plugin: 'mission-control',
  component: 'Pane',
  requestId: 'mission-control',
  props: { title: 'Mission Control', isFocused: false, bodyColumns: 120, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, maxRows: 60 },
} as const

type Found = { props: Record<string, unknown> }
type Ui = {
  drawn: () => Promise<unknown>
  press: (a: { key: string }) => Promise<void>
  find: (q: Record<string, unknown>) => Promise<Found | undefined>
  findAll: (q: Record<string, unknown>) => Promise<Found[]>
  unmount: () => Promise<void>
}

const item = (id: string, status: Item['status']): Item => ({
  id,
  title: `Item ${id}`,
  goal: '',
  files: [],
  deps: [],
  tier: 'sonnet',
  size: 'S',
  role: 'builder',
  check: '',
  status,
  rework: 0,
  notes: '',
})

test('Svg sizes carry both width and height, and the row splits 60/40 less the gap', () => {
  expect(svgSize(900, 896, 376)).toEqual({ width: 900, height: 378 })
  const r = splitRow(816)
  expect(r.board + r.terminal).toBe(816 - GAP_PX)
  expect(r.board).toBe(480)
})

test('the live floor only replans when the board changes', () => {
  const items = [item('A1', 'doing')]
  const people = buildPeople({ items })
  const f1 = nextFloor(null, items, people, 100)
  expect(f1.sig).toBe(floorSig(items, people))
  expect(f1.seats.length).toBeGreaterThan(0)
  expect(nextFloor(f1, items, people, 200)).toBe(f1)
  const moved = [item('A1', 'review')]
  const f2 = nextFloor(f1, moved, buildPeople({ items: moved }), 300)
  expect(f2).not.toBe(f1)
  expect(f2.at).toBe(300)
  expect(f2.prevItems[0]?.status).toBe('doing')
})

test('a floor saved before a map change starts over instead of failing to draw', () => {
  const items = [item('A1', 'doing')]
  const people = buildPeople({ items })
  const f1 = nextFloor(null, items, people, 100)
  expect(floorFits(f1)).toBe(true)
  const stale = { ...f1, seats: [...f1.seats, { id: 'x', role: 'builder', station: 'break.2', frame: 'front' }] }
  expect(floorFits(stale)).toBe(false)
  const f2 = nextFloor(stale, items, people, 200)
  expect(f2).not.toBe(stale)
  expect(floorFits(f2)).toBe(true)
})

test('the selection names a person or a note, and nothing that is gone', () => {
  const items = [item('A1', 'todo')]
  const people = buildPeople({ items })
  expect(selectionName({ kind: 'note', id: 'A1' }, people, items)).toBe('A1 Item A1')
  expect(selectionName({ kind: 'person', id: 'head' }, people, items)).toBe(people[0]?.name ?? '')
  expect(selectionName({ kind: 'person', id: 'nobody' }, people, items)).toBe(null)
  expect(selectionName(null, people, items)).toBe(null)
})

test('the Office mounts on the desktop with sized Svgs, plays the demo and picks a person', async ($, on) => {
  const clock = mock.clock(on)
  const ui = (await $.ui.mount({ ...PANE, surface: 'desktop' } as never)) as unknown as Ui
  await ui.drawn()
  await ui.press({ key: 'tab-office' })
  await ui.drawn()
  const svgs = await ui.findAll({ type: 'Svg' })
  if (svgs.length !== FRAME_REGIONS.length) throw new Error(JSON.stringify((await ui.findAll({ type: 'Text' })).map(t => (t as unknown as { text: string }).text).slice(0, 8)))
  expect(svgs.length).toBe(FRAME_REGIONS.length)
  for (const s of svgs) {
    expect(typeof s.props.width).toBe('number')
    expect(typeof s.props.height).toBe('number')
  }
  expect(await ui.find({ type: 'Button', key: 'office-play' })).toBeDefined()
  await ui.press({ key: 'office-play' })
  await ui.drawn()
  expect(await ui.find({ type: 'Text', text: /DEMO · proposed/ })).toBeDefined()
  // proposed: Approve and Reject show above the floor
  expect(await ui.find({ type: 'Button', key: 'approve-yes' })).toBeDefined()
  await clock.advance(20000)
  await ui.drawn()
  expect(await ui.find({ type: 'Text', text: /DEMO · working/ })).toBeDefined()
  await ui.press({ key: 'person-head' })
  await ui.drawn()
  expect(await ui.find({ type: 'Input', key: 'crt-steer' })).toBeDefined()
  await ui.press({ key: 'office-stop' })
  await ui.drawn()
  expect(await ui.find({ type: 'Button', key: 'office-play' })).toBeDefined()
  await ui.unmount()
})

test('the terminal pane is unchanged: no Office tab', async ($, on) => {
  mock.clock(on)
  const ui = (await $.ui.mount({ ...PANE, surface: 'terminal' } as never)) as unknown as Ui
  await ui.drawn()
  expect(await ui.find({ type: 'Button', key: 'tab-office' })).toBe(undefined)
  expect(await ui.find({ type: 'Button', key: 'tab-work' })).toBeDefined()
  await ui.unmount()
})

test('office.enabled false hides the Office on the desktop', async ($, on) => {
  mock.clock(on)
  // the test's hooks sit at the bottom (no settings beneath), so answer the settings outright
  on('settings.read' as never, (async () => ({ value: { office: { enabled: false } } })) as never)
  const ui = (await $.ui.mount({ ...PANE, surface: 'desktop' } as never)) as unknown as Ui
  await ui.drawn()
  expect(await ui.find({ type: 'Button', key: 'tab-office' })).toBe(undefined)
  expect(await ui.find({ type: 'Button', key: 'tab-board' })).toBeDefined()
  await ui.unmount()
})

const BAND = { plugin: 'mission-control', component: 'AbovePrompt', props: { hasSurvey: false, isWorking: false, maxRows: 6 } } as const

test('the Office with no plan and no demo draws the empty floor, no demo line, no approve buttons', async ($, on) => {
  mock.clock(on)
  const ui = (await $.ui.mount({ ...PANE, surface: 'desktop' } as never)) as unknown as Ui
  await ui.drawn()
  await ui.press({ key: 'tab-office' })
  await ui.drawn()
  expect((await ui.findAll({ type: 'Svg' })).length).toBe(FRAME_REGIONS.length)
  expect(await ui.find({ type: 'Button', key: 'office-play' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /DEMO/ })).toBe(undefined)
  expect(await ui.find({ type: 'Button', key: 'approve-yes' })).toBe(undefined)
  expect(await ui.find({ type: 'Text', text: /could not draw/ })).toBe(undefined)
  await ui.unmount()
})

test('the Office draws a real proposed board: sized Svgs, Approve shown, no demo line', async ($, on) => {
  mock.clock(on)
  on('ui.toast' as never, (() => ({ value: null })) as never)
  on('fs.exists' as never, (() => ({ value: true })) as never)
  on('session.cwd' as never, (() => ({ value: 'C:/proj' })) as never)
  on('ui.open' as never, (() => ({ value: { isPlaced: true } })) as never)
  const band = (await $.ui.mount({ ...BAND, surface: 'terminal' } as never)) as unknown as Ui
  await band.press({ key: 'orch' })
  const plan = await ($.tool as unknown as { call: (a: Record<string, unknown>) => Promise<{ result?: string; deny?: string }> }).call({
    tool: 'mcp__mission-control__propose_plan',
    goal: 'Add a button',
    workdir: 'C:/proj',
    items: [{ id: 'A1', title: 'Find usages', goal: 'grep', files: ['a.ts'], tier: 'haiku', size: 'S', check: 'list' }],
  })
  expect(plan.result).toContain('Plan shown')
  const ui = (await $.ui.mount({ ...PANE, surface: 'desktop' } as never)) as unknown as Ui
  await ui.drawn()
  await ui.press({ key: 'tab-office' })
  await ui.drawn()
  const svgs = await ui.findAll({ type: 'Svg' })
  expect(svgs.length).toBe(FRAME_REGIONS.length)
  for (const s of svgs) {
    expect(typeof s.props.width).toBe('number')
    expect(typeof s.props.height).toBe('number')
  }
  expect(await ui.find({ type: 'Button', key: 'approve-yes' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /DEMO/ })).toBe(undefined)
  expect(await ui.find({ type: 'Text', text: /could not draw/ })).toBe(undefined)
  await ui.unmount()
  await band.unmount()
})

test('the whiteboard and the terminal are on their own tab, sized, with Approve while a plan waits', async ($, on) => {
  mock.clock(on)
  const ui = (await $.ui.mount({ ...PANE, surface: 'desktop' } as never)) as unknown as Ui
  await ui.drawn()
  expect(await ui.find({ type: 'Button', key: 'tab-whiteboard' })).toBeDefined()
  await ui.press({ key: 'tab-whiteboard' })
  await ui.drawn()
  const svgs = await ui.findAll({ type: 'Svg' })
  expect(svgs.length).toBe(2)
  for (const s of svgs) {
    expect(typeof s.props.width).toBe('number')
    expect(typeof s.props.height).toBe('number')
  }
  expect(await ui.find({ type: 'Button', key: 'office-play' })).toBeDefined()
  await ui.press({ key: 'office-play' })
  await ui.drawn()
  expect(await ui.find({ type: 'Button', key: 'approve-yes' })).toBeDefined()
  await ui.unmount()
})

test('the Office pictures are images by default; the picture switch draws them as frames, and back', async ($, on) => {
  mock.clock(on)
  const ui = (await $.ui.mount({ ...PANE, surface: 'desktop' } as never)) as unknown as Ui
  await ui.drawn()
  await ui.press({ key: 'tab-office' })
  await ui.drawn()
  const images = await ui.findAll({ type: 'Svg' })
  expect(images.length).toBe(FRAME_REGIONS.length)
  for (const s of images) expect(s.props.isInteractive).toBe(undefined)
  await ui.press({ key: 'office-picture' })
  await ui.drawn()
  for (const s of await ui.findAll({ type: 'Svg' })) expect(s.props.isInteractive).toBe(true)
  expect(await ui.find({ type: 'Button', key: 'office-step' })).toBe(undefined)
  await ui.press({ key: 'office-picture' })
  await ui.drawn()
  for (const s of await ui.findAll({ type: 'Svg' })) expect(s.props.isInteractive).toBe(undefined)
  await ui.unmount()
})

test('in image mode the walk-step switch cycles glide, 3, 4 and 8 pixels', async ($, on) => {
  mock.clock(on)
  const ui = (await $.ui.mount({ ...PANE, surface: 'desktop' } as never)) as unknown as Ui
  await ui.drawn()
  await ui.press({ key: 'tab-office' })
  await ui.drawn()
  const labels: string[] = []
  for (let i = 0; i < 4; i++) {
    labels.push(String((await ui.find({ type: 'Button', key: 'office-step' }))?.props.label))
    await ui.press({ key: 'office-step' })
    await ui.drawn()
  }
  expect(labels).toEqual(['Walk: glide', 'Walk: 3px steps', 'Walk: 4px steps', 'Walk: 8px steps'])
  await ui.unmount()
})

test('the CRT shows the head the main chat, and a worker or a taken note the chat of whoever took it, finished or not', () => {
  const items = [{ ...item('A1', 'doing'), owner: 'agent-a', ownerKind: 'agent' as const }, { ...item('B1', 'done'), owner: 'agent-b', ownerKind: 'agent' as const }, item('C1', 'todo')]
  const people = buildPeople({ items })
  expect(crtSource({ kind: 'person', id: 'head' }, people, items)).toBe('main')
  // B1's worker left the floor when it was accepted, but its note still opens their chat
  expect(people.some(p => p.itemId === 'B1')).toBe(false)
  expect(crtSource({ kind: 'note', id: 'B1' }, people, items)).toEqual({ agentId: 'agent-b' })
  expect(crtSource({ kind: 'note', id: 'C1' }, people, items)).toBe(null)
  expect(crtSource({ kind: 'person', id: 'worker:A1' }, people, items)).toEqual({ agentId: 'agent-a' })
  expect(crtSource({ kind: 'note', id: 'A1' }, people, items)).toEqual({ agentId: 'agent-a' })
  expect(crtSource(null, people, items)).toBe(null)
})
