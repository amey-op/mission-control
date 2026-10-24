import glyphData from '../../theme/fonts/glyphs'

/** silkscreen (8, 16) is the legible pixel font for small text; the others are display stand-ins */
export type FontKey = 'michroma' | 'jost' | 'marcellus' | 'silkscreen'
export type FontSize = 7 | 8 | 9 | 12 | 16

/** One baked glyph: rows of '0'/'1' for the ink box, placed by ox (from pen x) and oy (from baseline, negative is up). */
export type Glyph = { adv: number; ox: number; oy: number; w: number; h: number; rows: string[] }
export type BakedFont = { ascent: number; descent: number; lineHeight: number; glyphs: Record<string, Glyph> }
export type GlyphData = { fonts: Record<string, Record<string, BakedFont>> }

export type TextOpts = {
  font: FontKey
  size: FontSize
  /** left edge (or right edge / centre, see align) in SVG units */
  x?: number
  /** top of the first line */
  y?: number
  fill?: string
  /** whole pixels to SVG units; default 1 */
  scale?: number
  align?: 'start' | 'middle' | 'end'
}

const DEFAULT = glyphData as unknown as GlyphData

function fontOf(data: GlyphData, font: string, size: number): BakedFont {
  const f = data.fonts[font]?.[String(size)]
  if (!f) throw new Error(`pixeltext: no baked font ${font} ${size}`)
  return f
}

function glyphOf(f: BakedFont, ch: string): Glyph {
  return f.glyphs[ch] ?? f.glyphs['?']!
}

/** Width of one line in baked pixels (no scale). */
function lineWidth(f: BakedFont, line: string): number {
  let w = 0
  for (const ch of line) w += glyphOf(f, ch).adv
  return w
}

/** Size of a string in baked pixels; multiply by scale for SVG units. */
export function measureText(
  text: string,
  font: FontKey,
  size: FontSize,
  data: GlyphData = DEFAULT,
): { width: number; height: number } {
  const f = fontOf(data, font, size)
  const lines = text.split('\n')
  return { width: Math.max(...lines.map(l => lineWidth(f, l))), height: lines.length * f.lineHeight }
}

/**
 * Turn a string into crisp SVG rects (one per horizontal run of ink), wrapped in a
 * group with crispEdges. Pure: same input, same markup. Newlines start a new line;
 * characters outside printable ASCII draw as '?'.
 */
export function pixelText(text: string, o: TextOpts, data: GlyphData = DEFAULT): string {
  const f = fontOf(data, o.font, o.size)
  const s = o.scale ?? 1
  const x0 = o.x ?? 0
  const y0 = o.y ?? 0
  const rects: string[] = []
  text.split('\n').forEach((line, li) => {
    const w = lineWidth(f, line)
    let pen = o.align === 'middle' ? -Math.round(w / 2) : o.align === 'end' ? -w : 0
    const base = li * f.lineHeight + f.ascent
    for (const ch of line) {
      const g = glyphOf(f, ch)
      g.rows.forEach((row, ry) => {
        let i = 0
        while (i < row.length) {
          if (row[i] !== '1') {
            i++
            continue
          }
          let j = i
          while (j < row.length && row[j] === '1') j++
          const rx = x0 + (pen + g.ox + i) * s
          const ry2 = y0 + (base + g.oy + ry) * s
          rects.push(`<rect x="${rx}" y="${ry2}" width="${(j - i) * s}" height="${s}"/>`)
          i = j
        }
      })
      pen += g.adv
    }
  })
  return `<g fill="${o.fill ?? '#000'}" shape-rendering="crispEdges">${rects.join('')}</g>`
}
