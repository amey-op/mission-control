import { C, STATUS_GLYPH, STATUS_LABEL, clip, meter, statusColor, tierColor } from '../theme'
import { TIERS, timelineSegments, workerCost } from '../board'
import { fmtDuration, fmtTokens, fmtUsd, totalTokens } from '../lib'
import type { CodingTier, GitMode, Item, Status } from '../../types'
import { drawRow, drawRule } from './parts'
import type { BoardActs, BoardData, Drawn, Kit } from './contract'

const STATUSES: Status[] = ['todo', 'doing', 'review', 'done']

const GIT_MODES: { id: GitMode; label: string }[] = [
  { id: 'leave', label: 'leave alone' },
  { id: 'commit', label: 'commit on this branch' },
  { id: 'branch', label: 'new branch' },
  { id: 'pr', label: 'new branch + PR' },
  { id: 'items', label: 'branch + PR per item' },
]
const GIT_NOTE: Record<GitMode, string> = {
  leave: 'No commits, branches or pull requests. Changes stay uncommitted.',
  commit: 'One commit on the current branch after review. No push, no pull request.',
  branch: 'A new orch/<goal> branch and one commit after review. No push, no pull request.',
  pr: 'A new orch/<goal> branch, one commit, a push, and a pull request against the base branch.',
  items: 'Each accepted item gets its own orch/<item> branch and pull request, merged after its checks pass.',
}

/** The coding-order presets the one control cycles through. */
export const CODING_ORDERS: { order: CodingTier[]; label: string }[] = [
  { order: ['codex', 'agy', 'claude'], label: 'Codex > agy > Claude' },
  { order: ['agy', 'codex', 'claude'], label: 'agy > Codex > Claude' },
  { order: ['claude'], label: 'Claude only' },
  { order: ['codex', 'claude'], label: 'Codex > Claude' },
  { order: ['agy', 'claude'], label: 'agy > Claude' },
]
/** The preset after the current one; an order that matches none starts at the first. */
export function nextCodingOrder(cur: readonly CodingTier[] | undefined): CodingTier[] {
  const i = CODING_ORDERS.findIndex(p => p.order.join() === (cur ?? CODING_ORDERS[0]!.order).join())
  return CODING_ORDERS[(i + 1) % CODING_ORDERS.length]!.order
}

// register.tsx supplies these two when it wires the control; without them the control is not drawn
type WithOrder = { codingOrder?: CodingTier[] }
type ActsWithOrder = { setCodingOrder?: (order: CodingTier[]) => unknown }

export function drawBoard(kit: Kit, d: BoardData, a: BoardActs): Drawn {
  const { Box, Text, Button } = kit
  const { board, shared, items, isShared, isEditable, isOrch } = d

  const rule = (title: string, right = '') => drawRule(kit, title, right)
  const order = (d as BoardData & WithOrder).codingOrder
  const setOrder = (a as BoardActs & ActsWithOrder).setCodingOrder
  const orderLabel = (CODING_ORDERS.find(p => p.order.join() === (order ?? CODING_ORDERS[0]!.order).join()) ?? { label: (order ?? []).join(' > ') }).label

  const doneCount = items.filter(i => i.status === 'done').length
  const m = meter(doneCount, items.length)

  const card = (it: Item) => (
    <Box key={`n-${it.id}`} flexDirection="column" borderStyle="single" borderColor={tierColor(it.tier)} borderDimColor paddingX={1}>
      <Box columnGap={1}>
        <Text bold>{it.id}</Text>
        <Text color={tierColor(it.tier)}>
          {it.tier} {it.size}
        </Text>
        <Text bold wrap="truncate">
          {it.title}
        </Text>
      </Box>
      {it.files.length > 0 && (
        <Text dimColor wrap="truncate">
          {it.files.join(', ')}
        </Text>
      )}
      {it.deps.length > 0 && (
        <Text dimColor wrap="truncate">
          ↳ after {it.deps.join(', ')}
        </Text>
      )}
      {it.owner !== undefined && (
        <Text dimColor wrap="truncate">
          {it.ownerKind === 'chat' ? 'chat ' : 'agent '}
          {it.owner.slice(0, 8)}
          {it.model ? ` · ${it.model}` : ''}
          {it.startedAt !== undefined ? ` · ${fmtDuration((it.endedAt ?? d.now) - it.startedAt)}` : ''}
          {it.usage ? ` · ${fmtTokens(totalTokens(it.usage))} tok · ${fmtUsd(workerCost(it).usd)} (start-up ${fmtUsd(workerCost(it).startup)})` : ''}
        </Text>
      )}
      {it.rework > 0 && <Text color={C.amber}>↳ rework {it.rework}</Text>}
      {it.handoff !== undefined && (
        <Box flexDirection="column">
          <Text wrap="truncate">▸ {it.handoff.summary}</Text>
          {it.handoff.issues && it.handoff.issues !== 'none' && (
            <Text color={C.amber} wrap="truncate">
              ▸ {it.handoff.issues}
            </Text>
          )}
        </Box>
      )}
      {it.reviewNotes !== undefined && (
        <Text color={C.violet} wrap="truncate">
          ◆ {it.reviewNotes}
        </Text>
      )}
      {isEditable && (
        <Box columnGap={1} flexWrap="wrap">
          {TIERS.map(t => (
            <Button
              key={`${it.id}-t-${t}`}
              label={t}
              plain
              dimColor={it.tier !== t}
              variant={it.tier === t ? 'primary' : 'secondary'}
              onPress={() => a.setTier(it.id, t)}
            />
          ))}
          <Button key={`${it.id}-rm`} label="remove" plain dimColor onPress={() => a.remove(it.id)} />
        </Box>
      )}
      {!isShared && it.status === 'review' && it.reviewerAgent === undefined && (
        <Box>
          <Button key={`${it.id}-rv`} label="ask a clean reviewer" plain dimColor onPress={() => a.askReviewer(it.id)} />
        </Box>
      )}
      {isShared && (
        <Box columnGap={1} flexWrap="wrap">
          {it.status === 'todo' && it.owner === undefined && (
            <Button key={`${it.id}-cl`} label="Claim" plain dimColor onPress={() => a.claim(it.id)} />
          )}
          {it.status === 'todo' &&
            shared.chats
              .filter(c => c.id !== shared.me)
              .map(c => (
                <Button key={`${it.id}-as-${c.id}`} label={`→ ${c.id}`} plain dimColor onPress={() => a.assign(it.id, c.id)} />
              ))}
          {it.status === 'todo' && (it.owner === shared.me || it.assignedTo === shared.me) && (
            <Button key={`${it.id}-st`} label="Start" variant="primary" onPress={() => a.start(it.id)} />
          )}
          {it.status === 'doing' && <Button key={`${it.id}-dn`} label="→ Review" plain dimColor onPress={() => a.toReview(it.id)} />}
          {it.status === 'review' && <Button key={`${it.id}-ok`} label="Accept" variant="primary" onPress={() => a.accept(it.id)} />}
          {it.status === 'review' && <Button key={`${it.id}-rw`} label="Rework" plain dimColor onPress={() => a.rework(it.id)} />}
        </Box>
      )}
    </Box>
  )

  const segs = timelineSegments(items, d.now)

  return (
    <Box flexDirection="column" gap={1}>
      <Box columnGap={2} flexWrap="wrap">
        <Button
          key="v-plan"
          label={isShared ? "This chat's plan" : "● This chat's plan"}
          plain
          dimColor={isShared}
          variant={!isShared ? 'primary' : 'secondary'}
          onPress={a.viewPlan}
        />
        <Button
          key="v-shared"
          label={(isShared ? '● ' : '') + (shared.name !== null ? `Shared: ${shared.name}` : 'Shared board')}
          plain
          dimColor={!isShared}
          variant={isShared ? 'primary' : 'secondary'}
          onPress={a.viewShared}
        />
      </Box>

      {!isShared && (
        <Box flexDirection="column">
          {rule('Orchestrator', board !== null ? board.state : isOrch ? 'on' : 'off')}
          <Box flexDirection="column" paddingLeft={2}>
            {board === null ? (
              <Box flexDirection="column">
                <Text dimColor wrap="wrap">
                  {isOrch
                    ? 'On. Send your task and Claude will propose a plan here for you to approve.'
                    : 'Off. For a big task, turn it on: Claude plans, you approve, cheaper workers do the parts, Claude reviews.'}
                </Text>
                <Box>
                  <Button key="orch-toggle" label={isOrch ? 'orchestrate ●' : 'orchestrate ○'} plain dimColor={!isOrch} onPress={a.toggleOrch} />
                </Box>
              </Box>
            ) : (
              <Box flexDirection="column">
                <Text wrap="truncate">{clip(board.goal, Math.max(10, d.width - 4))}</Text>
                <Text>
                  <Text color={C.amber}>{m.on}</Text>
                  <Text dimColor>{m.off}</Text>
                  <Text dimColor>
                    {' '}
                    {doneCount}/{items.length} done
                  </Text>
                </Text>
                {/* the cost and tiering summary is no longer shown here (round 16); board.report is still kept */}
                <Box columnGap={1} flexWrap="wrap">
                  {board.state === 'proposed' && <Button key="ok" label="Approve and run" variant="primary" onPress={a.approve} />}
                  {board.state === 'proposed' && <Button key="no" label="Reject" plain dimColor onPress={a.reject} />}
                  {shared.name !== null && <Button key="pub" label="Publish to shared board" plain dimColor onPress={a.publish} />}
                  <Button key="end" label={board.state === 'done' ? 'Close' : 'End'} plain dimColor onPress={a.end} />
                </Box>
                {board.state === 'proposed' && (
                  <Text dimColor wrap="wrap">
                    Pick a tier per item (haiku cheapest, opus strongest, inline = Claude does it). Nothing runs until you approve.
                  </Text>
                )}
              </Box>
            )}
          </Box>
        </Box>
      )}

      {!isShared && (
        <Box flexDirection="column">
          {rule('Rules')}
          <Box flexDirection="column" paddingLeft={2}>
            {drawRow(kit, [
              { text: 'folder', width: 7, dim: true },
              { text: board?.workdir ?? 'Claude sets this when it proposes a plan' },
            ])}
            <Box columnGap={2} flexWrap="wrap">
              <Text dimColor>git</Text>
              {GIT_MODES.map(m => (
                <Button
                  key={`git-${m.id}`}
                  label={(d.rules.git === m.id ? '● ' : '○ ') + m.label}
                  plain
                  dimColor={d.rules.git !== m.id}
                  onPress={() => a.setGit(m.id)}
                />
              ))}
            </Box>
            {setOrder !== undefined && (
              <Box columnGap={2} flexWrap="wrap">
                <Button key="coding-order" label={`Coding: ${orderLabel}`} plain onPress={() => setOrder(nextCodingOrder(order))} />
              </Box>
            )}
            <Text dimColor>{GIT_NOTE[d.rules.git]}</Text>
            <Text dimColor>Workers stay in the folder and never run git write commands. Claude does git once, after review.</Text>
          </Box>
        </Box>
      )}

      {isShared && (
        <Box flexDirection="column">
          {rule('Chats', shared.name ?? '')}
          <Box flexDirection="column" paddingLeft={2}>
            {shared.chats.length === 0 && (
              <Text dimColor wrap="wrap">
                Just you so far. Open another chat and run /board join {shared.name}.
              </Text>
            )}
            {shared.chats.map(c => (
              <Text key={c.id} wrap="truncate">
                <Text color={c.busy ? C.amber : C.sage}>{c.busy ? '●' : '○'}</Text> {c.id}
                {c.id === shared.me ? ' (you)' : ''}
                <Text dimColor> · {c.label}</Text>
              </Text>
            ))}
            <Box columnGap={1} flexWrap="wrap">
              <Button key="pub2" label="Publish my plan" plain dimColor onPress={a.publish} />
              <Button key="leave" label="Leave" plain dimColor onPress={a.leave} />
            </Box>
            <Text dimColor wrap="wrap">
              Add a task: /board add &lt;title&gt;. Tasks from other chats wait for your Start.
            </Text>
          </Box>
        </Box>
      )}

      {items.length === 0 && (
        <Text dimColor>{isShared ? 'The shared board is empty.' : 'No items yet.'}</Text>
      )}
      {items.length > 0 &&
        STATUSES.map(s => {
          const here = items.filter(i => i.status === s)
          return (
            <Box key={`g-${s}`} flexDirection="column">
              <Text wrap="truncate">
                <Text color={statusColor(s)} dimColor={statusColor(s) === undefined}>
                  {STATUS_GLYPH[s]}
                </Text>{' '}
                <Text bold>{STATUS_LABEL[s]}</Text>
                <Text dimColor> {here.length}</Text>
              </Text>
              {here.length > 0 && (
                <Box flexDirection="column" paddingLeft={2}>
                  {here.map(card)}
                </Box>
              )}
            </Box>
          )
        })}

      {items.length > 0 && (
        <Box flexDirection="column">
          {rule('Timeline', fmtDuration(segs.spanMs))}
          <Box flexDirection="column" paddingLeft={2}>
            {segs.rows.map(s => (
              <Box key={`tl-${s.id}`} columnGap={1}>
                <Box width={1}>
                  <Text color={statusColor(s.status)} dimColor={s.status === 'todo'}>
                    {STATUS_GLYPH[s.status]}
                  </Text>
                </Box>
                <Box width={5} overflow="hidden">
                  <Text bold color={tierColor(s.tier)} wrap="truncate">
                    {s.id}
                  </Text>
                </Box>
                <Box width={18} overflow="hidden">
                  <Text dimColor wrap="truncate">
                    {s.title}
                  </Text>
                </Box>
                <Box flexGrow={1} overflow="hidden">
                  {s.pre > 0 ? <Box width={`${s.pre}%`} /> : null}
                  {s.queued > 0 ? (
                    <Box width={`${s.queued}%`} overflow="hidden">
                      <Text dimColor wrap="truncate">
                        {'╌'.repeat(160)}
                      </Text>
                    </Box>
                  ) : null}
                  {s.work > 0 ? (
                    <Box width={`${s.work}%`} overflow="hidden" backgroundColor={tierColor(s.tier)}>
                      <Text wrap="truncate">{' '.repeat(160)}</Text>
                    </Box>
                  ) : null}
                  {s.review > 0 ? (
                    <Box width={`${s.review}%`} overflow="hidden" backgroundColor={C.violet}>
                      <Text wrap="truncate">{' '.repeat(160)}</Text>
                    </Box>
                  ) : null}
                </Box>
              </Box>
            ))}
            <Text dimColor>
              ╌ queued <Text color={C.blue}>■</Text> working <Text color={C.violet}>■</Text> in review, scaled to the whole run
            </Text>
          </Box>
        </Box>
      )}
    </Box>
  )
}
