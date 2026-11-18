---
description: "One shot: haiku scouts research, a plan, workers build, each hand-off is reviewed, then a report"
argument-hint: "[$limit] <goal> | stop"
---
Mission Control /ship run. Arguments: $ARGUMENTS

If the arguments are only the word "stop", reply in one line that the /ship run was dropped and do nothing else.

Otherwise the goal is the arguments without a leading "$<number>" (that number is the auto-approve limit, which Mission Control already recorded). Keep tokens low throughout: short messages, no re-reading of files you already read.

Step 1, research cheaply. In ONE message, start these three agents in parallel with the Agent tool (subagent_type "Explore", model "haiku") and wait for all three answers. Give each the goal and its task, and tell each: "Answer in 150 words or fewer. Read only, change nothing."
1. description "scout-options": list the 2-3 realistic ways to do this in this project and which fits best.
2. description "scout-risks": name the main risks, edge cases and things that could break.
3. description "scout-files": list the files and folders likely to be touched, one line each on why.

Step 2, plan from what they found. Call mcp__mission-control__propose_plan with a goal and items. Use few, larger, independent items with exact files so they do not clash. Pick the cheapest tier that fits each (haiku for reading and mechanical edits, sonnet for normal work, opus only for hard design or debugging), and a size S, M or L. Then stop: Mission Control approves it by itself when the estimate is under the limit, otherwise the user approves it. After that, follow Mission Control's messages (dispatch, review each hand-off as it arrives, and give the final report it hands you).
