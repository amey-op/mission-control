import { expect, test } from 'claude-code/testing'

import type { Item } from '../../types'
import { ROSTER_HEADING, cellPct, drawHit, noteLabel, personLabel, personState } from './hit'
import type { HitKit } from './hit'
import type { Person } from './people'

const PEOPLE: Person[] = [
  { id: 'head', name: 'Harmony Cobel', role: 'head', activity: 'idle' },
  { id: 'agent:a1', name: 'Mark S.', role: 'builder', activity: 'edit', itemId: 'I1', agentId: 'a1' },
  { id: 'agent:a2', name: 'Irving B.', role: 'researcher', activity: 'web', itemId: 'I2', agentId: 'a2' },
]
const ITEMS = [{ id: 'I1', title: 'Roster' }, { id: 'I2', title: 'Panel' }] as Item[]

const PANE = {
  plugin: 'mission-control',
  component: 'Pane',
  requestId: 'hit',
  props: { title: 'Hit', isFocused: false, bodyColumns: 70, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, maxRows: 40 },
} as const

type Ui = {
  drawn: () => Promise<unknown>
  find: (q: { type: string }) => Promise<{ props: Record<string, unknown> } | undefined>
  unmount: () => Promise<void>
}

test('widths are whole percents and labels carry name, role, icon', () => {
  expect(cellPct(3)).toBe('33%')
  expect(cellPct(0)).toBe('100%')
  expect(cellPct(500)).toBe('1%')
  expect(personLabel(PEOPLE[1]!, true)).toBe('▸ [/] Mark S. · builder · working')
  expect(personLabel(PEOPLE[0]!, false)).toBe('  [ ] Harmony Cobel · head · idle')
  expect(noteLabel(ITEMS[0]!, false)).toBe('  I1 Roster')
})

test('state says where someone is, else working, idle or with Ms. Casey', () => {
  expect(personState({ ...PEOPLE[1]!, waiting: true })).toBe('with Ms. Casey')
  expect(personState(PEOPLE[1]!, new Map([['agent:a1', 'in the break room']]))).toBe('in the break room')
  expect(ROSTER_HEADING).toBe('Click someone to see what they are doing')
})

test('roster and notes mount on the desktop as real Buttons', async ($, on) => {
  const picked: unknown[] = []
  on('ui.render' as never, { component: 'Pane', requestId: 'hit' } as never, ((h: unknown, e: unknown) =>
    drawHit(
      (h as { ui: { resolve: (e: unknown) => HitKit } }).ui.resolve(e),
      { people: PEOPLE, items: ITEMS, selected: { kind: 'note', id: 'I2' } },
      { select: s => void picked.push(s) },
    )) as never)
  const ui = (await $.ui.mount({ ...PANE, surface: 'desktop' } as never)) as unknown as Ui
  await ui.drawn()
  const b = await ui.find({ type: 'Button' })
  expect(String(b?.props.key)).toBe('person-head')
  await ui.unmount()
})
