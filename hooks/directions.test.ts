import { expect, test } from 'claude-code/testing'

import { parseDirections, antiTemplate, pickDefault } from './directions'

const d = (n: number, name: string, palette: string, layout: string) =>
  `DIRECTION ${n}: ${name}\nConcept: concept ${n}\nPalette: ${palette}\nType: serif ${n}\nLayout: ${layout}\n`

const THREE = d(1, 'Paper', 'cream and ink', 'single column') + d(2, 'Neon', 'black and lime', 'grid') + d(3, 'Dusk', 'plum and peach', 'split')

const STAMPED_LAYOUT = 'One narrow index card with ruled rows.'
const SCOUT_BLOCK = `DIRECTION 1
name: Stamped Ledger
concept: A paper punch-card habit log.
palette: #F2E8D0 background, #1F1B16 ink
type: Special Elite display, IBM Plex Mono body
layout: ${STAMPED_LAYOUT}
avoid: centred hero; gradients`
const SCOUT_THREE = [
  SCOUT_BLOCK,
  SCOUT_BLOCK.replace('DIRECTION 1', 'DIRECTION 2').replace('Stamped Ledger', 'Pocket Almanac').replace(STAMPED_LAYOUT, 'Two facing pages.'),
  SCOUT_BLOCK.replace('DIRECTION 1', 'DIRECTION 3').replace('Stamped Ledger', 'Punch Clock').replace(STAMPED_LAYOUT, 'A wall of time cards.'),
].join('\n\n')

test('parses exactly three', () => {
  const r = parseDirections(THREE.replace('DIRECTION 1: Paper', '1: Paper\nname: Other'))
  expect(r.ok).toBe(true)
  if (r.ok) {
    expect(r.directions.map(x => x.name)).toEqual(['Paper', 'Neon', 'Dusk'])
    expect(r.directions[1]).toEqual({ name: 'Neon', concept: 'concept 2', palette: 'black and lime', type: 'serif 2', layout: 'grid' })
  }
})

test('parses scout fields and ignores extra fields and their continuation lines', () => {
  const text = SCOUT_THREE.replace('\nlayout: A wall', '\nnotes: optional\n  more notes\nlayout: A wall')
  const r = parseDirections(`${text}\n  shadows`)
  expect(r.ok).toBe(true)
  if (r.ok) {
    expect(r.directions.map(x => x.name)).toEqual(['Stamped Ledger', 'Pocket Almanac', 'Punch Clock'])
    expect(r.directions.map(x => x.layout)).toEqual([STAMPED_LAYOUT, 'Two facing pages.', 'A wall of time cards.'])
    expect(r.directions[2]?.type).toBe('Special Elite display, IBM Plex Mono body')
    expect(r.directions[0]).toEqual({
      name: 'Stamped Ledger',
      concept: 'A paper punch-card habit log.',
      palette: '#F2E8D0 background, #1F1B16 ink',
      type: 'Special Elite display, IBM Plex Mono body',
      layout: STAMPED_LAYOUT,
    })
  }
})

test('parses Markdown scout headings', () => {
  expect(parseDirections(SCOUT_THREE.replace('DIRECTION 1', '## Direction 1').replace('DIRECTION 2', '**DIRECTION 2**')))
    .toEqual(parseDirections(SCOUT_THREE))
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
