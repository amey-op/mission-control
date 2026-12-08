# Design: the Office view

The Office turns an orchestrated run into a small pixel-art workplace seen from slightly above. Each agent is a person; the plan is a whiteboard of sticky notes; hand-offs and rework are people walking between rooms, and doors open as they pass.

## Scope
- Pixel art only. Desktop only (the interactive `Svg` element does not exist in the terminal); the terminal keeps the existing tabs.
- **Portrait floor**: the work floor across the top, the head's office and the reviewer's room side by side below it, the break room beside them. The floor map is 480 px wide (`hooks/office/map.ts`).
- **One camera**: three-quarter top-down. Flat floors, each room's back wall drawn as a front-facing strip, furniture showing its top and front, people mostly front-facing. No isometric view, no zoom modes.
- **Four rooms, only rooms where something happens**:

| Room | Used when |
|---|---|
| Work floor (six desks in two rows of three, CRTs, whiteboard, progress terminal, coffee corner) | an item is dispatched, worked on, or idle; coffee after an accept |
| Head's office | management: the lead works or needs you; the manager presents a plan waiting for approval; an escalated worker is called in; a wall display shows cost, tokens, items done, minutes |
| Reviewer's room | checking: every hand-off goes to the reviewer's inbox, and the reviewer checks it |
| Break room | only work sent back: the worker reads the notes, the manager stands over them |

- **Six desks**: the work floor has room for six workers at once (`MAX_WORKERS` is the grid size). A seventh worker would take the visitor seat in the head's office, since no desk is left.
- **Doors**: each of the four doors has a closed leaf at rest and open-door art drawn over it by the scene. A door swings open just before a walker reaches it and closes shortly after they pass.
- **No settings screen**: role labels are always shown. Animation is always on.
- **Off switch**: `office.enabled: false` in `~/.claude/settings.json` removes the Office tab. See the README.
- Zero extra model calls. The only added tokens are a one-line role persona in each worker brief.

## Cast
Nine roles map to nine characters: head, manager, researcher, marketer, designer, builder, analyst, writer, reviewer. Sprites are 24 by 32 pixels, drawn for the camera angle (front view, with side and back views only where walking needs them): a 4-frame walk with four leg frames, a typing pose, a pointing pose, a carrying pose and an alert pose. Likeness comes from hair, silhouette, outfit and badge, not faces. Reference notes live in `theme/REFERENCES.md`; sampled colours in `theme/palette.ts`.

## How orchestrator events show up
| Event | In the Office |
|---|---|
| plan proposed | notes appear faded on the whiteboard, with Approve and Reject |
| dispatch | the manager points; the worker takes a note and walks to a desk |
| working | typing pose and a bubble for the tool in use |
| hand-off | the worker carries a folder to the reviewer's room |
| accepted | a stamp, driven by the real board; the note moves to Done; the progress bar rises |
| rework | the worker reads the notes in the break room, with the manager at break.watch until they leave |
| accepted (walk) | the worker has a coffee at the corner on the work floor, then goes back to the desk |
| escalated | the worker is called into the head's office (head.present) before leaving the item |
| needs you | the head raises a hand, driven by the real board |
| run complete | the terminal shows 100% and the cost summary |
| idle | people stay at their desks with a small idle loop |

The raised hand and the stamp come from the shared board's state, not from guesses about timing. Walks are continuous: a worker's route is planned from the desk, the doors and the rooms it crosses.

## How it is drawn
- Each scene is an interactive `Svg` of at most 131072 characters (the floor is two stacked frames, split under the work floor, so each has its own limit), drawn at a whole-number scale; the frame is given both a width and a height from the pane's size, since a frame missing either keeps the browser's small default. The scene tests enforce the limit.
- Animation is done by SMIL inside the markup (the sandboxed frame allows no script). Frames toggle `opacity`, not `visibility`.
- Text in a scene uses Silkscreen at its native 8 px (or 16). Display fonts are for large titles only.
- The pane never redraws to animate. A redraw reloads the picture's frame and restarts its animations, which shows as flicker, so the Office draws only at each real change. The walks, the doors and people sitting down at the end of their walk are animation inside that picture (`animate` and `animateTransform` only; the app's frame did not show `set`).
- Clicks cannot attach to parts of an `Svg`. Selection uses a roster of real buttons next to the picture (`hooks/office/hotspots.tsx`; the invisible-overlay variant is not feasible because the plugin cannot learn the drawn size).
- Who is on the floor comes from `hooks/office/people.ts`, derived from plan items and running subagents.
- **Play demo** replaces the live floor with a scripted 60-second run (`hooks/office/demo.ts`) without touching the real board.

## Later additions
- **Codex tier.** `codex` is a tier in `hooks/board.ts`. Its worker only runs `scripts/codex.js run`, which calls the Codex CLI in a sandboxed work folder. At 90% usage in either window, or on failure, the script exits 2 and `codexFallback` makes the lead re-dispatch the item on sonnet.
- **Office app.** `office-app/` shows the same state in a browser. The plugin writes `state*.json` and `index.json` to `~/.claude/boards/office` and reads commands from `inbox/`. `scripts/serve-office.js` (port 8769) serves it read-only with live data. `office-app/desktop-app.html` loads the app from disk inside the desktop app. `office-app/scene.js` is built from `hooks/office/browser.ts` by `scripts/build-scene.js`, so the browser draws the same floor as the pane.
- **Run flow and critic.** `/mc-ship` runs scout, pick, plan, build, review and checks (see the README). The critic marks defects `[blocking]` or `[minor]`; a score of 8+ with none blocking is accepted, otherwise one rework and a fresh score.
- **Codex runner.** `scripts/codex.js` has `paths`, `run [--detach]` and `wait`; its files are in the temp folder.
- **Office app screens.** Floor, Run, Inbox, People and Ledger, a chat picker by goal, past runs from all chats, hand-offs in the CRT panel, activity bubbles and idle life.
- **Persistence.** `hooks/persist.ts` stores the board, the ship run and the Orchestrate flag per chat under `board:<id>`, `ship:<id>` and `orchestrate:<id>`, and restores them at start only into empty cells.

## Work breakdown
The build was split into small items with dependencies, run by the orchestrator in waves of at most four workers, with human gates between art and motion steps. Status:

| Item | What | State |
|---|---|---|
| S2 | Spike: pixel room as interactive SVG | done (GO) |
| S3 | Spike: roster versus overlay for clicks | done (roster) |
| T1 | Reference board | done |
| T2 | Palette | done |
| D1 | Role on plan items | done |
| D2 | People registry | done |
| D3 | Transcript reader | done |
| C1 | Camera mock | done; angle approved |
| T3 | Font baker and pixel text (Silkscreen for small text) | done |
| T4 | Sprite engine and the nine characters | done |
| T5 | Furniture and props for the four rooms | done |
| T6 | SVG size-budget script | done |
| L1, L2 | Floor map and scene renderer | done; redone in portrait (P1, P2) |
| N1, N2 | Animation engine, tool bubbles and the carried folder | done |
| W1, W2 | Whiteboard and the five-bin progress terminal | done |
| I1 to I3 | Selection roster, CRT conversation panel, Approve and Reject | done |
| D4, X1 | Scripted demo run and the Office tab (first desktop tab, kill switch, fallback) | done |
| P1 to P4 | Portrait floor, fixed cast with real hand-off and rework walks, continuous walks with four leg frames | done |
| Q1 | Six desks instead of nine on the work floor | done |
| Q2 | Doors that open and close as people come and go | done |
| Q3 | Raised hand and stamp driven by the real board | done |
| H1 | Performance with six people and twelve notes (the reduced-motion path was dropped; it cost too much size) | done |
| H2 | Desktop mount tests (empty board and a real proposed board), visual checks, full test run | done |
| X3 | Final README, design and decision docs, how to switch the Office off | done |
| H3 | Acceptance by the maintainer | pending |

Human gates (all passed): camera angle, art sheets and fonts, the empty floor, and the scripted run. The last gate is acceptance (H3).

## Risks
- A redraw reloads the picture's frame and restarts its animations, which shows as flicker. The Office therefore draws only at each change (see above).
- The 131072-character limit per scene; the scene tests enforce it (`scripts/svgbudget.js` gives a rough breakdown).
- Art volume was the main time risk; nine characters with every frame is done.
- The look is a generic retro office theme. Keep it in `theme/` so it can be swapped.
