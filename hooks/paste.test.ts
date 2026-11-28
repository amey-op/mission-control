import { expect, test } from 'claude-code/testing'

import { isStaleWake, withoutPastes } from './paste'

test('withoutPastes drops pasted blocks and keeps what was typed', () => {
  const t = '\n\n<pasted_content id="76f4">\nopened in Browser at localhost:4321, click it\n</pasted_content id="76f4">\n\nnot that good'
  expect(withoutPastes(t)).toBe('not that good')
  expect(withoutPastes('plain text')).toBe('plain text')
})

const wake = 'Mission Control: new handoffs to review:\nsite (sonnet): Built it | files: a | checks: b | issues: c\nNothing else is running.\nReview this now'

test('isStaleWake is true once no named item is still in review', () => {
  expect(isStaleWake(wake, [{ id: 'site', status: 'done' }])).toBe(true)
  expect(isStaleWake(wake, [{ id: 'site', status: 'review' }])).toBe(false)
})

test('isStaleWake leaves other prompts alone', () => {
  expect(isStaleWake('hello', [{ id: 'site', status: 'done' }])).toBe(false)
  expect(isStaleWake('Mission Control: new handoffs to review:\nNothing else is running.', [])).toBe(false)
})
