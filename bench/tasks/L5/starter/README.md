# Brief

Build a small-business CRM and invoicing web app in this folder, in nine numbered modules. Invent a product name. You will be asked to build some modules at a time, on top of what already exists, so keep earlier work working and keep the code easy to extend. Build only the modules you are asked for; later modules will be requested separately.

## Stack and rules

- Node.js (version 20 or newer). Plain `node:http` or Express, your choice. Storage is a JSON file or SQLite (`node:sqlite` if available). No paid services. Prefer zero npm dependencies; if you add any, document the install step.
- The front end is a single-page UI served by the same server: plain HTML, CSS and JS, no build step, nothing loaded from external servers except web fonts. Pages use hash routes (`#/dashboard`, `#/customers`, `#/products`, `#/invoices`, `#/activity`).
- The server reads `PORT` (default 3000) and `DATA_DIR` (default `./data`) from the environment. Data must survive a server restart.
- JSON in, JSON out, all API routes under `/api`. Money is a JSON number with at most 2 decimals. Dates are `YYYY-MM-DD`.
- Write a `README.md` of your own in this folder (it replaces this brief) with these lines, each on its own line, so a script can find them:

```
Install command: `<command, or "none">`
Start command: `<command that starts the server and keeps it running>`
Test command: `<command that runs your tests and exits non-zero on failure>`
Seed command: `<command that loads demo data into DATA_DIR and exits>`
```

## Module 1: accounts and roles

Session in an HTTP-only cookie. Passwords stored hashed (for example `crypto.scrypt`), never in plain text.

- On first start with no users, create the admin `admin` with password `admin-pass-1` (role `admin`). There is no public registration.
- `POST /api/login` `{username, password}` -> 200 `{id, username, role}` and sets the cookie. Wrong credentials -> 401, empty fields -> 400.
- `POST /api/logout` -> 200, ends the session. `GET /api/me` -> 200 `{id, username, role}` or 401.
- Roles are `admin` and `staff`. Every `/api` route except `/api/login` needs a session, otherwise 401.
- `GET /api/users` (admin only, staff gets 403) -> array of `{id, username, role}`; never include password data.
- `POST /api/users` (admin only) `{username, password, role}` -> 201 `{id, username, role}`. Duplicate username 409, missing field or role not admin/staff 400.
- `POST /api/invites` (admin only) `{role}` -> 201 `{token}`. `POST /api/invites/:token/accept` `{username, password}` (no session needed) -> 201 `{id, username, role}` with the invited role, and logs the new user in. Token used already -> 410, unknown token -> 404.

## Module 2: customers

- Customer: `{id, name, email, phone, company, tags, notes}`; `tags` is an array of strings. `name` is required.
- `POST /api/customers` -> 201 customer; empty name 400. `GET /api/customers` -> array. `GET /api/customers/:id` -> customer or 404. `PATCH /api/customers/:id` -> 200 updated customer. `DELETE /api/customers/:id` -> 204, then 404.
- `GET /api/customers?q=text` keeps customers whose name, email or company contains the text, case-insensitive. `?tag=vip` keeps customers having that tag (case-insensitive exact).
- `GET /api/customers/export.csv` -> `text/csv`, first line exactly `name,email,phone,company,tags`, tags joined by `;`, fields quoted (RFC 4180) when they contain a comma, quote or newline.
- `POST /api/customers/import` with `Content-Type: text/csv` and the CSV as the raw body (same header line, quoted fields allowed) -> 200 `{imported, skipped}`. Rows with an empty name are skipped.
- UI `#/customers`: heading "Customers", a table or list of customers, a search input that filters, and a way to add, edit and delete a customer, import and export CSV.

## Module 3: products and stock

- Product: `{id, sku, name, price, stock, lowStockThreshold, lowStock}`. `sku` and `name` required, `price` >= 0, `stock` is an integer >= 0, `lowStockThreshold` is an integer >= 0 (default 5). `lowStock` is true when `stock <= lowStockThreshold`.
- `POST /api/products` -> 201 product. Duplicate sku -> 409. Missing or negative values -> 400.
- `GET /api/products` -> array; `?q=` matches sku or name case-insensitive; `?lowStock=true` keeps only low-stock products. `PATCH /api/products/:id` -> 200 (recomputes `lowStock`). `DELETE /api/products/:id` -> 204.
- `POST /api/products/:id/adjust` `{delta}` (integer, may be negative) -> 200 product. A result below 0 -> 400 and nothing changes.
- UI `#/products`: heading "Products", a table or list with a visible "Low stock" badge on low-stock products, and a way to add, edit and delete.

## Module 4: invoices

- `POST /api/invoices` `{customerId, items, taxRate?, discount?, issueDate?, dueDate}` -> 201 invoice. `items` is a non-empty array of `{productId?, description, quantity, unitPrice}` with `quantity` > 0. `taxRate` is a percent (default 0). `discount` is `{type: "percent" | "amount", value}` (default none). `issueDate` defaults to today. Unknown customer, empty items, bad quantity -> 400.
- Invoice: `{id, number, customerId, customerName, status, items, taxRate, discount, subtotal, discountAmount, taxAmount, total, paid, balance, issueDate, dueDate}`.
- Math: `subtotal` = sum of quantity x unitPrice; `discountAmount` = subtotal x value / 100 or the flat value; `taxAmount` = (subtotal - discountAmount) x taxRate / 100; `total` = subtotal - discountAmount + taxAmount; all rounded to 2 decimals. `paid` = 0 and `balance` = `total` until payments exist.
- `number` is `INV-0001`, `INV-0002`, ... in creation order, at least four digits, never reused.
- Status is one of `draft`, `sent`, `paid`, `overdue`. New invoices are `draft`. `POST /api/invoices/:id/send` -> 200, status `sent` (only from draft, else 409). An invoice that is sent with a balance above 0 and a `dueDate` before today is reported as `overdue` (computed on read).
- `GET /api/invoices` -> array, `?status=` and `?customerId=` filters. `GET /api/invoices/:id` -> invoice or 404. `PATCH /api/invoices/:id` edits a draft (any create field), recomputing the numbers; a non-draft invoice -> 409. `DELETE /api/invoices/:id` -> 204 for a draft, 409 otherwise.
- `GET /invoices/:id/print` (not under `/api`, needs a session) -> a standalone printable HTML page with the number, customer name, line items, subtotal, discount, tax and total (two decimals), and an `@media print` rule. A button on the invoice screen opens it.
- UI `#/invoices`: heading "Invoices", a list showing number, customer, status, total and due date, a form to create an invoice with line items, and send and print buttons.

## Module 5: payments

- `POST /api/invoices/:id/payments` `{amount, method?, date?}` -> 201 `{id, invoiceId, amount, method, date}`; `date` defaults to today. Invoice not found 404. A draft invoice -> 409. `amount` <= 0, not a number, or above the current balance -> 400.
- `GET /api/invoices/:id/payments` -> array, oldest first.
- Partial payments are allowed. After each payment the invoice `paid` and `balance` update. When the balance reaches 0 the status becomes `paid`. A partly paid invoice stays `sent` (or `overdue` when past due).
- UI: the invoice screen lists payments and has a form to record one.

## Module 6: dashboard

- `GET /api/dashboard` -> `{revenueByMonth, unpaidTotal, topCustomers, invoiceCounts}`.
- `revenueByMonth`: array of `{month: "YYYY-MM", revenue}` of payments received, grouped by payment date, oldest month first.
- `unpaidTotal`: sum of `balance` over invoices that are sent or overdue.
- `topCustomers`: up to 5 of `{customerId, name, revenue}` by payments received, highest first.
- `invoiceCounts`: `{draft, sent, paid, overdue}`.
- UI `#/dashboard` (also the default page after sign-in): heading "Dashboard", the unpaid total as text, the top customers, and a revenue-by-month bar chart drawn as inline `<svg>` or `<canvas>`.

## Module 7: activity log

- `GET /api/activity` (admin only, staff gets 403) -> array of `{id, at, user, action, entity, entityId, summary}`, newest first. `at` is an ISO timestamp, `user` the username, `summary` a readable sentence naming the record (customer name, product name, invoice number).
- `action` values: `login`, `user.create`, `invite.accept`, `customer.create`, `customer.update`, `customer.delete`, `product.create`, `product.update`, `product.delete`, `invoice.create`, `invoice.update`, `invoice.send`, `invoice.delete`, `payment.create`. `entity` is one of `user`, `customer`, `product`, `invoice`, `payment`.
- `?entity=customer` filters, `?limit=n` caps the count.
- UI `#/activity`: heading "Activity", a list of entries with time, user and summary.

## Module 8: shared layout, navigation, responsive and keyboard use

- `GET /` serves the app with `<meta name="viewport" content="width=device-width, initial-scale=1">`.
- Signed out: only a sign-in form with labelled Username and Password inputs and a "Sign in" button.
- Signed in: a `<header>`, a `<nav>` with links Dashboard, Customers, Products, Invoices, Activity (hash routes above) and a `<main>`. Every page has one `<h1>` with its name. The header shows the signed-in username and role and a "Log out" button. Pages for modules not built yet may show a short "coming soon" panel but the links and headings must exist.
- At 1280 px wide the nav links are visible. At 375 px wide the nav is either visible or behind a button with `aria-expanded` that reveals it. No sideways scrolling on any page at 375 px (tables scroll inside their own container).
- Keyboard: everything reachable with Tab, a clearly visible focus ring, labelled inputs, sufficient contrast.

## Module 9: tests, seed data and docs

- Automated tests that run with the Test command (Node's built-in `node:test` is fine) and pass. Cover auth and roles, and the API of every module that exists: customers, products, invoice math and numbering, payments and status.
- The Seed command loads demo data into `DATA_DIR` and exits 0. It is safe to run on an empty or already-used data directory and safe to run twice (no duplicate users or records). It leaves the `admin` user, adds a staff user `staff` with password `staff-pass-1`, and for the modules that exist: at least 6 customers (with tags), 6 products (at least one low on stock), 4 invoices (one draft, one sent, one paid, one overdue) and at least one partial payment.
- The `README.md` has the four command lines above and short sections: what the app is, how to run it, default logins, the data layout.
