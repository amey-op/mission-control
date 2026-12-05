
import type { Item } from '../types'
import { replayEvents } from './board'
import { crtSource, demoMessages, nextFloor, selectionName } from './office/office'
import type { OfficeData } from './office/office'
import { CHANGES, DEMO_SECONDS, demoState } from './office/demo'
import { buildPeople } from './office/people'
import type { Person } from './office/people'
import type { Seat, Track } from './office/anim'
import { parseTranscript, transcriptCandidates } from './office/transcript'
import type { LedgerInfo } from './office/ledgerwall'
import { type Host, homeOf } from './shared'

// ---------------------------------------------------------------- the Office tab

/** settings.json `office.enabled`: false turns the Office off (classic tabs only); anything else leaves it on */
export async function officeEnabled(h: Host): Promise<boolean> {
  try {
    const o = (await h.settings.office()) as { enabled?: unknown } | undefined
    return !(typeof o === 'object' && o !== null && o.enabled === false)
  } catch {
    return true
  }
}

export async function playDemo(h: Host) {
  const start = await h.clock.now()
  await h.st.officeDemo.set(() => start)
  // redraw at every change of the script, then end the run a little after the last stage
  // redraw only when the script changes something: a redraw reloads the picture's frame. Everything that follows a
  // change (the walks, the doors, people sitting down at the end) is already in the picture as animation.
  for (const c of CHANGES) h.clock.after(Math.round(c * 1000) + 50, () => h.ui.invalidate('ui.render'))
  h.clock.after(DEMO_SECONDS * 1000 + 4000, () => void stopDemo(h, start))
}

export async function stopDemo(h: Host, only?: number) {
  await h.st.officeDemo.set(v => (only === undefined || v === only ? null : v))
  await h.st.officeSel.set(() => null)
}

/** The transcript tail behind a person: the main chat for the head, the subagent file for a worker; null when unreadable. */
/** The tool input fields a say bubble reads (file, command, pattern, url). */
export const SAID_FIELDS = ['file_path', 'path', 'notebook_path', 'command', 'pattern', 'query', 'keywords', 'url'] as const

/** The run's money and progress for the head's office wall display: the current task's cost and tokens, items done. */
export async function officeLedger(h: Host, items: readonly Item[]): Promise<LedgerInfo> {
  const info: LedgerInfo = { done: items.filter(i => i.status === 'done').length, total: items.length }
  const task = await h.st.task.get()
  if (task === null) return info
  const now = await h.st.sessionUsd.get()
  const usd = task.usd ?? (now !== null && task.startUsd !== undefined ? now - task.startUsd : undefined)
  if (usd !== undefined) info.usd = usd
  info.tokens = task.main.input + task.main.output + task.sub.input + task.sub.output
  info.minutes = Math.round(((task.endedAt ?? (await h.clock.now())) - task.startedAt) / 60000)
  return info
}

/** The latest calls as the Office's say bubbles take them. */
export async function officeCalls(h: Host) {
  return Object.entries(await h.st.officeCalls.get()).map(([k, c]) => (k === 'main' ? { tool: c.tool, input: c.input } : { tool: c.tool, input: c.input, agentId: k }))
}

export async function readCrt(h: Host, src: ReturnType<typeof crtSource>) {
  if (src === null) return null
  try {
    // a chat keeps its transcripts in the project folder where it started, which need not be today's cwd
    const root = `${await homeOf(h)}/.claude/projects`
    const folders = (await h.fs.list(root)).map(e => e.name)
    for (const file of transcriptCandidates(root, String(await h.session.cwd()), folders, await h.session.id(), src === 'main' ? undefined : src.agentId)) {
      try {
        // enough for the screen's rows and the hand-off at the end
        return parseTranscript(String(await h.fs.read(file)), 200).slice(-30)
      } catch {
        // not in this folder
      }
    }
    return null
  } catch {
    return null
  }
}

/** A steering note from the CRT goes to the main chat, addressed to the person picked. */
export async function steerOffice(h: Host, p: Person | undefined, note: string) {
  const to = p === undefined || p.id === 'head' ? '' : `Steering note for ${p.name}${p.agentId === undefined ? '' : ` (agent ${p.agentId})`}: `
  await h.prompt.submit({ text: `${to}${note}`, asUser: true })
}

/** The real board as the Office sees it: the plan's (or shared board's) items and the people working them. Reads only. */
export async function officeBoard(h: Host) {
  const board = await h.st.board.get()
  const shared = await h.st.shared.get()
  const isShared = (await h.st.boardView.get()) === 'shared' && shared.name !== null
  const items = isShared ? replayEvents(shared.events) : (board?.items ?? [])
  const now = await h.st.now.get()
  // the stamp shows for items accepted in the last few seconds, or since the floor was last drawn
  const prevFloor = await h.st.officeFloor.get()
  const nowMs = await h.clock.now()
  const accepted = items
    .filter(i => i.status === 'done' && ((i.endedAt ?? 0) > nowMs - 6000 || prevFloor?.items.some(p => p.id === i.id && p.status !== 'done') === true))
    .map(i => i.id)
  const people = buildPeople({
    items,
    agents: await h.st.agents.get(),
    // every agent's latest call (their bubble and activity), and the main chat's while it is busy
    calls: (await officeCalls(h)).filter(c => c.agentId !== undefined || !(now === null || now.isDone)),
    ...(isShared || board === null ? {} : { planState: board.state }),
    accepted,
  })
  return { board, isShared, items, people }
}

/** Keeps the stored floor in step with the board (outside drawing, which may not write state), so walks start once. */
export async function refreshFloor(h: Host) {
  if ((await h.st.officeDemo.get()) !== null) return
  const { items, people } = await officeBoard(h)
  const prev = await h.st.officeFloor.get()
  const now = Math.floor((await h.clock.now()) / 1000)
  const floor = nextFloor(prev, items, people, now)
  if (floor !== prev) await h.st.officeFloor.set(() => floor)
}

/** Clock seconds for a picture drawn as of now, to the hundredth (a whole display frame is about 0.017 s). */
export const asOfNow = (ms: number): number => Math.round(ms / 10) / 100

/** Everything the Office draws, from the scripted demo while it plays, else from the real board. */
export async function officeData(h: Host, px: number): Promise<OfficeData> {
  const nowMs = await h.clock.now()
  const selected = await h.st.officeSel.get()
  const demoStart = await h.st.officeDemo.get()
  if (demoStart !== null) {
    const d = demoState((nowMs - demoStart) / 1000)
    const name = selectionName(selected, d.people, d.items)
    const imageMode = await h.st.officeImage.get()
    // frame mode: drawn as of the change, never as of "now": the markup must not change while nothing changes, or
    // the frame reloads (and blinks) and the animations restart. Image mode: drawn as of now, because the app may
    // redraw an image on any pane redraw, and a picture drawn as of the change would replay its walks from the start.
    // The walks, doors and sitting down at the end are all inside the picture either way.
    const clock = imageMode ? asOfNow(nowMs - demoStart) : d.at
    return {
      px,
      clock,
      goal: d.goal,
      state: d.planState,
      items: d.items,
      people: d.people,
      seats: d.moves.seats,
      tracks: d.moves.tracks,
      moves: { ...d.whiteboard, clock },
      selected,
      crt: name === null ? null : { name, messages: demoMessages(selected, d.people, d.items) },
      demo: { stage: d.stage, t: d.t },
      imageMode,
      stepPx: await h.st.officeStep.get(),
      // the demo's wall display counts up with the script
      ledger: { done: d.items.filter(i => i.status === 'done').length, total: d.items.length, usd: Math.round(d.t * 4) / 100, tokens: Math.round(d.t * 9000), minutes: Math.round(d.t / 6) },
    }
  }
  const { board, isShared, items, people } = await officeBoard(h)
  // pure: the stored floor is only read here; refreshFloor (on a clock tick) writes it
  const floor = nextFloor(await h.st.officeFloor.get(), items, people, Math.floor(nowMs / 1000))
  // as in the demo: drawn as of the change, or as of now in image mode
  const imageMode = await h.st.officeImage.get()
  const clock = imageMode ? asOfNow(nowMs) : floor.at
  const name = selectionName(selected, people, items)
  return {
    px,
    clock,
    goal: board?.goal ?? '',
    state: isShared ? null : (board?.state ?? null),
    items,
    people,
    seats: floor.seats as Seat[],
    tracks: floor.tracks as Track[],
    moves: { prev: floor.prevItems, at: floor.at, clock },
    selected,
    crt: name === null ? null : { name, messages: await readCrt(h, crtSource(selected, people, items)) },
    demo: null,
    imageMode,
    stepPx: await h.st.officeStep.get(),
    ledger: await officeLedger(h, items),
    calls: await officeCalls(h),
  }
}
