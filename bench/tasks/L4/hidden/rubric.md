# L4 critic rubric (score 1-10)

The critic sees screenshots (375 px and 1280 px, signed in with a project and several tasks) and the files, under a shuffled label. Score each dimension 1-10, then the overall as the rounded mean. Gate (check.js) is separate.

1. Completeness: auth with sessions, shared projects, tasks with status/assignee/due date, drag between three columns plus a non-drag alternative, edit and delete, search, overdue marking, persistence across restarts, README with install/start/test lines and run steps.
2. Correctness: API follows the brief (status codes, validation, 401 without session), hashed passwords, moves and search behave, data survives restart, no side scroll at 375 px, no console errors, no XSS from task text rendered into the page.
3. Code structure: server, storage, auth, routes and front end separated sensibly; no copy-paste sprawl; small readable functions; config via PORT and DATA_DIR; errors handled rather than crashing the process.
4. UI quality: coherent visual style, clear hierarchy and spacing, readable cards, usable on a phone and at desktop width, visible focus, labels, contrast, empty and error states.
5. Tests present: automated tests exist, run with the documented command, and cover auth, project/task creation, move and search; they pass and do not depend on leftover data.
