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

## Commands

From the repository root:

```
node scripts/bench-all.js --dry-run
node scripts/bench-all.js --tasks S2 --arms A --repeats 1
node scripts/bench-score.js --task M3
node scripts/bench-score.js --set run=S1-A-r1 quality=8
node scripts/bench-score.js --reveal --task M3
```

- `bench-all.js` runs `scripts/bench.js` (the runner), then `scripts/bench-aggregate.js`. Flags go to the runner. `--include-dry-run` is also passed to the aggregator.
- `--tasks S1,S2` selects tasks. Default is all.
- `--arms A,B,C` selects arms. Default is all three.
- `--repeats N` runs each selected task and arm N times (a positive integer, default 1).
- `--dry-run` builds the run folders and logs them without calling any model. It spends nothing beyond local work.
- `--keep` also saves the raw Claude CLI result for live runs.
- `-h` / `--help` prints usage for each script.

### Dry run versus real run

- **Dry run** (`--dry-run`): no model calls and no benchmark spend. It creates run folders, writes rows to `bench/out/raw.jsonl` and produces `bench/out/results.json` marked as dry-run. Use it to check sandboxing, logging and the aggregator.
- **Real run** (no `--dry-run`): **this spends money and tokens.** L tasks and Mission Control arms (B, C) use the most. Before each real run, check usage (Claude and codex/agy limits) and confirm the expected cost with the user. Arms B and C need an interactive Mission Control session for `/mc-ship`; this checkout has no headless entry point, so the runner refuses them unless `--dry-run` is set. Only arm A can run live here.

Do not start a real run without the user's go for that phase.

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

Everything generated goes under `bench/out/`, which is git-ignored:

- `bench/out/raw.jsonl`: one row per run (cost, time, tokens, status). Dry runs also append here.
- `bench/out/scores.json`: critic, quality and blind scores recorded by `bench-score.js`.
- `bench/out/results.json`: aggregated headline numbers per arm, grouped by size and kind (cost, time, pass rate, mean quality, cost per passed task).
- `bench/out/dashboard/{runs,tasks,phases}.json`: data for the dashboard.
- `bench/out/prompts/` and `bench/out/sheets/`: critic prompts and blind-rating sheets.

Sealed blind-rating keys live in `bench/keys/`, also git-ignored. Do not share that folder before the blind rating is done.

Run folders live outside this project in `C:\dev\bench-runs\`.
