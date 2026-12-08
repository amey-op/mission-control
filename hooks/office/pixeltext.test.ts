import { expect, test } from 'claude-code/testing'

import glyphData from '../../theme/fonts/glyphs'
import { measureText, pixelText } from './pixeltext'
import type { FontKey, FontSize, GlyphData } from './pixeltext'

const data = glyphData as unknown as GlyphData
const FONTS: FontKey[] = ['michroma', 'jost', 'marcellus']
const SIZES: FontSize[] = [7, 9, 12]

test('every font and size covers printable ASCII', () => {
  for (const f of FONTS)
    for (const s of SIZES) {
      const g = data.fonts[f]![String(s)]!.glyphs
      for (let c = 32; c <= 126; c++) {
        const gl = g[String.fromCharCode(c)]
        expect(gl).toBeTruthy()
        if (c !== 32) expect(gl!.w > 0 && gl!.h > 0).toBe(true)
      }
    }
})

test('glyph rows match their declared box and are 1-bit', () => {
  for (const f of FONTS)
    for (const s of SIZES)
      for (const g of Object.values(data.fonts[f]![String(s)]!.glyphs)) {
        expect(g.rows.length).toBe(g.h)
        for (const r of g.rows) {
          expect(r.length).toBe(g.w)
          expect(/^[01]+$/.test(r)).toBe(true)
        }
      }
})

test('advance widths are positive and grow with size', () => {
  for (const f of FONTS) {
    const w = SIZES.map(s => measureText('Work floor', f, s).width)
    expect(w[0]! > 0).toBe(true)
    expect(w[0]! < w[1]!).toBe(true)
    expect(w[1]! < w[2]!).toBe(true)
  }
})

test('measureText sums advances and counts lines', () => {
  const one = measureText('A', 'jost', 9)
  expect(measureText('AA', 'jost', 9).width).toBe(one.width * 2)
  expect(measureText('A\nA', 'jost', 9).height).toBe(one.height * 2)
})

test('output is deterministic crisp rects', () => {
  const a = pixelText('Office', { font: 'michroma', size: 9, x: 4, y: 6, fill: '#123456' })
  expect(a).toBe(pixelText('Office', { font: 'michroma', size: 9, x: 4, y: 6, fill: '#123456' }))
  expect(a.startsWith('<g fill="#123456" shape-rendering="crispEdges">')).toBe(true)
  expect(a.includes('<rect ')).toBe(true)
})

test('rects stay inside the measured box and on integer pixels', () => {
  const m = measureText('Plan progress', 'marcellus', 12)
  const svg = pixelText('Plan progress', { font: 'marcellus', size: 12, x: 10, y: 20 })
  for (const mt of svg.matchAll(/x="(-?[\d.]+)" y="(-?[\d.]+)" width="(\d+)" height="1"/g)) {
    const x = Number(mt[1]), y = Number(mt[2]), w = Number(mt[3])
    expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true)
    expect(x >= 10 - 2 && x + w <= 10 + m.width + 2).toBe(true)
    expect(y >= 20 - 2 && y <= 20 + m.height + 2).toBe(true)
  }
})

test('scale multiplies positions and sizes', () => {
  const a = pixelText('I', { font: 'jost', size: 7 })
  const b = pixelText('I', { font: 'jost', size: 7, scale: 3 })
  const first = (s: string) => /x="(-?\d+)" y="(-?\d+)" width="(\d+)" height="(\d+)"/.exec(s)!
  const A = first(a), B = first(b)
  expect(Number(B[1])).toBe(Number(A[1]) * 3)
  expect(Number(B[2])).toBe(Number(A[2]) * 3)
  expect(Number(B[3])).toBe(Number(A[3]) * 3)
  expect(Number(B[4])).toBe(3)
})

test('align end shifts left by the text width; unknown chars draw as ?', () => {
  const w = measureText('Hi', 'jost', 9).width
  const start = pixelText('Hi', { font: 'jost', size: 9, x: 50 })
  const end = pixelText('Hi', { font: 'jost', size: 9, x: 50 + w, align: 'end' })
  expect(end.replace(/x="-?\d+"/g, '')).toBe(start.replace(/x="-?\d+"/g, ''))
  const x0 = (s: string) => Number(/x="(-?\d+)"/.exec(s)![1])
  expect(x0(end)).toBe(x0(start))
  expect(pixelText('é', { font: 'jost', size: 9 })).toBe(pixelText('?', { font: 'jost', size: 9 }))
})

test('empty string gives an empty group and a missing font throws', () => {
  expect(pixelText('', { font: 'jost', size: 9 }).includes('<rect')).toBe(false)
  expect(() => pixelText('a', { font: 'jost', size: 8 as FontSize })).toThrow()
})
