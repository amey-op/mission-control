# L2 critic rubric (score 1-10)

The critic sees screenshots (375 px and 1280 px), the files and the check output, under a shuffled label. Score each dimension 1-10, then the overall as the rounded mean. Gate (check.js) is separate.

1. Completeness: all API routes, validation, summary, JSON persistence, and a UI with add, edit, delete, month filter, total and category chart.
2. Correctness: status codes and bodies follow the contract, ids unique, month filter exact, totals right, data survives restart, malformed JSON and unknown routes handled without crashing, no path traversal when serving static files.
3. Design and readability: clean split of server, storage and UI code, small readable functions, a UI that looks coherent, works at 375 px and 1280 px, with accessible forms.
4. Sources: not applicable to external sources; score on no dependencies, no external network requests, and a README or comments that say how to run it.
