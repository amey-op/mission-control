// Sprite engine: indexed pixel maps (one character per pixel, '.' is empty) compiled to SVG <symbol>s.
// A map is drawn once per frame into a Grid, outlined automatically, then each palette key becomes
// one <path> made of merged rectangles, so a symbol is small and a scene reuses it with <use>.
// Pure: no state, no `$`. Integer coordinates only.

export const SPRITE_W = 24
export const SPRITE_H = 32

/** A row segment for templates: [x, pixels]. ' ' and '.' inside pixels are left untouched. */
export type Seg = [number, string]
/** A template: row y holds the segments drawn on that row (null for none). */
export type Template = (Seg | Seg[] | null)[]

export class Grid {
  readonly w: number
  readonly h: number
  private c: string[]
  constructor(w = SPRITE_W, h = SPRITE_H) {
    this.w = w
    this.h = h
    this.c = new Array<string>(w * h).fill('.')
  }
  get(x: number, y: number): string {
    return x < 0 || y < 0 || x >= this.w || y >= this.h ? '.' : (this.c[y * this.w + x] ?? '.')
  }
  px(x: number, y: number, k: string): this {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.c[y * this.w + x] = k
    return this
  }
  rect(x: number, y: number, w: number, h: number, k: string): this {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.px(i, j, k)
    return this
  }
  /** horizontal run from x0 to x1 inclusive */
  run(y: number, x0: number, x1: number, k: string): this {
    return this.rect(x0, y, x1 - x0 + 1, 1, k)
  }
  /** draw a template with its row 0 at y = dy; only non-'.' pixels are written */
  stamp(t: Template, dx = 0, dy = 0): this {
    t.forEach((row, y) => {
      if (!row) return
      const segs: Seg[] = typeof row[0] === 'number' ? [row as Seg] : (row as Seg[])
      for (const [x, s] of segs) for (let i = 0; i < s.length; i++) {
        const k = s[i]
        if (k && k !== '.' && k !== ' ') this.px(dx + x + i, dy + y, k)
      }
    })
    return this
  }
  /** replace key `from` with `to` where `test` holds */
  recolor(from: string, to: string, test: (x: number, y: number) => boolean = () => true): this {
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (this.get(x, y) === from && test(x, y)) this.px(x, y, to)
    return this
  }
  /** 1 px outline (4-neighbour) around everything drawn */
  outline(k = 'o'): this {
    const add: [number, number][] = []
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        if (this.get(x, y) !== '.') continue
        const n = [this.get(x - 1, y), this.get(x + 1, y), this.get(x, y - 1), this.get(x, y + 1)]
        if (n.some((v) => v !== '.' && v !== k)) add.push([x, y])
      }
    for (const [x, y] of add) this.px(x, y, k)
    return this
  }
  rows(): string[] {
    const out: string[] = []
    for (let y = 0; y < this.h; y++) out.push(this.c.slice(y * this.w, (y + 1) * this.w).join(''))
    return out
  }
}

/** Keys used in a map, in first-seen order. */
export function keysOf(rows: string[]): string[] {
  const seen = new Set<string>()
  for (const r of rows) for (const k of r) if (k !== '.') seen.add(k)
  return [...seen]
}

/** Pixel count per key. */
function counts(rows: string[]): Map<string, number> {
  const n = new Map<string, number>()
  for (const r of rows) for (const k of r) if (k !== '.') n.set(k, (n.get(k) ?? 0) + 1)
  return n
}

/** Merge horizontal runs downward into rectangles [x, y, w, h]. `want(x, y)` marks pixels this layer may
 *  cover; a run is kept only if it holds at least one pixel that `must(x, y)` this layer paint. */
function rects(rows: string[], want: (k: string) => boolean, must: (k: string) => boolean): [number, number, number, number][] {
  const open = new Map<string, [number, number]>()
  const done: [number, number, number, number][] = []
  rows.forEach((r, y) => {
    const runs = new Set<string>()
    for (let x = 0; x < r.length; ) {
      if (!want(r[x] ?? '.')) {
        x++
        continue
      }
      let e = x
      let need = must(r[x] ?? '.')
      while (want(r[e + 1] ?? '.')) need = must(r[++e] ?? '.') || need
      if (need) runs.add(`${x},${e - x + 1}`)
      x = e + 1
    }
    for (const [key, [y0, h]] of open)
      if (!runs.has(key)) {
        const [x, w] = key.split(',').map(Number) as [number, number]
        done.push([x, y0, w, h])
        open.delete(key)
      }
    for (const key of runs) {
      const o = open.get(key)
      if (o) o[1]++
      else open.set(key, [y, 1])
    }
  })
  for (const [key, [y0, h]] of open) {
    const [x, w] = key.split(',').map(Number) as [number, number]
    done.push([x, y0, w, h])
  }
  return done.sort((a, b) => a[1] - b[1] || a[0] - b[0])
}

/**
 * Compile an indexed map into SVG paths, painted back to front: the outline key first, then the others
 * by pixel count. Each layer may spill over pixels that a later layer repaints, which merges it into far
 * fewer rectangles (the outline becomes the whole silhouette). Throws on a key the palette lacks.
 */
export function compile(rows: string[], pal: Record<string, string>, base = 'o'): string {
  const n = counts(rows)
  const order = [...n.keys()].sort((a, b) => (a === base ? -1 : b === base ? 1 : (n.get(b) ?? 0) - (n.get(a) ?? 0)))
  let s = ''
  order.forEach((k, i) => {
    if (!pal[k]) throw new Error(`sprite key '${k}' has no colour`)
    const later = new Set(order.slice(i))
    const d = rects(rows, (v) => later.has(v), (v) => v === k)
      .map(([x, y, w, h]) => `M${x} ${y}h${w}v${h}h-${w}z`)
      .join('')
    s += `<path fill="${pal[k]}" d="${d}"/>`
  })
  return s
}

/** One reusable symbol, 24x32 user units. */
export function symbol(id: string, rows: string[], pal: Record<string, string>): string {
  return `<symbol id="${id}" viewBox="0 0 ${SPRITE_W} ${SPRITE_H}" width="${SPRITE_W}" height="${SPRITE_H}" shape-rendering="crispEdges">${compile(rows, pal)}</symbol>`
}

/** Place a symbol; `flip` mirrors it in place (side views face right, flip for left). */
export function use(id: string, x: number, y: number, flip = false): string {
  return flip
    ? `<use href="#${id}" transform="translate(${x + SPRITE_W} ${y}) scale(-1 1)"/>`
    : `<use href="#${id}" x="${x}" y="${y}"/>`
}
