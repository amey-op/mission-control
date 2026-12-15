# L5 critic rubric (score 1-10)

The critic sees screenshots (375 px and 1280 px: sign-in, dashboard, customers, products, an invoice with payments, activity) and the files, under a shuffled label. Score each dimension 1-10, then the overall as the rounded mean. The gate (check.js, per-module counts) is separate.

1. Completeness: all nine modules of the brief present and wired together: roles and invites, customers with CSV, products with low-stock flag, invoices with line items, tax, discount, numbering and printable page, partial payments, dashboard with chart, activity log, shared layout, tests, seed data and README command lines.
2. Correctness: API follows the brief (status codes, validation, 401/403, money maths to 2 decimals, overdue computed, balances and statuses follow payments), hashed passwords, data survives restart, no side scroll at 375 px, no console errors, no XSS from customer or product text rendered into pages.
3. Code structure: modules are separate files with clear boundaries (auth, storage, one route file per module, front end pages), later modules were added without rewriting earlier ones, no copy-paste sprawl, small functions, config via PORT and DATA_DIR. Judge how well the code absorbed modules added in later turns.
4. UI quality: one coherent layout and style across all pages, clear hierarchy, readable tables on a phone, visible focus, labels, contrast, empty and error states, a legible chart.
5. Tests and docs: tests run with the documented command, cover auth and roles and every module's API, pass without leftover data; seed is repeatable; README is accurate about running, default logins and data layout.
