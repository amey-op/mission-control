import { expect, test } from 'claude-code/testing'

import { drawOverlay, drawRoster, SPIKE_SPOTS, spotPct } from './hotspots'
import type { HotspotKit } from './hotspots'

const NOTES = [
  { id: 'n1', spot: 'desk', text: 'Macrodata batch 4 ready' },
  { id: 'n2', spot: 'door', text: 'Badge reader offline' },
]

const SPIKE = {
  plugin: 'mission-control',
  component: 'Pane',
  requestId: 'spike-b',
  props: { title: 'Spike B', isFocused: false, bodyColumns: 70, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, maxRows: 40 },
} as const

type Ui = {
  drawn: () => Promise<unknown>
  find: (q: { type: string }) => Promise<{ props: Record<string, unknown> } | undefined>
  unmount: () => Promise<void>
}

test('spot rectangles convert to whole percents of the 320x224 room', () => {
  expect(spotPct(SPIKE_SPOTS[0]!)).toEqual({ left: 38, top: 45, width: 25, height: 23 })
  expect(spotPct(SPIKE_SPOTS[1]!)).toEqual({ left: 84, top: 18, width: 11, height: 25 })
  for (const s of SPIKE_SPOTS) {
    const p = spotPct(s)
    expect(p.left + p.width <= 100 && p.top + p.height <= 100).toBe(true)
  }
})

test('roster draws a real Button per spot and mounts on the desktop', async ($, on) => {
  let selected: string | null = null
  on('ui.render' as never, { component: 'Pane', requestId: 'spike-b' } as never, ((h: unknown, e: unknown) =>
    drawRoster(
      (h as { ui: { resolve: (e: unknown) => HotspotKit } }).ui.resolve(e),
      { spots: SPIKE_SPOTS, notes: NOTES, selected },
      { select: id => void (selected = id) },
    )) as never)
  const ui = (await $.ui.mount({ ...SPIKE, surface: 'desktop' } as never)) as unknown as Ui
  await ui.drawn()
  const b = await ui.find({ type: 'Button' })
  expect(b).toBeDefined()
  expect(String(b?.props.key).startsWith('spot-')).toBe(true)
  await ui.unmount()
})

test('overlay draws a Button over the picture', async ($, on) => {
  on('ui.render' as never, { component: 'Pane', requestId: 'spike-b' } as never, ((h: unknown, e: unknown) => {
    const kit = (h as { ui: { resolve: (e: unknown) => HotspotKit & { Svg: never } } }).ui.resolve(e)
    return drawOverlay(
      kit,
      { spots: SPIKE_SPOTS, picture: (kit as unknown as { Text: (p: { children: string }) => never }).Text({ children: 'room' }) as never },
      { select: () => undefined },
    )
  }) as never)
  const ui = (await $.ui.mount({ ...SPIKE, surface: 'desktop' } as never)) as unknown as Ui
  await ui.drawn()
  expect(String((await ui.find({ type: 'Button' }))?.props.key)).toBe('hot-door')
  await ui.unmount()
})
