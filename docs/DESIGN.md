# Design: the Office view

The Office turns an orchestrated run into a small pixel-art workplace seen from slightly above, in the style of a classic top-down office floor. Each agent is a person; the plan is a whiteboard of sticky notes; hand-offs and rework are people walking between rooms.

## Scope
- Pixel art only. Desktop only (the interactive `Svg` element does not exist in the terminal); the terminal keeps the existing tabs.
- **One camera**: three-quarter top-down. Flat floors, each room's back wall drawn as a front-facing strip, furniture showing its top and front, people mostly front-facing. No isometric view, no zoom modes.
- **Four rooms, only rooms where something happens**:

| Room | Used when |
|---|---|
| Work floor (cubicles, CRTs, whiteboard, progress terminal) | an item is dispatched, worked on, or idle |
| Head's office | the lead (your main chat) works, or needs you |
| Reviewer's room | an item is handed off for review |
| Break room | an item goes back for rework; the review notes are shown there |

- No settings screen: animation is always on and character names are always shown.
- Zero extra model calls. The only added tokens are a one-line role persona in each worker brief.

## Cast
Nine roles map to nine characters: head, manager, researcher, marketer, designer, builder, analyst, writer, reviewer. Sprites are 24 by 32 pixels, drawn for the camera angle (front view, with side and back views only where walking needs them): a 4-frame walk, a typing pose, a pointing pose, a carrying pose and an alert pose. Likeness comes from hair, silhouette, outfit and badge, not faces. Reference notes live in `theme/REFERENCES.md`; sampled colours in `theme/palette.ts`.

## How orchestrator events show up
| Event | In the Office |
|---|---|
| plan proposed | notes appear faded on the whiteboard, with Approve and Reject |
| dispatch | the manager points; the worker takes a note and walks to a desk |
| working | typing pose and a bubble for the tool in use |
| hand-off | the worker carries a folder to the reviewer's room |
| accepted | a stamp; the note moves to Done; the progress bar rises |
| rework | the worker goes to the break room |
| needs you | the head raises a hand |
| run complete | the terminal shows 100% and the cost summary |
| idle | people stay at their desks with a small idle loop |

## How it is drawn
- Each scene is one interactive `Svg` of at most 131072 characters, with animation done by SMIL inside the markup (the sandboxed frame allows no script). The pane never redraws to animate; a redraw passes the current loop clock so animations resume rather than restart.
- Clicks cannot attach to parts of an `Svg`. Selection uses a roster of real buttons next to the picture (`hooks/office/hotspots.tsx`; the invisible-overlay variant is only partly feasible because the plugin cannot learn the drawn size).
- Who is on the floor comes from `hooks/office/people.ts`, derived from plan items and running subagents.

## Work breakdown
The build is split into small items with dependencies, run by the orchestrator in waves of at most four workers, with human gates between art and motion steps. Status:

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
| P1 to P4 | Portrait floor, fixed cast with real hand-off and rework walks, continuous walks with four leg frames | done (P4 awaiting merge) |
| Q1 | Six desks instead of nine on the work floor | next |
| Q2 | Doors that open and close as people come and go | next |
| Q3 | Raised hand and stamp driven by the real board | next |
| H1 | Performance with six people and twelve notes; reduced-motion path | after Q1 to Q3 |
| H2 | Desktop mount tests, visual checks, full test run | after H1 |
| X3 | Final README, design and decision docs, how to switch the Office off | after H2 |
| H3 | Acceptance by the maintainer | last |

Human gates (all passed so far): camera angle, art sheets and fonts, the empty floor, and the scripted run. The last gate is acceptance (H3).

## Risks
- A redraw reloads the picture's frame and restarts its animations, which shows as flicker. The Office therefore draws only at each change and once when its walks end.
- The 131072-character limit per scene.
- Art volume: nine characters with every frame was the main time risk (done).
- The theme copies a TV show's look; see the README note and keep it in `theme/`.
