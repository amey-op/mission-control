// Scout design directions: parse, dedupe, avoid-list, default pick. Pure, no I/O.

export type Direction = { name: string; concept: string; palette: string; type: string; layout: string }
export type PastDirection = { name: string; palette: string; layout: string }
export type ParseResult = { ok: true; directions: Direction[] } | { ok: false; error: string }

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9#]+/g, ' ').trim()

/** Parse blocks headed 'DIRECTION n' with a Name field, or headings with an inline name.
 *  Needs exactly 3 complete, distinct directions. */
export function parseDirections(text: string): ParseResult {
  const src = typeof text === 'string' ? text : ''
  const blocks: { name: string; fields: Record<string, string> }[] = []
  let cur: { name: string; fields: Record<string, string> } | null = null
  let key = ''
  for (const raw of src.split(/\r?\n/)) {
    const line = raw.trim()
    const h = /^(?:#+\s*)?(?:direction\s*)?(\d+)\s*[:.)\-]\s*(.+)$/i.exec(line)
    const standalone = /^(?:#+\s*)?(?:\*\*direction\s+\d+\*\*|direction\s+\d+)$/i.test(line)
    const f = /^(?:[-*]\s*)?\**(name|concept|palette|type|typography|layout)\**\s*[:\-]\s*(.*)$/i.exec(line)
    if (f && cur) {
      key = f[1]!.toLowerCase().replace('typography', 'type')
      cur.fields[key] = f[2]!.trim()
    } else if (h || standalone) {
      cur = { name: h?.[2]?.replace(/[*#]/g, '').trim() ?? '', fields: {} }
      blocks.push(cur)
      key = ''
    } else if (/^(?:[-*]\s*)?\**[a-z][\w -]*\**\s*:/i.test(line)) {
      key = ''
    } else if (cur && key && line) {
      cur.fields[key] += ' ' + line
    }
  }
  const out: Direction[] = []
  for (const b of blocks) {
    const { name: fieldName, concept, palette, type, layout } = b.fields
    const name = b.name || fieldName
    if (!name || !concept || !palette || !type || !layout) {
      return { ok: false, error: `direction "${name || '?'}" is missing a field` }
    }
    out.push({ name, concept, palette, type, layout })
  }
  if (out.length !== 3) return { ok: false, error: `expected 3 directions, got ${out.length}` }
  const dup = findDuplicate(out)
  if (dup) return { ok: false, error: dup }
  return { ok: true, directions: out }
}

/** Describe the first near-duplicate pair (same name, or same palette and layout), else null. */
export function findDuplicate(ds: Pick<Direction, 'name' | 'palette' | 'layout'>[]): string | null {
  for (let i = 0; i < ds.length; i++) {
    for (let j = i + 1; j < ds.length; j++) {
      const a = ds[i]!, b = ds[j]!
      if (norm(a.name) === norm(b.name)) return `duplicate name: ${a.name}`
      if (norm(a.palette) === norm(b.palette) && norm(a.layout) === norm(b.layout)) {
        return `near-duplicate: ${a.name} and ${b.name} share palette and layout`
      }
    }
  }
  return null
}

/** Avoid-list text from past runs, to stop scouts repeating earlier looks. '' if none. */
export function antiTemplate(pastRuns: PastDirection[]): string {
  const seen = new Set<string>()
  const lines: string[] = []
  for (const p of pastRuns ?? []) {
    const k = `${norm(p.name)}|${norm(p.palette)}|${norm(p.layout)}`
    if (seen.has(k)) continue
    seen.add(k)
    lines.push(`- ${p.name} (palette: ${p.palette}; layout: ${p.layout})`)
  }
  if (!lines.length) return ''
  return `Avoid these looks used in past runs. Do not reuse the names, palettes or layouts:\n${lines.join('\n')}`
}

/** Default when the user is away: the first direction. */
export function pickDefault(directions: Direction[]): Direction | undefined {
  return directions[0]
}
