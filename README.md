# Mission Control: Office

A [Claude Code](https://claude.com/claude-code) plugin that adds a control surface to a session: a band above the prompt, a pane with the plan and the agents, a shared board, a cost ledger, a usage tab, and an **Office** view where each agent is a person at a desk.

> **Status:** the Office is built. Maintainer acceptance is pending. See [docs/DESIGN.md](docs/DESIGN.md) for the design and [docs/DECISIONS.md](docs/DECISIONS.md) for the reasons behind the choices.

## What it does

| Part | What you get |
|---|---|
| **Band** | A row above the prompt: status, running agents, plan advice, pinned skills, toggles. |
| **Pane** | Tabs for Work, Board, Skills, Ledger, Usage, Office and Whiteboard. |
| **Orchestrate** (opt-in) | Claude proposes a plan. You approve it, then workers in tiers (haiku, sonnet, opus) run in parallel and hand work back for review. |
| **/ship** | One run: three directions from a scout, you pick one, a plan, workers build, a critic reviews visible work, checks, then a report. |
| **Role agents** | Seven specialised agents (planner, scout, researcher, critic, writer, social, thinker) that the plan and the run can use. |
| **Budget and Usage** | Caps for the five-hour and weekly plan windows, with a pace reading. |
| **Shared board** | Several chats share one plan board through plain files. Items can be claimed, handed off and reviewed. |
| **Ledger** | Cost, tokens and time per task, with an orchestrated-versus-inline comparison. |
| **Git rule** | Choose what the orchestrator may do with git, including one branch and pull request per item. |
| **Office** (desktop only) | A pixel-art view of the run, in the pane and as a separate app. |

## Install

1. Clone this repository.
2. Add the folder to `CLAUDE_CODE_PLUGIN_DIRS` in the `env` block of `~/.claude/settings.json`. Use an absolute path.
3. Start a new Claude Code session. The band appears above the prompt. `/mc` opens the pane.

Claude Code generates the `claude-code` type definitions in `.claude-plugin/types/` itself. They are not part of this repository.

## Quick start

1. Turn on Orchestrate from the band, or set `"orchestrate": true` in the project's `.mission-control.json`.
2. Run `/ship <goal>` for a full run, or ask for a plan in chat and approve it.
3. Watch the run in the Work tab, the Board tab or the Office tab. Check cost in the Ledger and Usage tabs.

To see the Office before any work runs, open the Office tab and press **Play demo**. It runs a scripted 60-second sequence and does not touch the real board.

## Commands

| Command | What it does |
|---|---|
| `/mc` | Open the Mission Control pane. |
| `/ledger` | Open the ledger. |
| `/board join <name>`, `leave`, `add <title>`, `publish` | Use the shared board. |
| `/mc-project` | Apply the folder's `.mission-control.json` (board, Orchestrate, git rule, budgets, ship limit). |
| `/research <topic>` | Research a topic with parallel subagents. |
| `/browse <site and goal>` | Browse a site, one tab per site. |
| `/mc-spawn [type] <task>` | Start a subagent. Type is Explore, general-purpose or Plan. |
| `/ship [$limit] <goal>` or `/ship stop` | Run the scout, plan, build, review and report cycle. The optional `$limit` is the auto-approve limit in USD. |
| `/budget 5h <n>% week <n>%`, `off`, `later <text>` | Set or clear the plan-window caps, or park a task to resume later. Typed only; it is not in the command menu. |

## Orchestrate and worker tiers

When Orchestrate is on, the lead proposes a plan with `propose_plan`. Each item has a size (S, M or L), exact files, dependencies, a check and a tier:

- **haiku**: reading, searching and mechanical edits.
- **sonnet**: normal build work. Visible builds are sonnet at least.
- **opus**: hard debugging and hard creative or design work.
- **codex**: raw coding done by the Codex CLI. See "The codex tier" below.

Workers are started only by the plugin, through `dispatch`. They share one working tree and never run git. Up to a fixed number run in parallel. A hand-off is reviewed as soon as it arrives. Items that come back with changes go round again, up to a rework cap.

A plan is approved by the plugin when its estimate is under the run's limit. Otherwise you approve it. The default limit is in `SHIP_LIMIT_USD` in `hooks/board.ts`, and a project can change it with `shipLimitUsd`.

### The codex tier

A codex item is coded by the Codex CLI instead of a Claude model. A small Claude worker writes the brief to a file, runs `scripts/codex.js`, and reports the result in the usual hand-off. Codex works in a workspace-write sandbox limited to the work folder, with approvals off, and never runs git.

```
node scripts/codex.js usage                  # Codex 5-hour and weekly usage, from the newest session log
node scripts/codex.js run <dir> <briefFile>  # run one task in <dir>; prints the final message, tokens and usage as JSON
```

`CODEX_EXE` and `CODEX_MODEL` override the Codex program and model. `run` exits 0 on success. It exits 2 when either usage window is at 90% or more, or when Codex fails. The worker then reports the item as blocked with "codex unavailable", and the plugin moves the item to sonnet and restarts it by itself. The lead checks `usage` before planning and chooses sonnet when it is not ok.

## /ship

`/ship` runs in four steps:

1. **Scout.** The scout role gives three distinct directions (palette, type, layout and a reference). A file scout lists the likely files and risks. You pick one. If you do not answer, direction 1 is taken.
2. **Plan.** The lead proposes items from the chosen direction. Visible build work goes to sonnet or opus. A polish item follows each build.
3. **Review.** For visible work, the critic role scores the hand-off out of 10, lists numbered defects and gives a verdict. Other hand-offs are checked by the reviewer.
4. **Finish.** The project's checks run once on the merged result. `ship_checks` records the outcome, and the run ends with a report that includes the estimate against the actual cost.

## Budget and the Usage tab

`/budget` sets caps for the five-hour and weekly plan windows, for example `/budget 5h 30% week 10%`. The Usage tab shows each window's cap, what has been spent, and a pace of **ok**, **slow** or **stop**. `/budget off` clears the caps and the parked queue. `/budget later <text>` parks a task, to be picked up when the window has room again. Per-run usage is written to `~/.claude/boards/usage-log.json`, and the ship report reads from it.

## Role agents

| Role | Model | Use |
|---|---|---|
| planner | sonnet | Turns a direction into items: files, clashes, tiers, dependencies and checks. |
| scout | sonnet | Proposes three distinct directions. |
| researcher | haiku | Finds facts for a goal and returns short findings with sources. |
| critic | sonnet | Independent check of a visible hand-off. Scores it and lists defects. |
| writer | haiku | Writes README, docs and report prose in a plain style. Does not run git. |
| social | haiku | Drafts posts from what shipped. Drafts only; never posts. |
| thinker | opus | Weighs options and gives a second opinion. |

The writer writes text only. The social role writes two variants per platform, names its sources and ends with `Draft only: post it yourself if you want it.` It has no posting tool. Posting is always your decision.

## The Office

The Office tab draws the run as a portrait floor in four rooms:

- **Work floor**: six desks in two rows of three. A desk screen is lit while its worker is busy.
- **Head's office**: the lead sits here. A plan waiting for approval is presented here. A worker sent up to a stronger tier is called in here. A wall display shows the run's cost, tokens, items done and minutes.
- **Reviewer's room**: every handed-off item goes here for review.
- **Break room**: only for work sent back. The worker reads the review notes here.

Plan items appear as notes on the whiteboard, with Approve and Reject. An accepted item gets a stamp and moves to Done. Everyone has a name plate and a speech bubble with what they are doing. Click a person in the roster under the floor to see their conversation.

**Whiteboard** is a separate tab with the plan's notes and the progress terminal at a readable size.

To switch the Office off, add this to `~/.claude/settings.json`:

```json
"office": { "enabled": false }
```

With this set, the Office tab is not offered. Any other value, or no setting, leaves it on. The Office is never shown in the terminal.

### The Office app

`office-app/` is a separate page that shows the same run in a browser. Serve the folder over local http with any static file server, then open `index.html`. Opening the file directly will not load its data. Its tabs are Floor, Run, Inbox, Chats and Ledger. Add `?demo=1` to the address to use the built-in demo data.

The plugin writes the app's files to `~/.claude/boards/office`:

- `state.json` and `state-<session>.json`: the current run for each chat, with `index.json` listing the chats.
- `inbox/*.json`: commands from the app, such as approve, reject and steer. The plugin reads and runs them.

Three ways to open it:

- **Browser, live data.** `node scripts/serve-office.js [port]` serves `office-app/` and the plugin's state files on `http://localhost:8769/` by default. This view is read-only; sending commands needs the desktop app.
- **Desktop app.** `office-app/desktop-app.html` is a small loader. It asks for the `office-app` folder (default `C:/dev/severance-floor/office-app`), reads the app from disk and runs it, so updating the plugin updates the app. The folder is remembered.
- **Static server.** Any static file server over `office-app/`, as described above.

The floor is drawn by `office-app/scene.js`, a bundle built from `hooks/office/browser.ts` and the rest of `hooks/office`. Rebuild it after changing the floor code:

```
node scripts/build-scene.js
```

## What survives a restart

Per chat, the plugin saves the board (plan, items and hand-offs), the `/ship` run and the Orchestrate on/off setting, through `hooks/persist.ts`. After a restart the chat gets them back, unless it has already started a new board or run. Nothing else is carried over: in-flight workers do not resume.

## Git rule

Set in the band, or in `.mission-control.json`:

| Rule | What the lead may do |
|---|---|
| leave alone | Nothing with git. |
| commit on this branch | Commit to the current branch. |
| new branch | Create a branch and commit to it. |
| new branch + PR | One branch and pull request for the run. |
| branch + PR per item | One branch and pull request per accepted item. |

Workers never run git. The lead puts only an item's files on its branch, and merges once the checks pass.

## Develop

```bash
claude plugin test .
claude plugin validate .
npx -y -p typescript tsc -p . --noEmit --noUnusedLocals
```

The first three must pass before a pull request is merged. The scene tests enforce the 131072-character limit per scene. `scripts/svgbudget.js` prints a rough size breakdown and is not a gate. See [CONTRIBUTING.md](CONTRIBUTING.md).

```
.claude-plugin/plugin.json   plugin manifest
commands/ship.md             the /ship command (a prompt)
hooks/register.tsx           entry: hooks, commands, tools, pane, band, Office switch and demo
hooks/board.ts, lib.ts       pure logic (plans, schedule, shared board, ledger)
hooks/budget.ts, usage.ts    plan-window caps, pace and usage log
hooks/roles/                 role agent prompts (one .md per role)
hooks/ui/                    pane and band drawing
hooks/office/                the Office: floor map, scene, people, animation, demo, tests
office-app/                  the Office as a browser app (static files)
theme/                       palette, cast, fonts and reference notes for the retro office theme
scripts/                     svgbudget.js, fontbake.js, tail-transcript.js
types/index.d.ts             mod state types
docs/                        design, reference, decisions
```

## The theme

The Office uses a retro office theme. It is an unofficial fan style, unaffiliated with any studio or rights holder. It uses no stills, logos or fonts from any production. The look lives in `theme/`, so it can be swapped for a neutral theme before any public release.

## Credits

The camera angle (a three-quarter top-down office floor) is inspired by [Munder Difflin](https://munderdiffl.in) ([source](https://github.com/chaitanyagiri/munder-difflin), MIT). No code or art from it is used here.

## License

[MIT](LICENSE).
