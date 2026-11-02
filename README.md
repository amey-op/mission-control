# Mission Control: Office

A [Claude Code](https://claude.com/claude-code) plugin that adds a live control surface to a session, and a pixel-art **Office** view where each agent is a character who sits at a desk, walks between rooms and hands work to a reviewer.

> **Status: the Office is built** (wave 8: six desks, doors, a board-driven raised hand and stamp, mount tests). The last step is the maintainer's acceptance. See [docs/DESIGN.md](docs/DESIGN.md) for the plan and [docs/DECISIONS.md](docs/DECISIONS.md) for the reasons behind it.

## What it does

| Part | What you get |
|---|---|
| **Band** | A row above the prompt: status, running agents, plan advice, pinned skills, toggles. |
| **Pane** | Tabs for Work (plan, subagents, browser activity), Board, Skills and Ledger. |
| **Orchestrator** (opt-in) | The model proposes a plan, you edit and approve it, then cheap-to-expensive workers (haiku, sonnet, opus) run in parallel and hand work back for review. Roles can be attached to plan items. |
| **Shared board** | Several chats share one plan board through plain files; items can be claimed, assigned, handed off and reviewed. |
| **Ledger** | Cost, tokens and time per task, with an orchestrated-versus-inline comparison. |
| **Skills** | Click-to-insert skills and skills.sh discovery. |
| **Git rule** | Choose what the orchestrator may do with git, including one branch and pull request per accepted item. |
| **Office** (desktop only) | A new **Office** tab in the pane. See below. |

### The Office tab

The Office draws a portrait floor (as three stacked pictures that read as one, so each has its own size limit) in a three-quarter top-down view, in four rooms, each with its own job:

- **Work floor**: six desks in two rows of three (a desk screen is lit while its owner works), a whiteboard of plan notes, a five-bin progress terminal and a coffee corner, where a worker has a coffee after an item is accepted.
- **Head's office**: management. The lead (your main chat) sits here; while a plan waits for your approval, Milchick presents it here; a worker whose item is sent to a stronger tier is called in here; a wall display shows the run's cost, tokens, items done and minutes.
- **Reviewer's room**: checking. Every handed-off item's folder goes to Ms. Casey's inbox; her bubble says which item she is reviewing.
- **Break room**: only for work sent back. The worker reads the review notes there, with Milchick standing over them.

Orchestrator events become movement. A plan appears as faded notes with Approve and Reject. A dispatch sends a worker to a desk. A hand-off carries a folder to the reviewer. An accepted item gets a stamp and moves to Done, and the progress bar rises. Doors open as people pass and close after them. Everyone has a name plate, and a bubble with what they are doing ('< reading SPEC.md', '$ running tests', 'awaiting review', 'done ✓'). The pictures cannot take clicks, so selecting a person uses the roster under the floor ('Click someone to see what they are doing'); the picked person gets an arrow on the floor, and the speech panel shows their conversation. Each item is reviewed as soon as its worker hands it off, without waiting for the rest of the batch.

Animation is always on.

**Play demo** and **Stop demo** in the Office tab run a scripted 60-second sequence through the whole life of a plan, without touching the real board. Use it to see the Office before any work is running.

### The Whiteboard tab

Next to the Office tab, the **Whiteboard** tab shows the plan's sticky notes (To do, Doing, Review, Done) and the five-bin refinement terminal at a readable size, with Approve and Reject while a plan waits. They live on their own tab so the floor can use the whole width of the pane.

### Switching the Office off

Add this to `~/.claude/settings.json`:

```json
"office": { "enabled": false }
```

With this set, the Office tab is not offered, and a pane that was last on the Office (or on the old groundwork tabs) opens on the Work tab instead. Any other value, or no setting, leaves the Office on. The Office is never shown in the terminal, whatever the setting.

## Install

1. Clone this repository.
2. Point Claude Code at the folder by adding it to `CLAUDE_CODE_PLUGIN_DIRS` in the `env` block of `~/.claude/settings.json` (use an absolute path).
3. Start a new Claude Code session. The band appears above the prompt; `/mc` opens the pane.

Claude Code generates the `claude-code` type definitions in `.claude-plugin/types/` itself. They are not part of this repository.

## Develop

```bash
claude plugin test .
claude plugin validate .
npx -y -p typescript tsc -p . --noEmit --noUnusedLocals
```

The first three must pass before a pull request is merged. The scene tests enforce the 131072-character limit per scene; `scripts/svgbudget.js` prints a rough size breakdown on a stand-in layout and is not a gate. See [CONTRIBUTING.md](CONTRIBUTING.md).

```
.claude-plugin/plugin.json   plugin manifest
hooks/register.tsx           entry: hooks, tools, pane, band, Office switch and demo
hooks/board.ts, lib.ts       pure logic (plans, schedule, shared board, ledger)
hooks/ui/                    pane and band drawing
hooks/office/                the Office: floor map, scene, people, animation, doors,
                             whiteboard, progress, hotspots, demo, tests
hooks/office/props/          furniture and door art
hooks/office/sprites/        the nine characters
theme/                       palette, cast, fonts and reference notes for the Severance look
scripts/                     svgbudget.js (scene size), fontbake.js (font glyphs),
                             tail-transcript.js (transcript reader)
types/index.d.ts             mod state types
docs/                        design, decisions
```

## The theme, and what is not in this repository

The Office is styled after the TV series *Severance* as a private fan trial. This project is **unofficial and unaffiliated** with Apple, Red Hour Films or anyone connected to the series; the series, its characters and the Lumon name belong to their owners. No stills, logos or fonts from the show are included. Everything the theme needs lives in `theme/` and in the character names used by `hooks/office/`, so it can be swapped for a neutral theme before any public release.

## Credits

The camera angle (a three-quarter top-down office floor) is inspired by [Munder Difflin](https://munderdiffl.in) ([source](https://github.com/chaitanyagiri/munder-difflin), MIT). No code or art from it is used here.

## License

[MIT](LICENSE).
