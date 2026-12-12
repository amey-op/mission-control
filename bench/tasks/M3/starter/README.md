# Brief

We run a Claude Code plugin ("Mission Control") that dispatches work to several agents. Each run needs its cost (tokens, USD) and time (wall time, turns) recorded per agent and per model tier. Data is appended during a run by hooks, and shown later in a local dashboard. There is no server, and one developer uses it.

Compare three ways of measuring agent cost and time:

1. OpenTelemetry GenAI semantic conventions
2. Langfuse
3. A homegrown JSONL log (one JSON object per line, appended by hooks)

Recommend one for this setup. Cover for each option: what it records, setup effort, running cost, privacy and data location, and how well it fits a single-developer local tool.

Give sources as full URLs (https://...) for factual claims, using real documentation pages. Say plainly where you are unsure.

Write the brief to `BRIEF.md` in this folder (about 600 to 1000 words).
