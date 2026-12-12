# Brief

Build a 4-page responsive website for a fictional bike-repair shop. Invent the name, address and prices.

Pages, as plain files in this folder (no build step, no frameworks, no npm install):

- `index.html` (home)
- `services.html`
- `prices.html`
- `contact.html`

Requirements:

- Every page links to the other three through a shared navigation, and the current page is marked.
- Every page has `<meta name="viewport" content="width=device-width, initial-scale=1">`, a title, a `lang` attribute, one `h1`, and landmarks (`header`, `nav`, `main`, `footer`).
- Responsive: no sideways scrolling at a 375 px wide phone screen, and a good layout at 1280 px.
- Accessible: sufficient colour contrast, visible focus styles, alt text on images, labels tied to inputs.
- The contact page has a form with name, email and message fields, all required. Validate on the client with JavaScript: show an error message next to each invalid field and do not submit while any field is invalid. A valid submit shows a thank-you message.
- Styling in a shared CSS file and behaviour in a small JS file are fine. Do not load anything from external http(s) servers, except web fonts.
