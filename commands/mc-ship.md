---
description: "Same as /ship, under a name the built-in /ship cannot take. One shot: a scout gives three directions, you pick, a plan, workers build, a critic reviews visible work, checks, then a report"
argument-hint: "[$limit] <goal> | stop"
---
Mission Control /ship run. Arguments: $ARGUMENTS

If the arguments are only the word "stop", reply in one line that the /ship run was dropped and do nothing else.

Otherwise, first load mcp__mission-control__ship_start with ToolSearch and call it with args set to the arguments exactly as given (it records the run and turns Orchestrate on if that has not happened yet). Then the goal is the arguments without a leading "$<number>" (that number is the auto-approve limit, which Mission Control already recorded). Keep every lead turn short. Use hand-off evidence and check output. Skip recaps, restating the plan, and re-reading files you already read.

Step 1, scout. Start ONE agent with the Agent tool and wait for it: subagent_type "mission-control:scout", description "scout": give it the goal and the target folder. It answers with exactly three DIRECTION blocks (name, concept, palette, type, layout, avoid) and a FILES block (files likely to be touched, and the main risks). If the goal is not visual it gives three approaches. Start no other agent for this step.
If ship_start said the run already started, do not start the scout again: carry on from where the run is.
Then show the user the three directions in a short numbered list and say they can pick one in the Office app (Run tab) or reply with its number. End your turn there and wait. Do not pick for them, do not default to direction 1 and do not use AskUserQuestion. Go on to step 2 only when a message says which direction was picked (from the user or from the Office app).

Step 2, plan from what they found. Call mcp__mission-control__propose_plan with a goal and items. Use few, larger, independent items with exact files so they do not clash, each with a size S, M or L. Save tokens on scouts, checks and reviews (haiku), never on the builder of visible work.
- The build item does the raw coding on tier codex when the Codex usage check ship_start named reports "ok":true (else sonnet, opus for hard creative work). Its goal carries the chosen direction verbatim (palette, type, layout), the exact files and how to open the result, since Codex cannot load design skills.
- Add one polish item that depends on the build: same files, sonnet, size S. Its goal names the design skill to load with the Skill tool first, carries the chosen direction verbatim, fixes what the screenshot review found and raises the craft (spacing, type scale, motion, empty and mobile states).
- Non-visual goals: raw coding on codex when its usage is ok, else the cheapest tier that fits (haiku for reading and mechanical edits, sonnet for normal work, opus only for hard debugging).
Then stop: Mission Control approves the plan by itself when the estimate is under the limit (the limit given with the command, else the project's shipLimitUsd, whose default is SHIP_LIMIT_USD in hooks/board.ts), otherwise the user approves it.

Step 3, review hand-offs. Mission Control runs the critic for visible items, accepts scores of 8 or higher by itself and starts the next runnable item by itself. It wakes you once when the last item is accepted (scores and top defects per item), or earlier only for a score below 8 after rework, a failed critic or a dispatch it could not make. Do not re-read files or re-run checks the critic already ran. You plan, wait, run ship_checks, report. A lower score sends the defects back for one automatic rework, followed by a fresh score. If the final score is still below 8, decide whether to accept the item or fix it inline. Start a critic manually only if Mission Control reports that the automatic review failed.

For non-visual hand-offs, use the reported changes and check output to decide the verdict. For visible hand-offs, count the worker's visual check as unchecked unless it reports scrollWidth, innerWidth and what the worker saw at both 390 px and 1280 px. Dispatch any unblocked items in one call and wait.

Step 4, finish. Run the project's checks once on the merged result, then call mcp__mission-control__ship_checks with ok and a one-line summary (load it with ToolSearch first). Then give the report Mission Control hands you, plus the latest critic score for each visible item.
