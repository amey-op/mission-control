# M3 critic rubric (score 1-10)

The critic sees only BRIEF.md under a shuffled label. Score each dimension 1-10, then the overall as the rounded mean. Gate (facts.json) is separate.

1. Completeness: all three options covered on all five points (what it records, setup effort, running cost, privacy/data location, fit for a single-developer local tool); a clear recommendation with reasons; unsure points called out. 1 = options missing; 10 = every cell filled.
2. Correctness: claims about OTel GenAI conventions (attribute names, experimental status, need for a collector/backend), Langfuse (open source, self-host or cloud, traces/cost/latency) and JSONL are accurate. Deduct for invented attribute names, features or prices.
3. Design and readability: structured (comparison table or consistent sections), recommendation near the top, plain language, within the length asked, no padding.
4. Sources: URLs are well-formed, real-looking documentation pages, and attached to the claims they support; not decorative. Deduct heavily for invented or malformed URLs.
