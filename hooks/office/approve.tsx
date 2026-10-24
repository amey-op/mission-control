import type { Elements } from 'claude-code'

// Approve and Reject under the whiteboard. Pure draw module: no `$`, the kit and the data are passed in. The acts are the same
// approvePlan and rejectPlan the Board tab uses. Hidden unless the plan is proposed.

export type ApproveKit = Pick<Elements['desktop'], 'Box' | 'Text' | 'Button'>

export type ApproveData = {
  /** the board state, or null when there is no board */
  state: 'proposed' | 'approved' | 'rejected' | string | null
  goal: string
  itemCount: number
}

export type ApproveActions = {
  approve: () => void
  reject: () => void
}

/** the one-line summary shown beside the buttons */
export function approveSummary(d: ApproveData): string {
  const n = d.itemCount
  return `${d.goal} (${n} ${n === 1 ? 'item' : 'items'})`
}

/** Approve and Reject Buttons with the plan goal and item count; null when no plan is proposed. */
export function drawApprove(kit: ApproveKit, d: ApproveData, a: ApproveActions): JSX.Element | null {
  if (d.state !== 'proposed') return null
  const { Box, Text, Button } = kit
  return (
    <Box flexDirection="column" key="office-approve">
      <Text key="approve-goal">{approveSummary(d)}</Text>
      <Box flexDirection="row" gap={2} key="approve-row">
        <Button key="approve-yes" label="Approve" onPress={() => a.approve()} />
        <Button key="approve-no" label="Reject" onPress={() => a.reject()} />
      </Box>
    </Box>
  )
}
