// Critic verdict parsing and review routing. Pure, no I/O.

export type Verdict = 'accept' | 'rework'
export type Critic = { score: number; defects: string[]; verdict: Verdict }

const VISIBLE_EXT = /\.(html|css|tsx|jsx|svg)$/i

/** Parse 'SCORE n/10', a 'DEFECTS' list and 'VERDICT accept|rework'. Never throws.
 *  Malformed text yields score 0, no defects and verdict 'rework' (fail safe). */
export function parseCritic(text: string): Critic {
  const src = typeof text === 'string' ? text : ''
  const sm = /SCORE\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(?:\/\s*10)?/i.exec(src)
  const score = sm ? Math.max(0, Math.min(10, Number(sm[1]))) : 0
  const vm = /VERDICT\s*[:=]?\s*(accept|rework)/i.exec(src)
  const verdict: Verdict = vm ? (vm[1]!.toLowerCase() as Verdict) : 'rework'

  const defects: string[] = []
  const lines = src.split(/\r?\n/)
  let inList = false
  for (const raw of lines) {
    const line = raw.trim()
    if (/^DEFECTS\b/i.test(line)) {
      inList = true
      const rest = line.replace(/^DEFECTS\s*[:\-]?\s*/i, '')
      if (rest && !/^none\.?$/i.test(rest)) defects.push(rest.replace(/^[-*\d.)\s]+/, ''))
      continue
    }
    if (!inList) continue
    if (/^(SCORE|VERDICT)\b/i.test(line)) { inList = false; continue }
    if (!line) continue
    const m = /^(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line)
    if (m) { if (m[1] && !/^none\.?$/i.test(m[1])) defects.push(m[1].trim()) }
    else if (!/^none\.?$/i.test(line)) inList = false
  }
  return { score, defects, verdict }
}

export type ReviewItem = { role?: string; files?: string[] }

/** Visible work (designer role or UI file types) goes to the critic, the rest to the lead. */
export function routeReview(item: ReviewItem): 'critic' | 'lead' {
  if ((item.role ?? '').toLowerCase() === 'designer') return 'critic'
  return (item.files ?? []).some(f => VISIBLE_EXT.test(f)) ? 'critic' : 'lead'
}

/** Notes handed back to the worker when the critic asks for rework. '' if accepted. */
export function reworkNotes(p: Critic): string {
  if (p.verdict === 'accept') return ''
  const head = `Critic scored ${p.score}/10 and asked for rework.`
  if (!p.defects.length) return `${head} No specific defects were listed; re-check against the brief.`
  return `${head} Fix these defects:\n${p.defects.map((d, i) => `${i + 1}. ${d}`).join('\n')}`
}
