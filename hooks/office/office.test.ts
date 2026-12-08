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

/** Tests parked when the pane Office was unwired (round 14); kept for the Office app. */
// eslint-disable-next-line
const parked = (_name: string, _fn: ($: any, on: any) => unknown) => {}
// pane Office unwired in round 14; kept for the Office app
parked('the Office shows the floor as images, displays the app hint and opens the CRT', async ($, on) => {
  mock.clock(on)
  const ui = (await $.ui.mount({ ...PANE, surface: 'desktop' } as never)) as unknown as Ui
  await ui.drawn()
  await ui.press({ key: 'tab-office' })
  await ui.drawn()
  const images = await ui.findAll({ type: 'Svg' })
  expect(images.length).toBe(FRAME_REGIONS.length)
  for (const image of images) expect(image.props.isInteractive).toBe(undefined)
  expect(await ui.find({ type: 'Text', text: /Open the Office app/ })).toBeDefined()
  for (const key of ['office-play', 'office-picture', 'office-step']) {
    expect(await ui.find({ type: 'Button', key })).toBe(undefined)
  }
  expect(await ui.find({ type: 'Button', key: 'approve-yes' })).toBe(undefined)
  await ui.press({ key: 'person-head' })
  await ui.drawn()
  expect(await ui.find({ type: 'Input', key: 'crt-steer' })).toBeDefined()
  await ui.unmount()
})

// pane Office unwired in round 14; kept for the Office app
parked('Office and Whiteboard draw the proposed plan as sized images with approve and reject', async ($, on) => {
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
  for (const [tab, count] of [['office', FRAME_REGIONS.length], ['whiteboard', 2]] as const) {
    await ui.press({ key: `tab-${tab}` })
    await ui.drawn()
    const images = await ui.findAll({ type: 'Svg' })
    expect(images.length).toBe(count)
    for (const image of images) {
      expect(typeof image.props.width).toBe('number')
      expect(typeof image.props.height).toBe('number')
      expect(image.props.isInteractive).toBe(undefined)
    }
    expect(await ui.find({ type: 'Button', key: 'approve-yes' })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'approve-no' })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'office-play' })).toBe(undefined)
  }
  await ui.unmount()
  await band.unmount()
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
