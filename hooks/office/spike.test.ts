import { expect, test } from 'claude-code/testing'

import { drawSpike, spikeScale, spikeSource, SVG_BUDGET } from './spike'
import type { SpikeKit } from './spike'
import { drawCameraMockLive } from './cameramock'

const SPIKE = {
  plugin: 'mission-control',
  component: 'Pane',
  requestId: 'spike-a',
  props: {
    title: 'Spike A',
    isFocused: false,
    bodyColumns: 70,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    maxRows: 40,
  },
} as const

type Ui = {
  drawn: () => Promise<unknown>
  find: (q: { type: string }) => Promise<{ props: Record<string, unknown> } | undefined>
  redraw: () => Promise<void>
  unmount: () => Promise<void>
}

test('spike mounts on the desktop surface as an interactive Svg', async ($, on) => {
  let width = 700
  let phase = 0
  on('ui.render' as never, { component: 'Pane', requestId: 'spike-a' } as never, ((h: unknown, e: unknown) =>
    drawSpike((h as { ui: { resolve: (e: unknown) => SpikeKit } }).ui.resolve(e), {
      width,
      phaseMs: phase,
    })) as never)
  const ui = (await $.ui.mount({ ...SPIKE, surface: 'desktop' } as never)) as unknown as Ui
  await ui.drawn()
  const svg = await ui.find({ type: 'Svg' })
  expect(svg).toBeDefined()
  const src = String(svg?.props.source)
  expect(src.length < SVG_BUDGET).toBe(true)
  expect(svg?.props.isInteractive).toBe(true)
  // a width is passed (a frame without one stays at 300px); height follows the aspect
  expect(svg?.props.width).toBe(640)
  expect(svg?.props.height).toBe(undefined)
  expect(src.includes('width="640" height="448"')).toBe(true)
  expect(src.includes('shape-rendering="crispEdges"')).toBe(true)

  // resize: the markup keeps a whole-number scale of 320x224
  width = 1000
  await ui.redraw()
  expect(String((await ui.find({ type: 'Svg' }))?.props.source).includes('width="960" height="672"')).toBe(true)

  // redraw continuity: a later clock only moves the negative begin
  phase = 4000
  await ui.redraw()
  const later = String((await ui.find({ type: 'Svg' }))?.props.source)
  expect(later.includes('begin="-4s"')).toBe(true)
  await ui.unmount()
})

test('scale is a whole number and coordinates are integers', () => {
  expect(spikeScale(100)).toBe(1)
  expect(spikeScale(640)).toBe(2)
  expect(spikeScale(959)).toBe(2)
  expect(spikeScale(5000)).toBe(4)
  const src = spikeSource({ width: 640, phaseMs: 0 })
  expect(src.length < SVG_BUDGET).toBe(true)
  const bad = (src.match(/<rect [^>]*>/g) ?? []).filter(t => /(?:x|y|width|height)="-?\d*\.\d/.test(t))
  expect(bad.length).toBe(0)
  expect(spikeSource({ width: 640, phaseMs: 0 })).toBe(spikeSource({ width: 640, phaseMs: 16000 }))
})

test('markup stays far under the 131072 character budget', () => {
  expect(spikeSource({ width: 1280, phaseMs: 0 }).length < 12000).toBe(true)
})

test('the live camera mock stays under budget with integer coordinates', () => {
  const src = drawCameraMockLive()
  expect(src.length < SVG_BUDGET).toBe(true)
  const bad = (src.match(/<rect [^>]*>/g) ?? []).filter(t => /(?:x|y|width|height)="-?\d*\.\d/.test(t))
  expect(bad.length).toBe(0)
  expect(src.includes('animateTransform')).toBe(true)
})
