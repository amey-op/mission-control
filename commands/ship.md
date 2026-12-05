---
description: "One shot: haiku scouts research, a plan, workers build, each hand-off is reviewed, then a report"
argument-hint: "[$limit] <goal> | stop"
---
Mission Control /ship run. Arguments: $ARGUMENTS

If the arguments are only the word "stop", reply in one line that the /ship run was dropped and do nothing else.

Otherwise the goal is the arguments without a leading "$<number>" (that number is the auto-approve limit, which Mission Control already recorded). Keep messages short and do not re-read files you already read.

Step 1, scout cheaply. In ONE message, start these three agents in parallel with the Agent tool (subagent_type "Explore", model "haiku") and wait for all three answers. Give each the goal and its task, and tell each: "Answer in 150 words or fewer. Read only, change nothing."
1. description "scout-direction": if people will look at the result (site, UI, page, graphic), propose a concept, a look (palette, type pairing with real font names, layout idea) and 2-3 bold signature ideas, and name the installed design skill that fits: frontend-design-deslop for apps and UI, awwwards for showcase sites. If the goal is not visual, list 2-3 approaches and the best fit.
2. description "scout-risks": name the main risks, edge cases and things that could break.
3. description "scout-files": list the files and folders likely to be touched, one line each on why.

Step 2, plan from what they found. Call mcp__mission-control__propose_plan with a goal and items. Use few, larger, independent items with exact files so they do not clash, each with a size S, M or L. Save tokens on scouts, checks and reviews (haiku), never on the builder of visible work.
- A visible build item is sonnet at least, opus for hard creative or design work. Its goal names the design skill to load with the Skill tool first and carries the direction scout's concept verbatim.
- Add one polish item that depends on the build: same files, sonnet, size S. It fixes what the screenshot review found and raises the craft (spacing, type scale, motion, empty and mobile states).
- Non-visual goals keep the cheapest tier that fits (haiku for reading and mechanical edits, sonnet for normal work, opus only for hard debugging).
Then stop: Mission Control approves the plan by itself when the estimate is under the limit (the limit given with the command, else the project's shipLimitUsd, whose default is SHIP_LIMIT_USD in hooks/board.ts), otherwise the user approves it.

Step 3, review each hand-off as Mission Control sends it. For visible work, before accepting a build or polish hand-off, open the result in the built-in browser, take one screenshot at desktop width and one at 375px, and score it 1-10 against the goal and the direction. Below 8 means rework with concrete notes (at most REWORK_CAP rework per item; the cap is defined once, in hooks/board.ts). Console errors also mean rework. Non-visual work is reviewed by evidence: what changed, and the check that was run.

Step 4, finish. Give the report Mission Control hands you, plus the screenshots' verdict for visible work.
