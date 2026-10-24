# Mission Control UI style (read before writing a draw module)

Mod folder: the root of this repository (use forward slashes in Bash)
Contract: hooks/ui/contract.ts (Kit, *Data, *Acts). Theme helpers: hooks/theme.ts. Pure helpers: hooks/lib.ts, hooks/board.ts.
Your module exports ONE function: draw<Name>(kit: Kit, d: <Name>Data, a: <Name>Acts): Drawn.
It is pure: no `$`, no state, no side effects, no async. JSX compiles against the global `h`. Import types from '../../types',
theme from '../theme', helpers from '../lib' and '../board'. `const { Box, Text, Button } = kit`.

## Look: restrained, console-like, quiet
- Colours ONLY from `C` and `tierColor()` in theme.ts (amber accent, sage, blue, violet, red). No other colours, no backgroundColor,
  no inverse chips. Secondary text uses dimColor.
- No emoji or pictographic symbols. Allowed glyphs: ◆ ● ○ ✓ ▸ ↳ ━ ╌ ─ · … and block bars ░ ▓ █.
- Sections are a rule line, not a box: ruleParts(title, d.width, right) rendered as one <Text> of four parts:
  lead (dimColor), title (bold, color C.amber), fill (dimColor), right (plain). Section content is indented with paddingLeft={2}.
  Sections are separated by gap={1} in a column Box. Do NOT wrap sections in bordered boxes.
- The only bordered thing is a card (board items): Box borderStyle="single" borderColor={tierColor(...)} borderDimColor paddingX={1}.
- Primary action: <Button variant="primary" ...> (bracketed). Secondary actions: <Button plain dimColor ...>. Toggles show state
  with a glyph in the label: "orchestrate ●" on, "orchestrate ○" off (dimColor when off).
- Status glyphs and colours: STATUS_GLYPH / statusColor from theme.ts. Tier names are drawn as coloured text (tierColor), never as chips.
- Tables: one <Text> per row built with pad()/padLeft(); numbers right-aligned and dim; titles clipped with clip().
  Any line that can be long gets wrap="truncate".
- Progress: meter(done, total) gives {on, off}; draw on in C.amber (or tier colour) and off dim.
- Copy: terse, sentence case, no exclamation marks, no filler. Empty states are one dim line.

## Behaviour
- Keep EVERY button key and behaviour from the existing code that the task names; tests press them by key.
- Buttons call acts: onPress={a.something} or onPress={() => a.pin(name)}.
- Do not import from '../register'. Do not edit files other than your own.

## Check
cd <mod folder> && npx -y -p typescript tsc -p . --noEmit
Other modules are being written in parallel and register.tsx is not wired yet, so ignore errors that are not in your file.
Finish with the HANDOFF block your brief asks for.
