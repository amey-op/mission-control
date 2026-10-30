# Contributing

## Workflow
- Work on a branch, open a pull request against `main`, merge when the checks pass. Never commit straight to `main`. Keep branches after merging; do not delete them.
- One topic per pull request, with a description that names the files and the check results.
- Run all four checks inside the repository before merging:
  - `claude plugin test .`
  - `claude plugin validate .`
  - `npx -y -p typescript tsc -p . --noEmit --noUnusedLocals`
- **No AI attribution anywhere**: no `Co-Authored-By` trailer, no "Generated with" footer, no credit line naming an AI, in code, docs, commits or pull requests. The orchestrator's worker and reviewer prompts say the same, so agents it launches follow it too.

## Code conventions
- TypeScript and TSX, no build step. `hooks/register.tsx` is the entry; keep pure logic in `hooks/board.ts` and `hooks/lib.ts`, drawing in `hooks/ui/`, new Office code in `hooks/office/`.
- `$` may only be passed to top-level `function` declarations in `register.tsx`; the validator rejects it otherwise.
- Mod state lives in `$.state` atoms declared in `types/index.d.ts`, never in module variables (reloads would lose them).
- The pane and band are drawn only with elements from `$.ui.resolve(e)`.
- Draw modules are pure: the kit and data are passed in, nothing is read from state.
- Office settings are read through `$.settings.read`, inside a try block that falls back to the default (Office on).

## Pixel and SVG rules
- A `Box` width written as a percentage must be a whole number, or the engine discards the whole pane.
- One `Svg` is at most 131072 characters. Use whole-number coordinates and `shape-rendering="crispEdges"`. Props placed more than once are drawn once in `<defs>` and reused. The scene tests enforce the limit with six walkers; `node scripts/svgbudget.js` gives a rough per-part breakdown (stand-in layout) when you need to see what is big.
- Do not give `Svg` a width or height; draw at a whole-number scale (the Office draws at 4x) and let the engine fit it to the pane. Guessing pixel sizes from the column count came out far too small.
- Redraw only when something changes. A redraw reloads the picture's frame and restarts its animations, which shows as flicker. Animation runs inside the markup (SMIL), so the pane does not need to redraw to animate. When a redraw is unavoidable, pass the current loop clock so animations resume rather than restart.
- In animations, toggle frames with `opacity`, not `visibility` (a child's `visibility` overrides a hidden parent, so legs showed under desks).
- Small in-scene text uses Silkscreen at its native 8 px (or 16). Print fonts baked 1-bit at 7 to 9 px smear. Display fonts are for large titles only. Text colour must contrast with the wall behind it.
- Clicks cannot attach to parts of an `Svg`; use real `Button`s next to it.
- The floor is two stacked `Svg` frames (`floorFrames` in `hooks/office/scene.ts`), each with its own size limit; a walker who crosses the seam is drawn in both. Redraw only when something changes: a redraw reloads the frame and restarts every animation, which shows as flicker.

## Tests
- Pure Office logic has unit tests beside it (`*.test.ts`), including the floor map, doors, people, the demo and the animation timing.
- `hooks/office/office.test.ts` mounts the Office on an empty board and on a real proposed board. Run the full test set after changing the Office.

## Layout of the Office work
The plan, with items, tiers and gates, is in [docs/DESIGN.md](docs/DESIGN.md); the reasons behind choices are in [docs/DECISIONS.md](docs/DECISIONS.md).
