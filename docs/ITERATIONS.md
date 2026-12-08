# Iterations

Mission Control was built in numbered steps. Each step is tagged, so you can check out the repository as it was at that point and see what it did then. Dates are when the step merged.

| Tag | Date | PR | What it added | Check it out |
|---|---|---|---|---|
| `office-build` | 2026-11-28 | #72 | Pixel-art Office: sprites, rooms, cast, pane Office (PRs 1-72) | `git checkout office-build` |
| `wave-0` | 2026-12-05 | #77 | Role agents, /ship command, critic, scout, usage log basics | `git checkout wave-0` |
| `budget` | 2026-12-05 | #81 | /budget, Usage tab, parked tasks | `git checkout budget` |
| `wave-1` | 2026-12-05 | #86 | Scout gives 3 directions, critic reviews visible work, ship_checks, estimates | `git checkout wave-1` |
| `g1-fixes` | 2026-12-05 | #88 | Roles register per chat, budget baseline, clearer messages | `git checkout g1-fixes` |
| `wave-2` | 2026-12-05 | #95 | Office app, file bridge, per-chat state | `git checkout wave-2` |
| `round-1` | 2026-12-05 | #101 | Pane Office as fallback, register.tsx split, memos, estimate vs actual | `git checkout round-1` |
| `round-2` | 2026-12-05 | #102 | Scout directions in the app, desktop bridge | `git checkout round-2` |
| `round-2b` | 2026-12-05 | #103 | Breaker v2, shared-board compaction, Office app polish | `git checkout round-2b` |
| `round-3` | 2026-12-05 | #104 | App buttons, per-chat inbox, breaker tier-down, live view | `git checkout round-3` |
| `g3-fixes` | 2026-12-06 | #105 | ship_start, desktop app loader | `git checkout g3-fixes` |
| `round-4` | 2026-12-06 | #106 | Board and runs survive restarts; Codex worker tier | `git checkout round-4` |
| `round-5` | 2026-12-06 | #107 | Codex usage, codex fallback to sonnet | `git checkout round-5` |
| `office-scene` | 2026-12-06 | #108 | App floor draws the pixel-art office | `git checkout office-scene` |
| `round-6` | 2026-12-06 | #109 | Walks, Orchestrate persists, app buttons per chat | `git checkout round-6` |
| `round-7` | 2026-12-06 | #110 | /mc-ship, pick in app, People tab, run Ledger | `git checkout round-7` |
| `round-8` | 2026-12-07 | #111 | Directions in Run tab, estimate counts the lead, one scout | `git checkout round-8` |
| `round-9` | 2026-12-07 | #112 | Run tab waits for pick, Ledger across chats, critic re-checks | `git checkout round-9` |
| `round-10` | 2026-12-07 | #113 | Hand-offs per person, activity bubbles, idle life | `git checkout round-10` |
| `round-11` | 2026-12-07 | #114 | Runner waits for Codex, auto-critic and auto-accept | `git checkout round-11` |
| `round-12` | 2026-12-08 | #115 | Blocking defects stop auto-accept; Codex files in temp | `git checkout round-12` |
| `round-13` | 2026-12-08 | #116 | Docs through round 12; /mc-budget | `git checkout round-13` |
| `round-14` | 2026-12-08 | #117 | Office/Whiteboard out of the side pane | `git checkout round-14` |
| `round-15` | 2026-12-08 | #118 | Clearer Ledger and Usage | `git checkout round-15` |
| `round-16` | 2026-12-08 | #119 | No run cost summary on the Board | `git checkout round-16` |
| `round-17` | 2026-12-08 | #120 | Fewer, shorter lead wakes in /mc-ship | `git checkout round-17` |

Every merged pull request is also tagged `pr-<number>`, when its merge commit is in the history. For example, `git checkout pr-120` shows the repository as it was when pull request 120 merged.

To return to the latest version, run `git checkout main`.
