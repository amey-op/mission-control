# Decisions

Short records of why things are the way they are, newest last.

- **Orchestrator is opt-in.** An advisor suggests it for large, parallel, tool-heavy work; otherwise the chat runs normally. A ledger measures cost and time so the claim can be checked.
- **`dispatch` returns at once.** The plugin wakes the model with all hand-offs when no worker is running, which avoids long blocking inside a tool hook.
- **Workers are hidden from the model.** It must go through `dispatch`; worker prompts omit project memory files to save tokens; the orchestrator's own tools are deferred so they cost nothing when it is off.
- **Shared board = one JSON file per event, replayed.** There is no append API; a human click is needed to start any item that came from another chat.
- **Whole-number percentage widths.** The engine refuses the whole pane if a `Box` width is fractional, so timeline widths are computed from rounded positions.
- **Per-item git.** Workers share one working tree and never run git. After review the lead puts only an item's files on its own branch, opens a pull request and merges it once the checks pass (git rule `items`).
- **No AI attribution.** Worker and reviewer prompts, the briefs and the lead's protocol forbid co-author trailers and "generated with" footers.
- **The Office is a new desktop tab inside the existing pane**, with a kill switch and a fallback to the classic Board tab (planned in X1).
- **One camera, four rooms.** Only rooms where an orchestrator event sends people are built; showpiece rooms, party extras, a settings screen and per-item "tempers" were cut to keep the scope finishable.
- **Clicks go through real buttons.** An `Svg` cannot receive presses on its parts and the drawn size is unknown to the plugin, so overlays drift; a roster of buttons is the click path.
- **The engine sizes pictures.** `Svg` gets no width or height; markup is drawn at a whole-number scale and fitted to the pane.
- **Opacity for animation frames.** In SMIL a child's `visibility` overrides a hidden parent, so frames toggle `opacity`.
- **Theme in one folder.** The show-specific look is kept in `theme/` so it can be removed or replaced.
