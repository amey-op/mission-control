# Mission Control benchmark

This folder holds the harness that measures whether Mission Control saves tokens, money and time on realistic work, and whether the output is as good. The same tasks are done three ways and compared. The plan and phase gates are in the local plan document (`memory/bench-plan.md`, not committed).

## Design

### Arms (every task runs in all three)

| arm | setup |
|---|---|
| A | Solo Claude chat, no Mission Control |
| B | Mission Control, Claude-only workers (codex and agy off) |
| C | Mission Control, full coding order codex > agy > claude |

### Sizes

| size | rough solo effort | shape |
|---|---|---|
| S | under about 15 min | one file or one answer, nothing to split |
| M | about 30 to 60 min | 2 to 5 files or a sourced brief, some separable parts |
| L | hours | 6+ files or a whole app, clearly parallelisable |

### Kinds

- **Absolute** tasks have a right answer. They are scored by hidden checks (pass/fail) and a critic quality score.
- **Relative** tasks are judged on quality. They are gated by a checklist or smoke test, then scored by a critic and by a blind user rating.

### Tasks

Defined in `bench/tasks/<id>/` (each has `task.json`, plus `seed.patch` where a bug is seeded, and `hidden/` with checks, fact lists and rubrics).

| id | size | kind | type |
|---|---|---|---|
| S1 | S | absolute | bug fix |
| S2 | S | absolute | repo question |
| S3 | S | absolute | research |
| S4 | S | absolute | small tweak |
| M1 | M | absolute | bug hunt |
| M2 | M | absolute | feature |
| M3 | M | relative | research brief |
| M4 | M | relative | docs from reading |
| L1 | L | relative | website |
| L2 | L | relative | full app |
| L3 | L | absolute | refactor |

`node bench/tasks/verify.js` checks the repo-based tasks: each seed patch applies to a clean base commit, and each code task's hidden check fails on the starter.

## Sandboxing

Each run is isolated in its own folder outside this project, `C:\dev\bench-runs\<task>-<arm>-r<n>\`.

- Repo tasks start from a copy of this repo at commit `4128493` (via `git archive`, no history, no `memory/` or `.claude/`), with seeded-bug patches applied to the copy only.
- Scratch tasks start from an empty folder containing only the task README.
- Each run folder gets its own `git init` and a first commit of the starter, so the run's diff is exactly what the run did.
- Each run has a `.claude/settings.json` that denies reads and edits outside its folder, including this project, other run folders and `bench/keys/`.
- Mission Control arms get a run-local `.mission-control.json` with the run folder as workdir and their own board name.
- Hidden checks and rubrics are copied into a run folder only after that run has ended.
- After a run, the runner checks `git status` in the run folder and confirms nothing in this repo changed.
- Run folders are kept for blind rating and review. Nothing is deleted without the user's go. Run folders are never committed.

## Running

A real run is unattended: one task at a time, its three arms in parallel in three Claude sessions, with no permission prompts. This is by design. Each run folder is created with bypass permission mode, a guard hook that blocks reads and writes of `bench/`, `memory/`, `CLAUDE.md` and this repo's `.claude/`, and a pre-trusted folder, so nothing waits for a click. The folders are outside this project (`C:\dev\bench-runs\<task>-<arm>-r<n>\`), and arms B and C also set `autoApprove` in their `.mission-control.json` so plans approve themselves.

The lead chat (the one you are talking to) drives it from the repository root:

1. **Prepare the task.** `node scripts/bench-task.js --task S1` builds the A, B and C sandboxes for that task and writes each run's prompt to `.bench/prompt.md` and `.bench/launch.json`. Only one task can be prepared at a time; a second call is refused while the first has unscored runs. `--repeat N` sets the starting repeat number, and `--model` picks the model (default `sonnet`).
2. **Start three sessions**, one per printed folder, each opened in its folder:
   - A: a plain Claude session, Mission Control off.
   - B and C: Mission Control with orchestrate on. B is Claude-only workers (codex and agy off). C uses the full order codex > agy > Claude.
   Paste the contents of the run's `.bench/prompt.md` as the first message. Nothing else should be typed into the sessions.
3. **Watch.** `node scripts/bench-task.js --status` lists each run of the current task as `running`, `idle` or `done`, with its folder and last transcript time. `--status --task S1` selects a task.
4. **Collect.** When a run is finished, `node scripts/bench-task.js --collect S1-A-r1` reads its Claude transcript (including subagents) and writes `.bench/metrics.json`: tokens, estimated USD, wall time, turns, worker calls and whether Mission Control dispatched.
5. **Score.** `node scripts/bench-task.js --score S1-A-r1` collects again, copies in the hidden checks, grades the run, writes `.bench/answer.txt` and `.bench/checks.json`, and appends one row to `bench/raw.jsonl`. Hand-scored fields (critic, quality, blind) go in with `bench-score.js --set` as before.
6. **Aggregate.** `node scripts/bench-aggregate.js` merges `bench/raw.jsonl` with each run's `.bench/metrics.json` and `bench/out/scores.json`, then writes `bench/out/results.json` and the dashboard data: `memory/bench-dashboard/runs.json` (one entry per scored run) and `memory/bench-dashboard/limits.json` (Codex and agy usage from `node scripts/codex.js usage` and `node scripts/agy.js usage`; a meter that cannot be read keeps its previous row, and `--skip-limits` leaves the file alone). Refresh the dashboard artifact to see the result.

Do not start a real run without the user's go for that phase. Real runs spend money and tokens; L tasks and arms B and C spend the most. Check Claude, codex and agy limits first.

### Older runner and dry runs

`scripts/bench-all.js` still runs the earlier runner (`scripts/bench.js`) and then the aggregator. It can make dry runs, which build folders and log rows to `bench/out/raw.jsonl` without calling any model:

```
node scripts/bench-all.js --dry-run
node scripts/bench-all.js --tasks S2 --arms A --repeats 1
node scripts/bench-score.js --task M3
node scripts/bench-score.js --set run=S1-A-r1 quality=8
node scripts/bench-score.js --reveal --task M3
```

- `--tasks S1,S2`, `--arms A,B,C` and `--repeats N` select what to run. `--keep` also saves the raw Claude CLI result.
- Dry-run rows are left out of the dashboard unless `bench-aggregate.js --include-dry-run` is given. Arms B and C cannot run live in this runner (they need an interactive session), so use `bench-task.js` for them.
- `-h` / `--help` prints usage for each script.

## Phases

The user starts each phase turn by turn. Phases are never run together.

| phase | what | spend |
|---|---|---|
| P0 | Build the harness (task suite, sandbox and runner, scoring, aggregator, this README). Dry runs only. | build cost only |
| P1 | Pilot: S2 and S1 through A, B and C once. Check sandboxing, logging and scoring end to end. | small |
| P2 | Remaining S tasks (S3, S4), 1 repeat | small |
| P3 | M tasks (M1 to M4), 1 repeat | medium |
| P4 | L tasks one at a time (L3, then L1, then L2), 1 repeat | large; confirm cost before each |
| P5 | Blind rating session for M3, M4, L1 and L2, plus critic scores; reveal keys | none for rating; critic small |
| P6 | Report: aggregate, charts, write-up; decide whether repeats (x3) are worth it | small |

Before each phase, state the expected cost and get the user's go. After each phase, save results, update the report and stop.

## Scoring and blind rating

Every run records tokens (by agent and tier), USD cost, wall time, turns and reworks.

**Absolute tasks** (S1, S2, S3, S4, M1, M2, L3) get two scores:
- Pass/fail from the hidden checks.
- Quality 1 to 10 from a critic with a fixed rubric (correct root cause, minimal and clean diff, no collateral changes, clear explanation). A pass with a poor quality score still counts as a pass and is shown separately.

**Relative tasks** (M3, M4, L1, L2) get three scores:
- Gate: the checklist or smoke test (did it do the job at all).
- Critic score 1 to 10 with the task's rubric (completeness, correctness, design and readability, real sources where asked).
- Blind user rating 1 to 10.

`scripts/bench-score.js` builds the critic prompts and the blind sheets. For relative tasks, outputs from arms A, B and C are shown under shuffled labels X, Y and Z. The mapping from label to arm is a sealed key in `bench/keys/<task>.json`. The critic sees only shuffled labels too. The key is revealed with `--reveal` only after the user has rated. Record scores with `--set`.

## Outputs

Generated files, mostly under `bench/out/` (git-ignored):

- `bench/raw.jsonl` (outside `bench/out/`): one row per scored run from `bench-task.js --score`.
- `bench/out/raw.jsonl`: rows from the older runner, including dry runs.
- `bench/out/scores.json`: critic, quality and blind scores recorded by `bench-score.js`.
- `bench/out/results.json`: aggregated headline numbers per arm, grouped by size and kind (cost, time, pass rate, mean quality, cost per passed task).
- `bench/out/dashboard/{runs,tasks,phases}.json`: data for the dashboard.
- `memory/bench-dashboard/{runs,limits}.json`: what the dashboard page reads.
- `bench/out/prompts/` and `bench/out/sheets/`: critic prompts and blind-rating sheets.

Sealed blind-rating keys live in `bench/keys/`, also git-ignored. Do not share that folder before the blind rating is done.

Run folders live outside this project in `C:\dev\bench-runs\`.
