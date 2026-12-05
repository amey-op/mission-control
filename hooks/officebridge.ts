import type { ShipRun } from '../types'
import { pollInbox, writeState, type BridgeFs, type Command } from './bridge'
import { approvePlan, budgetProtocolLine, rejectPlan, steerAgent, type OrchHost } from './orch'
import { homeOf, type Cell, type Host, type KeyValueStore } from './shared'

export type OfficeBridgeHost = OrchHost & {
  ship: Pick<Cell<ShipRun | null>, 'get'>
  fs: Host['fs'] & {
    rename: BridgeFs['rename']
    remove: (path: string) => Promise<unknown>
  }
  store: Host['store'] & KeyValueStore
}

/** The Office app's file bridge: ~/.claude/boards/office/state.json out, inbox/*.json in. */
function officeFs(h: OfficeBridgeHost): BridgeFs {
  return {
    read: async p => {
      try {
        return String(await h.fs.read(p))
      } catch {
        return null
      }
    },
    write: async (p, d) => {
      await h.fs.write(p, d)
    },
    rename: (a, b) => h.fs.rename(a, b),
    list: async d => (await h.fs.list(d)).map(e => e.name),
    remove: async p => {
      await h.fs.remove(p)
    },
  }
}

/** Every 2 s: write state.json when something changed, then run the app's inbox commands. Never throws. */
export async function officeTick(h: OfficeBridgeHost) {
  try {
    const dir = `${await homeOf(h)}/.claude/boards/office`
    const fs = officeFs(h)
    const board = await h.st.board.get()
    const ship = await h.ship.get()
    const items = board?.items ?? []
    const input = {
      board: items.map(i => ({ id: i.id, title: i.title, status: i.status, tier: i.tier, ...(i.role ? { role: i.role } : {}), ...(i.owner ? { owner: i.owner } : {}) })),
      phase: ship?.phase ?? board?.state ?? 'idle',
      budget: (await budgetProtocolLine(h)) ?? '',
      workers: items.filter(i => i.status === 'doing' && i.owner).map(i => ({ id: i.owner as string, item: i.id, status: i.status })),
    }
    const key = JSON.stringify(input)
    // only a chat with a board or a /ship run writes, so idle chats do not blank the app
    if ((board !== null || ship !== null) && (await h.store.get('officeKey')) !== key) {
      await writeState(fs, dir, { at: await h.clock.now(), ...input })
      await h.store.set('officeKey', key)
    }
    const seenList = ((await h.store.get('officeSeen')) as string[] | undefined) ?? []
    const seen = new Set(seenList)
    const { commands } = await pollInbox(fs, dir, seen)
    if (commands.length === 0) return
    await h.store.set('officeSeen', [...seen].slice(-500))
    for (const c of commands) await officeCommand(h, c)
  } catch {
    // the app is optional; a missing folder or a bad file never breaks the mod
  }
}

async function officeCommand(h: OfficeBridgeHost, c: Command) {
  const lead = (text: string) => h.prompt.submit({ text: `Office app: ${text}`, asUser: true })
  switch (c.type) {
    case 'approve':
      return approvePlan(h)
    case 'reject':
      return rejectPlan(h)
    case 'steer': {
      const id = c.to ?? c.item ?? ''
      return steerAgent(h, { id, name: id, ...(c.to ? { agentId: c.to } : {}) }, c.text ?? '')
    }
    case 'pick-direction':
      return lead(`the user picked direction ${String(c.choice ?? 1)}.`)
    case 'branch':
      return lead(`put item ${c.item ?? '?'} on its own branch and pull request${c.text ? ` (${c.text})` : ''}.`)
    case 'open-chat':
      return lead(`the user wants to talk to ${c.to ?? c.item ?? 'a role'}${c.text ? `: ${c.text}` : ''}.`)
    case 'send':
      return lead(c.text ?? '')
  }
}
