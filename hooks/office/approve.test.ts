import { expect, test } from 'claude-code/testing'

import { approveSummary, drawApprove } from './approve'
import type { ApproveData, ApproveKit } from './approve'

const PANE = {
  plugin: 'mission-control',
  component: 'Pane',
  requestId: 'approve',
  props: { title: 'Approve', isFocused: false, bodyColumns: 70, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, maxRows: 40 },
} as const

type Ui = {
  drawn: () => Promise<unknown>
  find: (q: { type: string }) => Promise<{ props: Record<string, unknown> } | undefined>
  unmount: () => Promise<void>
}

test('summary shows the goal and the item count', () => {
  expect(approveSummary({ state: 'proposed', goal: 'Ship it', itemCount: 3 })).toBe('Ship it (3 items)')
  expect(approveSummary({ state: 'proposed', goal: 'Ship it', itemCount: 1 })).toBe('Ship it (1 item)')
})

test('draws nothing unless the plan is proposed', () => {
  const kit = {} as ApproveKit
  const acts = { approve: () => undefined, reject: () => undefined }
  for (const state of ['approved', 'rejected', null] as const) {
    expect(drawApprove(kit, { state, goal: 'g', itemCount: 2 }, acts)).toBeNull()
  }
})


test('a proposed plan mounts Approve and Reject Buttons on the desktop', async ($, on) => {
  const d: ApproveData = { state: 'proposed', goal: 'Ship it', itemCount: 3 }
  on('ui.render' as never, { component: 'Pane', requestId: 'approve' } as never, ((h: unknown, e: unknown) =>
    drawApprove((h as { ui: { resolve: (e: unknown) => ApproveKit } }).ui.resolve(e), d, {
      approve: () => undefined,
      reject: () => undefined,
    })) as never)
  const ui = (await $.ui.mount({ ...PANE, surface: 'desktop' } as never)) as unknown as Ui
  await ui.drawn()
  expect(String((await ui.find({ type: 'Button' }))?.props.key)).toBe('approve-yes')
  await ui.unmount()
})

test('a plan that is not proposed draws nothing', () => {
  // nothing to approve: the Office leaves the space empty (null), so no Buttons appear
  const d: ApproveData = { state: 'approved', goal: 'Ship it', itemCount: 3 }
  expect(drawApprove({} as ApproveKit, d, { approve: () => undefined, reject: () => undefined })).toBeNull()
})
