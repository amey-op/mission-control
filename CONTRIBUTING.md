# Contributing

## Workflow
- Work on a branch, open a pull request against `main`, merge when the checks pass. Never commit straight to `main`. Keep branches after merging; do not delete them.
- One topic per pull request, with a description that names the files and the check results.
- Run all three checks inside the repository before merging:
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

## Pixel and SVG rules
- A `Box` width written as a percentage must be a whole number, or the engine discards the whole pane.
- One `Svg` is at most 131072 characters. Use whole-number coordinates and `shape-rendering="crispEdges"`.
- Do not give `Svg` a width or height; draw at a whole-number scale and let the engine fit it to the pane.
- In animations, toggle frames with `opacity`, not `visibility` (a child's `visibility` overrides a hidden parent).
- Clicks cannot attach to parts of an `Svg`; use real `Button`s next to it.

## Layout of the Office work
The plan, with items, tiers and gates, is in [docs/DESIGN.md](docs/DESIGN.md); the reasons behind choices are in [docs/DECISIONS.md](docs/DECISIONS.md).
