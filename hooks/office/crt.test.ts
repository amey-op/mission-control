import { expect, test } from 'claude-code/testing'

import { NO_SIGNAL, crtLines, drawCrt, statusLine, steerHandler } from './crt'
import type { CrtKit } from './crt'
import { parseTranscript } from './transcript'

const RAW = [
  { type: 'user', message: { content: 'build the thing' } },
  { type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: 'on it' }, { type: 'tool_use', name: 'Bash', input: { command: 'ls' } }], usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 100 } } },
  { type: 'assistant', message: { id: 'm2', content: [{ type: 'text', text: 'HANDOFF\nsummary: done' }] } },
]
  .map(o => JSON.stringify(o))
  .join('\n')
const messages = parseTranscript(RAW)

test('lines show messages, collapsed tools, hand-off and a status', () => {
  const l = crtLines({ name: 'Mark', messages })
  expect(l.map(x => x.kind)).toEqual(['user', 'assistant', 'tools', 'assistant', 'handoff', 'status'])
  expect(l[0]?.text).toBe('> build the thing')
  expect(l[2]?.text).toBe('  [1 tool call: Bash] command=ls')
  expect(l[4]?.text).toBe('HAND-OFF summary: done')
  expect(l[5]?.text).toBe(statusLine(messages))
  expect(l[5]?.text).toBe('tokens 130  cost $0.00')
})

test('rows limits the messages and a missing transcript is no signal', () => {
  expect(crtLines({ name: 'Mark', messages, rows: 1 }).filter(x => x.kind === 'assistant').length).toBe(1)
  expect(crtLines({ name: 'Mark', messages: null })).toEqual([{ kind: 'status', text: NO_SIGNAL }])
})

test('the steer handler sends trimmed notes only', () => {
  const sent: string[] = []
  const h = steerHandler({ steer: n => sent.push(n) })
  h('  slow down ')
  h('   ')
  expect(sent).toEqual(['slow down'])
})

test('the panel mounts on the desktop with the steer Input', async ($, on) => {
  on('ui.render' as never, { component: 'Pane', requestId: 'crt' } as never, ((h: unknown, e: unknown) =>
    drawCrt((h as { ui: { resolve: (e: unknown) => CrtKit } }).ui.resolve(e), { name: 'Mark', messages }, { steer: () => undefined })) as never)
  const ui = (await $.ui.mount({
    plugin: 'mission-control',
    component: 'Pane',
    requestId: 'crt',
    props: { title: 'CRT', isFocused: false, bodyColumns: 70, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, maxRows: 40 },
    surface: 'desktop',
  } as never)) as unknown as {
    drawn: () => Promise<unknown>
    find: (q: { type: string }) => Promise<{ props: Record<string, unknown> } | undefined>
    unmount: () => Promise<void>
  }
  await ui.drawn()
  expect(String((await ui.find({ type: 'Input' }))?.props.key)).toBe('crt-steer')
  await ui.unmount()
})
