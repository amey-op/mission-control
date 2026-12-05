import { expect, test } from 'claude-code/testing'

import { parseDirections, antiTemplate, pickDefault } from './directions'

const d = (n: number, name: string, palette: string, layout: string) =>
  `DIRECTION ${n}: ${name}\nConcept: concept ${n}\nPalette: ${palette}\nType: serif ${n}\nLayout: ${layout}\n`

const THREE = d(1, 'Paper', 'cream and ink', 'single column') + d(2, 'Neon', 'black and lime', 'grid') + d(3, 'Dusk', 'plum and peach', 'split')

test('parses exactly three', () => {
  const r = parseDirections(THREE)
  expect(r.ok).toBe(true)
  if (r.ok) {
    expect(r.directions.map(x => x.name)).toEqual(['Paper', 'Neon', 'Dusk'])
    expect(r.directions[1]).toEqual({ name: 'Neon', concept: 'concept 2', palette: 'black and lime', type: 'serif 2', layout: 'grid' })
  }
})

test('rejects wrong count and missing fields', () => {
  expect(parseDirections(d(1, 'A', 'x', 'y') + d(2, 'B', 'p', 'q')).ok).toBe(false)
  expect(parseDirections('nothing here').ok).toBe(false)
  expect(parseDirections(THREE.replace('Layout: grid', '')).ok).toBe(false)
})

test('rejects near-duplicates', () => {
  const samePL = d(1, 'A', 'Cream & Ink', 'Grid') + d(2, 'B', 'cream ink', 'grid') + d(3, 'C', 'red', 'split')
  expect(parseDirections(samePL).ok).toBe(false)
  const sameName = d(1, 'Paper', 'a', 'b') + d(2, 'paper', 'c', 'd') + d(3, 'C', 'e', 'f')
  expect(parseDirections(sameName).ok).toBe(false)
})

test('avoid-list from past runs', () => {
  expect(antiTemplate([])).toBe('')
  const t = antiTemplate([
    { name: 'Paper', palette: 'cream', layout: 'column' },
    { name: 'paper', palette: 'Cream', layout: 'Column' },
    { name: 'Neon', palette: 'lime', layout: 'grid' },
  ])
  expect(t).toContain('Paper')
  expect(t).toContain('Neon')
  expect(t.match(/^- /gm)?.length).toBe(2)
})

test('default pick', () => {
  const r = parseDirections(THREE)
  if (r.ok) expect(pickDefault(r.directions)?.name).toBe('Paper')
  expect(pickDefault([])).toBeUndefined()
})
