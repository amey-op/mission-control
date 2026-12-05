import { expect, test } from 'claude-code/testing'

import { addMemo, parseMemoLines, memosFor, routeMemo, memoToolSpec, MEMO_CAP, type Memo } from './memo'

const m = (to: string, text: string, at = 1): Memo => ({ from: 'builder', to, text, at })

test('addMemo appends and ignores empty text', () => {
  const a = addMemo([], m('lead', ' hi '))
  expect(a).toEqual([m('lead', 'hi')])
  expect(addMemo(a, m('lead', '  '))).toEqual(a)
})

test('addMemo keeps the last 200', () => {
  let l: Memo[] = []
  for (let i = 0; i < MEMO_CAP + 5; i++) l = addMemo(l, m('lead', `n${i}`, i))
  expect(l.length).toBe(MEMO_CAP)
  expect(l[0]?.text).toBe('n5')
  expect(l[l.length - 1]?.text).toBe(`n${MEMO_CAP + 4}`)
})

test('parseMemoLines finds memo lines only', () => {
  const r = parseMemoLines('done\nMEMO to Reviewer: check x\n  memo to lead : y z\nMEMO to: none', 'builder', 7)
  expect(r).toEqual([
    { from: 'builder', to: 'reviewer', text: 'check x', at: 7 },
    { from: 'builder', to: 'lead', text: 'y z', at: 7 },
  ])
})

test('memosFor filters by role', () => {
  const l = [m('lead', 'a'), m('writer', 'b'), m('Lead', 'c')]
  expect(memosFor(l, 'lead').map(x => x.text)).toEqual(['a', 'c'])
  expect(memosFor(l, 'nobody')).toEqual([])
})

test('routeMemo stores and sends to a live role agent', () => {
  const r = routeMemo([], m('Reviewer', ' check x '), { reviewer: 'ag7' })
  expect(r.memos.length).toBe(1)
  expect(r.send).toEqual({ to: { agentId: 'ag7' }, text: 'Memo from builder: check x' })
})

test('routeMemo only stores when the role has no agent or text is empty', () => {
  expect(routeMemo([], m('writer', 'hi'), { reviewer: 'ag7' })).toEqual({ memos: [m('writer', 'hi')] })
  expect(routeMemo([], m('reviewer', '  '), { reviewer: 'ag7' })).toEqual({ memos: [] })
})

test('memoToolSpec asks for to and text', () => {
  expect(memoToolSpec.name).toBe('memo')
  expect(memoToolSpec.inputSchema.required).toEqual(['to', 'text'])
})
