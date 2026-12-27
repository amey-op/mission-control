<div align="center">

# Mission Control

**Turn one Claude Code session into a small team you can watch work.**

![Claude Code plugin](https://img.shields.io/badge/Claude_Code-plugin-d97757)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)
![License: MIT](https://img.shields.io/badge/license-MIT-green)

<img src="docs/images/office-floor.jpg" alt="The Office floor: people at desks, a lead's office, a reviewer's room and a break room" width="720">

</div>

<table>
<tr>
<td width="33%"><img src="docs/images/office-floor.jpg" alt="Floor tab of the Office app"><br><sub><b>Floor</b>: who is doing what</sub></td>
<td width="33%"><img src="docs/images/office-run.jpg" alt="Run tab with the plan and scout directions"><br><sub><b>Run</b>: plan, directions, approve</sub></td>
<td width="33%"><img src="docs/images/office-ledger.jpg" alt="Ledger tab with budget, tokens and cost by agent"><br><sub><b>Ledger</b>: cost, tokens, time</sub></td>
</tr>
</table>

## Why

A long agent session is a black box: one thread, no sense of who is doing what or what it costs. Mission Control makes the session a small team. A lead plans the work, workers in tiers (haiku, sonnet, opus, and Codex for raw coding) build in parallel, a critic reviews what shows, and a shared board, a cost ledger and a usage budget keep every step visible. The **Office** draws it as a pixel-art floor where each agent is a person at a desk.

## How a run works

```mermaid
flowchart LR
  A[Scout: 3 directions] --> B{You pick one}
  B --> C[Plan]
  C --> D[Build: workers in parallel]
  D --> E[Critic scores visible work]
  E -->|score under 8 or blocking defect| D
  E --> F[Checks on the merged result]
  F --> G[Report: estimate vs actual cost]
```

1. **Scout** offers three directions. Nothing is picked for you.
2. **Plan**: few, larger items with exact files, a tier and a check. It starts by itself when the estimate is under your limit; otherwise you approve it.
3. **Build**: workers run in parallel and never run git.
4. **Critic** scores visible work out of 10 and marks defects `[blocking]` or `[minor]`. Anything under 8, or with a blocking defect, goes back once.
5. **Checks** run once on the merged result, then a **report** closes the run.

## Features

| Feature | What you get |
|---|---|
| Band | A row above the prompt: status, running agents, plan advice, pinned skills, toggles. |
| Pane | Tabs for Work, Board, Skills, Ledger and Usage. |
| Orchestrate | Opt-in. You approve a plan, then workers in tiers run in parallel and hand work back for review. |
| One-shot runs | `/mc-ship <goal>` runs the whole cycle above. |
| Role agents | Planner, scout, researcher, critic, writer, social and thinker. |
| Shared board | Several chats share one plan board through plain files: claim, hand off, review. |
| Ledger | Cost, tokens and time per task. |
| Budget and Usage | Caps for the five-hour and weekly plan windows, with a pace reading. |
| Git rule | Choose what the lead may do with git, up to one branch and pull request per item. |
| Office app | A pixel-art view of the run in the browser or desktop, with the floor, the run, people, inbox and ledger. |

## Install

Run these two commands in a terminal:

```
claude plugin marketplace add amey-op/mission-control
claude plugin install mission-control@mission-control
```

Then start a new Claude Code session. The band appears above the prompt. Mission Control's pane, band and Office need Claude Code; claude.ai chat cannot show them.

### macOS

macOS support is new. It passes simulated macOS tests but has not been tried on a real Mac yet, so please [report](https://github.com/amey-op/mission-control/issues) anything that breaks.

1. Install [Claude Code](https://code.claude.com/docs/en/setup), [Node.js](https://nodejs.org) and git. Node runs the Codex, agy and Office scripts.
2. Run the two install commands above in Terminal, then start a new Claude Code session.
3. Type `/mc`. The pane should open, and the band should show above the prompt.
4. Optional, for the cheaper coding tiers: install the [Codex CLI](https://github.com/openai/codex) or the [Antigravity CLI](https://antigravity.google/docs/cli/install) (`agy`) and sign in to each once in Terminal. Without them, coding falls back to Claude.
5. Optional, for the Office app with live data:

   ```
   git clone https://github.com/amey-op/mission-control.git
   cd mission-control
   node scripts/serve-office.js
   ```

   Then open `http://localhost:8769/`.

Boards, usage and Office data are kept in `~/.claude`, the same as on Windows.

If Codex or agy is reported as unavailable, Claude may not see your Terminal's `PATH`, which can happen when it is opened from the Dock. Both are also looked for in `/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin` and `~/.npm-global/bin`. If yours is somewhere else, find it with `which codex` or `which agy`, add that full path to `~/.claude/settings.json` as `"env": { "CODEX_EXE": "/full/path/to/codex" }` (or `AGY_EXE`), and restart Claude.

## Quick start (60 seconds)

1. `/mc` opens the pane. Turn on Orchestrate from the band, or set `"orchestrate": true` in the project's `.mission-control.json`.
2. `/mc-ship <goal>` starts a full run. Pick a direction, then watch it in the Work and Board tabs.
3. `/mc-budget 5h 30% week 10%` caps how much of your plan windows a run may use. Check cost in the Ledger and Usage tabs.

To see the Office before any work runs, open the Office app with `?demo=1` to use its built-in demo data. It does not touch the real board.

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
| `/mc-ship [$limit] <goal>` or `/mc-ship stop` | Run the scout, plan, build, review and report cycle. The optional `$limit` is the auto-approve limit in USD. |
| `/ship [$limit] <goal>` | The same command. Claude Code has its own built-in `/ship`, so `/mc-ship` is the name that always reaches Mission Control. |
| `/budget 5h <n>% week <n>%`, `off`, `later <text>` | Set or clear the plan-window caps, or park a task to resume later. Typed only; not in the command menu. |
| `/mc-budget 5h <n>% week <n>%` | The same as `/budget`, in the command menu. |

## Codex tier

A codex item is coded by the Codex CLI instead of a Claude model. A small Claude worker writes the brief, runs `scripts/codex.js` and reports in the usual hand-off. If either Codex usage window is at 90% or more, or Codex fails, the plugin moves the item to sonnet by itself. Details are under [Reference](#the-codex-tier).

## Budget

`/budget` sets caps for the five-hour and weekly windows. The Usage tab shows each cap, what has been spent, and a pace of **ok**, **slow** or **stop**. `/budget later <text>` parks a task until the window has room. Details are under [Reference](#budget-and-the-usage-tab).

## Iterations

Every version is tagged. [docs/ITERATIONS.md](docs/ITERATIONS.md) lists each tag with its date and what it added. To see the project as it was at one of them:

```bash
git checkout round-12
git checkout main   # back to the latest
```

## Contributing and docs

- [CONTRIBUTING.md](CONTRIBUTING.md): checks to run before a pull request.
- [docs/DESIGN.md](docs/DESIGN.md): the design.
- [docs/DECISIONS.md](docs/DECISIONS.md): the reasons behind the choices.

---

## Reference

### Orchestrate and worker tiers

When Orchestrate is on, the lead proposes a plan with `propose_plan`. Each item has a size (S, M or L), exact files, dependencies, a check and a tier:

- **haiku**: reading, searching and mechanical edits.
- **sonnet**: normal build work. Visible builds are sonnet at least.
- **opus**: hard debugging and hard creative or design work.
- **codex**: raw coding done by the Codex CLI. See "The codex tier" below.

Workers are started only by the plugin, through `dispatch`. They share one working tree and never run git. Up to a fixed number run in parallel. A hand-off is reviewed as soon as it arrives. Items that come back with changes go round again, up to a rework cap.

A plan is approved by the plugin when its estimate is under the run's limit and the plan's folder is the chat's own folder. Otherwise you approve it. The estimate is the workers' cost by tier and size plus the lead's share (a fixed base plus a fixed amount per item), because the lead's own turns were most of what a run cost. The lead passes the project folder to `propose_plan` as `workdir`; when that is outside the chat's folder, approval is always yours, even under the limit. The default limit is in `SHIP_LIMIT_USD` in `hooks/board.ts`, and a project can change it with `shipLimitUsd`.

#### The codex tier

A codex item is coded by the Codex CLI instead of a Claude model. A small Claude worker writes the brief to a file, runs `scripts/codex.js`, and reports the result in the usual hand-off. Codex works in a workspace-write sandbox limited to the work folder, with approvals off, and never runs git.

```
node scripts/codex.js usage                  # Codex 5-hour and weekly usage, from the newest session log
node scripts/codex.js run <dir> <briefFile>  # run one task in <dir>; prints the final message, tokens and usage as JSON
```

`CODEX_EXE` and `CODEX_MODEL` override the Codex program and model. `run` exits 0 on success. A long task is better run detached, so the worker does not wait inside one tool call:

```
node scripts/codex.js paths <dir> <item>             # brief file and status file paths, in the temp folder
node scripts/codex.js run <dir> <briefFile> --detach # start Codex in the background and return
node scripts/codex.js wait <statusFile> [seconds]    # print the status, waiting up to 540 seconds
```

The brief and status files live in the system temp folder (`mc-codex`), named by item and a hash of the work folder. `run` exits 2 when either usage window is at 90% or more, or when Codex fails. The worker then reports the item as blocked with "codex unavailable", and the plugin moves the item to sonnet and restarts it by itself. The lead checks `usage` before planning and chooses sonnet when it is not ok.

### How /mc-ship works

`/mc-ship` (also `/ship`) runs in four steps. Claude Code has a built-in `/ship` of its own, and a plugin command cannot always take that name, so `/mc-ship` is the name to rely on. The two files, `commands/mc-ship.md` and `commands/ship.md`, hold the same prompt.

1. **Scout.** One scout agent gives three distinct directions (palette, type, layout and what to avoid) and lists the likely files and risks. The lead shows them and waits. You pick one in the Office app (Run tab) or by replying with its number. Nothing is picked for you.
2. **Plan.** The lead proposes few, larger items with exact files. The build item goes to codex when the Codex usage check says ok, and to sonnet otherwise (opus for hard creative work). A polish item on sonnet follows the build; it loads a design skill and raises the craft. The plan estimate is the workers plus the lead's share. It starts by itself when the estimate is under the limit, the budget has room and the plan's folder is the chat's folder; otherwise you approve it.
3. **Review.** Workers on visible items report evidence: the page opened at 390 px and 1280 px, with `scrollWidth` against `innerWidth` and what was seen at each width. Without it the check counts as unchecked. The critic scores the hand-off out of 10 and marks each defect `[blocking]` or `[minor]`. A score of 8 or more with no blocking defect is accepted by the plugin. Anything else goes back to the worker once, with the defects as notes, and is then scored fresh. If the second score is still under 8, the lead decides whether to accept or fix it. Other hand-offs are checked by the reviewer.
4. **Finish.** The project's checks run once on the merged result. `ship_checks` records the outcome, and the run ends with a report that includes the estimate against the actual cost and the latest critic score for each visible item.

### Budget and the Usage tab

`/budget` sets caps for the five-hour and weekly plan windows, for example `/budget 5h 30% week 10%`. The Usage tab shows each window's cap, what has been spent, and a pace of **ok**, **slow** or **stop**. `/budget off` clears the caps and the parked queue. `/budget later <text>` parks a task, to be picked up when the window has room again. Per-run usage is written to `~/.claude/boards/usage-log.json`, and the ship report reads from it.

### Role agents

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

### The Office

The Office app draws the run as a portrait floor in four rooms:

- **Work floor**: six desks in two rows of three. A desk screen is lit while its worker is busy.
- **Head's office**: the lead sits here. A plan waiting for approval is presented here. A worker sent up to a stronger tier is called in here. A wall display shows the run's cost, tokens, items done and minutes.
- **Reviewer's room**: every handed-off item goes here for review.
- **Break room**: only for work sent back. The worker reads the review notes here.

Plan items appear as notes on the whiteboard, with Approve and Reject. An accepted item gets a stamp and moves to Done. Everyone has a name plate and a speech bubble with what they are doing. Click a person in the roster under the floor to see their conversation.

The whiteboard shows the plan's notes and the progress terminal at a readable size.

To switch the Office off, add this to `~/.claude/settings.json`:

```json
"office": { "enabled": false }
```

Any other value, or no setting, leaves it on. The Office is never shown in the terminal.

#### The Office app

`office-app/` is a separate page that shows the same run in a browser. Serve the folder over local http with any static file server, then open `index.html`. Opening the file directly will not load its data. Its tabs are Floor, Run, Inbox, People and Ledger. The Office and the whiteboard live here.

- **Chat picker.** A list at the top, with each chat labelled by its goal. Every screen shows the chat you pick.
- **Run.** The plan, the three scout directions to pick from, and Approve and Reject.
- **People.** Everyone on the run, each with their role, state and last message. Open one to talk to them.
- **Ledger.** Budget, tokens and Codex usage for the picked run, cost by agent and by phase, and a Past runs list that gathers finished runs from all chats.
- **Floor.** Hand-offs show in the CRT panel. People have activity bubbles that say what they are doing, and when nothing is happening they get a small idle life instead of standing still. Add `?demo=1` to the address to use the built-in demo data.

The plugin writes the app's files to `~/.claude/boards/office`:

- `state.json` and `state-<session>.json`: the current run for each chat, with `index.json` listing the chats.
- `inbox/*.json`: commands from the app, such as approve, reject and steer. The plugin reads and runs them.

Three ways to open it:

- **Browser, live data.** `node scripts/serve-office.js [port]` serves `office-app/` and the plugin's state files on `http://localhost:8769/` by default. This view is read-only; sending commands needs the desktop app.
- **Desktop app.** `office-app/desktop-app.html` is a small loader. It asks for the `office-app` folder (the field starts empty), reads the app from disk and runs it, so updating the plugin updates the app. The folder is remembered.
- **Static server.** Any static file server over `office-app/`, as described above.

The floor is drawn by `office-app/scene.js`, a bundle built from `hooks/office/browser.ts` and the rest of `hooks/office`. Rebuild it after changing the floor code:

```
node scripts/build-scene.js
```

### What survives a restart

Per chat, the plugin saves the board (plan, items and hand-offs), the `/ship` run and the Orchestrate on/off setting, through `hooks/persist.ts`. After a restart the chat gets them back, unless it has already started a new board or run. Nothing else is carried over: in-flight workers do not resume.

### Git rule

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
commands/mc-ship.md          the /mc-ship command (a prompt)
commands/ship.md             the same prompt under the name /ship
hooks/register.tsx           entry: hooks, commands, tools, pane, band, Office switch and demo
hooks/board.ts, lib.ts       pure logic (plans, schedule, shared board, ledger)
hooks/budget.ts, usage.ts    plan-window caps, pace and usage log
hooks/roles/                 role agent prompts (one .md per role)
hooks/ui/                    pane and band drawing
hooks/office/                the Office: floor map, scene, people, animation, demo, tests
office-app/                  the Office as a browser app (static files)
theme/                       palette, role names, fonts and reference notes for the retro office theme
scripts/                     svgbudget.js, fontbake.js, tail-transcript.js
types/index.d.ts             mod state types
docs/                        design, reference, decisions, iterations
```

### The theme

The Office uses a generic retro office look: flat colours, pixel sprites and characters named for their roles. It uses no stills, logos or fonts from any production. The look lives in `theme/`, so it can be swapped.

## Credits

The camera angle (a three-quarter top-down office floor) is inspired by [Munder Difflin](https://munderdiffl.in) ([source](https://github.com/chaitanyagiri/munder-difflin), MIT). No code or art from it is used here.

## License

[MIT](LICENSE).
