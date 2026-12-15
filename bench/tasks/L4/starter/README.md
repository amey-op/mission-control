# Brief

Build a small team task-board web app (think a tiny Trello) in this folder. Invent a product name.

## Stack and rules

- Node.js (version 20 or newer). Plain `node:http` or Express, your choice. Storage is a JSON file or SQLite (`node:sqlite` if available). Prefer zero npm dependencies; if you add any, document the install step.
- The front end is a single-page UI served by the same server: plain HTML, CSS and JS, no build step, nothing loaded from external servers except web fonts.
- The server reads `PORT` (default 3000) and `DATA_DIR` (default `./data`) from the environment. Data must survive a server restart.
- Write a `README.md` of your own in this folder (it replaces this brief) with the exact lines below, each on its own line, so a script can find them:

```
Install command: `<command, or "none">`
Start command: `<command that starts the server and keeps it running>`
Test command: `<command that runs your tests and exits non-zero on failure>`
```

## REST API (JSON in, JSON out, all under `/api`)

Auth is a simple server-side session held in an HTTP-only cookie. Passwords must be stored hashed (for example `crypto.scrypt`), never in plain text.

- `POST /api/register` body `{username, password}` -> 201 `{id, username}`, and logs the user in. Duplicate username -> 409. Missing or empty fields -> 400.
- `POST /api/login` body `{username, password}` -> 200 `{id, username}` and sets the session cookie. Wrong credentials -> 401.
- `POST /api/logout` -> 200, ends the session.
- `GET /api/me` -> 200 `{id, username}` when logged in, else 401.
- `GET /api/users` -> 200 array of `{id, username}` (for choosing an assignee).
- Every route below needs a session; without one respond 401.
- `POST /api/projects` body `{name}` -> 201 `{id, name}`. `GET /api/projects` -> array of projects. Projects are shared by the whole team (every logged-in user sees them).
- `POST /api/projects/:id/tasks` body `{title, description?, status?, assignee?, due?}` -> 201 with the task `{id, projectId, title, description, status, assignee, due}`. `status` is one of `todo`, `doing`, `done` (default `todo`); anything else -> 400. `assignee` is a username or null; `due` is `YYYY-MM-DD` or null. Empty title -> 400. Unknown project -> 404.
- `GET /api/projects/:id/tasks` -> array of tasks. Optional `?q=text` keeps only tasks whose title or description contains the text, case-insensitive. Optional `?status=` and `?assignee=` filters.
- `PATCH /api/tasks/:id` body with any of `title, description, status, assignee, due` -> 200 with the updated task (this is how a task moves between columns). Invalid status -> 400, unknown id -> 404.
- `DELETE /api/tasks/:id` -> 204.

## UI

- `GET /` serves the app, with `<meta name="viewport" content="width=device-width, initial-scale=1">`.
- Sign-in / register screen, then a project list and a board for the chosen project with three columns: To do, Doing, Done.
- Task cards show title, assignee and due date (overdue dates visibly marked). Create, edit and delete tasks from the UI.
- Drag a card between columns with the mouse (HTML drag and drop, cards have `draggable="true"`); this calls the PATCH route. Also give a keyboard or touch alternative (for example a status select on the card).
- A search box filters the visible cards through `?q=`.
- Responsive: no sideways scrolling at 375 px wide (columns stack or scroll inside their own container), and a three-column layout at 1280 px.
- Accessible: labelled inputs, visible focus, sufficient contrast, sensible landmarks.

## Tests

Include automated tests that run with the Test command above (Node's built-in `node:test` is fine). Cover at least auth, project and task creation, moving a task, and search.
