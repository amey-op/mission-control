import { expect, test } from 'claude-code/testing'

import type { Item } from '../../types'
import { render } from './browser'
import { FLOOR_H, FLOOR_W } from './map'

const doing: Item = {
  id: 'A', title: 'Build the feature', goal: '', files: [], deps: [], tier: 'sonnet', size: 'S', check: '',
  status: 'doing', role: 'builder', owner: 'raw-builder-id', ownerKind: 'agent', rework: 0, notes: '',
}
const review: Item = {
  ...doing, id: 'B', title: 'Research the feature', role: 'researcher', status: 'review',
  owner: 'raw-researcher-id', reviewerAgent: 'raw-reviewer-id',
}

test('renders the three pane frames and named hits in floor coordinates', () => {
  const { frames, hits, seats } = render({ items: [doing, review], clock: 0 })
  expect(frames.length).toBe(3)
  expect(hits.length).toBe(seats.length)
  expect(hits.find(hit => hit.id === 'worker:A')?.name).toBe('Mark S.')
  expect(hits.find(hit => hit.id === 'reviewer')?.name).toBe('Ms. Casey')
  expect(hits.find(hit => hit.id === 'worker:B')?.itemId).toBe('B')
  expect(hits.every(hit => hit.x >= 0 && hit.y >= 0 && hit.x + hit.w <= FLOOR_W && hit.y + hit.h <= FLOOR_H)).toBe(true)
  expect(JSON.stringify({ frames, hits })).not.toContain('raw-')
})

test('plans a handoff walk from the previous board', () => {
  const items = [doing, review]
  const { people, seats } = render({ items, clock: 0 })
  const next = render({
    items: [{ ...doing, status: 'review' }, review],
    clock: 10,
    prev: { items, people, seats },
  })
  expect(next.tracks.some(track => track.id === 'worker:A' && track.start === 10)).toBe(true)
})
