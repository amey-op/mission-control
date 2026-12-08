# Decisions

Short records of why things are the way they are, newest last.

- **Orchestrator is opt-in.** An advisor suggests it for large, parallel, tool-heavy work; otherwise the chat runs normally. A ledger measures cost and time so the claim can be checked.
- **`dispatch` returns at once.** The plugin wakes the model with all hand-offs when no worker is running, which avoids long blocking inside a tool hook.
- **Workers are hidden from the model.** It must go through `dispatch`; worker prompts omit project memory files to save tokens; the orchestrator's own tools are deferred so they cost nothing when it is off.
- **Shared board = one JSON file per event, replayed.** There is no append API; a human click is needed to start any item that came from another chat.
- **Whole-number percentage widths.** The engine refuses the whole pane if a `Box` width is fractional, so timeline widths are computed from rounded positions.
- **Per-item git.** Workers share one working tree and never run git. After review the lead puts only an item's files on its own branch, opens a pull request and merges it once the checks pass (git rule `items`).
- **No AI attribution.** Worker and reviewer prompts, the briefs and the lead's protocol forbid co-author trailers and "generated with" footers.
- **The Office is a new desktop tab inside the existing pane**, with a kill switch (`office.enabled: false`) and a fallback to the classic Board tab. Built in X1.
- **One camera, four rooms.** Only rooms where an orchestrator event sends people are built; showpiece rooms, party extras, a settings screen and per-item "tempers" were cut to keep the scope finishable.
- **Clicks go through real buttons.** An `Svg` cannot receive presses on its parts and the drawn size is unknown to the plugin, so overlays drift; a roster of buttons is the click path.
- **The engine sizes pictures.** `Svg` gets no width or height; markup is drawn at a whole-number scale (4x) and fitted to the pane. Guessing pixel sizes from the column count came out far too small in the real pane.
- **Opacity for animation frames.** In SMIL a child's `visibility` overrides a hidden parent, so frames toggle `opacity`. Walking legs leaked under desks before this.
- **Theme in one folder.** The show-specific look is kept in `theme/` so it can be removed or replaced.
- **Portrait floor.** The floor was first drawn wide and was redone in portrait (P1, P2); the floor map is 480 px wide.
- **Six desks, not nine.** The work floor is two rows of three (commit 238b462 cut it from nine).
- **Doors open only for walkers.** A door opens just before a walker reaches it and closes shortly after they leave.
- **Board-driven cues.** The raised hand and the stamp come from the real shared board state (commit 4a3765b), so they show what the board records.
- **Silkscreen for small text.** Print fonts baked 1-bit at 7 to 9 px smear in a scene. Silkscreen at its native 8 px (or 16) stays legible; display fonts are kept for large titles.
- **Redraw only on change.** A redraw reloads the picture's frame and restarts its animations, which shows as flicker. The Office draws only at a real change (a worker starts, hands off, finishes). Everything that follows is already in the picture as animation: the walks, the doors opening, and people sitting down at the end of their walk. Animation uses `animate` and `animateTransform` only; the app's frame did not show `set`.
- **Scene size is checked by the tests.** Each scene must stay within 131072 characters; the scene tests assert it with six walkers, and props placed more than once are drawn once in `<defs>`. `scripts/svgbudget.js` only prints a rough breakdown on a stand-in layout.
- **No reduced-motion copies.** SMIL cannot be paused by CSS, so a reduced-motion path meant drawing every animated person twice; that cost up to 12 KB and pushed the scene over its size limit, which made walks lose frames. It was removed.
- **The whiteboard and the terminal have their own tab.** The floor then gets the whole pane (it was shrunk to share the width and height). A short Approve and Reject strip stays on the Office tab.
- **The floor is two stacked frames.** One picture could not hold four leg frames for everyone walking at once, so the floor is split at the seam under the work floor and each frame has its own size limit. A walker who crosses the seam is in both.
- **Walks are never cut short.** The Office redraws at each change, not while people walk, so a walk is drawn whole and runs inside the frame.
- **People appear seated at the end of their walk** (behind the desk, in front of the chair back) instead of staying on the walking layer, which is drawn over the furniture. Workers take their note beside the manager, not on him.
- **Demo instead of a settings screen.** A scripted 60-second run ("Play demo") shows the whole life of a plan on demand, without a board or a model. Animation is otherwise always on.
- **`/mc-ship` next to `/ship`.** Claude Code's built-in `/ship` can take the name first, so the same prompt is also published as `/mc-ship`.
- **One scout, and you pick.** A single scout gives three directions and the run waits for your choice, in the chat or the Office app's Run tab. Defaulting to direction 1 hid the choice.
- **Plan estimate includes the lead.** In a measured run the lead chat was about 80% of the cost (about $7.81 of $9.51; the workers were $1.45). The estimate now adds a base and a per-item share to the workers' cost, so the auto-approve limit compares against what a run really costs. A plan for a folder outside the chat's folder is never auto-approved.
- **Auto-accept at 8 or more with no blocking defect.** The critic marks defects `[blocking]` or `[minor]`. A score of 8+ with no blocking defect is accepted without the lead reading it again, which removes most lead wake-ups, the main cost. Anything else gets one automatic rework and a fresh score; only after that does the lead decide. Minor defects alone never stop an accept; a high score with a blocking defect does.
- **Visible work needs width evidence.** Workers report `scrollWidth` against `innerWidth` and what they saw at 390 px and 1280 px, or the check counts as unchecked.
- **Codex runs detached.** `run --detach` returns at once and `wait` polls a status file, so a long Codex task does not sit inside one tool call. Brief and status files go in the temp folder. At 90% usage in either window the item falls back to sonnet.
- **Build on codex, polish on sonnet.** Codex does the raw coding; a sonnet polish item follows, because Codex cannot load design skills.
