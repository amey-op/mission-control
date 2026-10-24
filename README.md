# Mission Control: Office

A [Claude Code](https://claude.com/claude-code) plugin that adds a live control surface to a session, and, in progress, a pixel-art **Office** view where each agent is a character who sits, walks and hands work to a reviewer.

> **Status: work in progress.** The control surface (v0.4) is finished and tested. The Office view is being built in waves; what exists today is the groundwork: a camera mock, a people registry, a palette, and the click and drawing experiments. See [docs/DESIGN.md](docs/DESIGN.md) for the plan and what is done.

## What it does today

| Part | What you get |
|---|---|
| **Band** | A row above the prompt: status, running agents, plan advice, pinned skills, toggles. |
| **Pane** | Tabs for Work (plan, subagents, browser activity), Board, Skills and Ledger. |
| **Orchestrator** (opt-in) | The model proposes a plan, you edit and approve it, then cheap-to-expensive workers (haiku, sonnet, opus) run in parallel and hand work back for review. Roles can be attached to plan items. |
| **Shared board** | Several chats share one plan board through plain files; items can be claimed, assigned, handed off and reviewed. |
| **Ledger** | Cost, tokens and time per task, with an orchestrated-versus-inline comparison. |
| **Skills** | Click-to-insert skills and skills.sh discovery. |
| **Git rule** | Choose what the orchestrator may do with git, including one branch and pull request per accepted item. |
| **Office groundwork** (desktop tabs) | "Office spike" and "Camera mock": pixel rooms drawn as interactive SVG, with people sitting and walking. |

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

All three must pass before a pull request is merged. See [CONTRIBUTING.md](CONTRIBUTING.md).

```
.claude-plugin/plugin.json   plugin manifest
hooks/register.tsx           entry: hooks, tools, pane and band
hooks/board.ts, lib.ts       pure logic (plans, schedule, shared board, ledger)
hooks/ui/                    pane and band drawing
hooks/office/                the Office: spike, camera mock, people, hotspots
theme/                       palette and reference notes for the Severance look
scripts/                     small tools (transcript reader)
types/index.d.ts             mod state types
docs/                        design, decisions
```

## The theme, and what is not in this repository

The Office is styled after the TV series *Severance* as a private fan trial. This project is **unofficial and unaffiliated** with Apple, Red Hour Films or anyone connected to the series; the series, its characters and the Lumon name belong to their owners. No stills, logos or fonts from the show are included. Everything the theme needs lives in `theme/` and in the character names used by `hooks/office/`, so it can be swapped for a neutral theme before any public release.

## Credits

The camera angle (a three-quarter top-down office floor) is inspired by [Munder Difflin](https://munderdiffl.in) ([source](https://github.com/chaitanyagiri/munder-difflin), MIT). No code or art from it is used here.

## License

[MIT](LICENSE).
