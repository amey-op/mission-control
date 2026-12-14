# PHASE//SHIFT showcase site

Build a static festival site with plain HTML, CSS and JavaScript. Use no build step, frameworks or npm dependencies. The site may make external requests only for web fonts. Make the visuals with CSS, inline SVG or canvas. Use no image files or stock photos.

You will be asked to build some modules at a time; build only the ones asked for. Nav links to pages not built yet may point to files that do not exist yet.

Be bold within these bounds. Do not add content or features beyond the brief. Only palette, typography (at most two font families), layout, motion and transitions are free. Choose exactly one signature visual effect and share it across all five pages.

Module 1 owns `index.html` and all shared parts, including the header, navigation, footer, shared stylesheet, signature effect script and design tokens. File names and folder layout are your choice, and you may split the work into as many files as you like. Modules 2–5 reuse those shared parts and write only their own HTML and optional page-specific CSS and JavaScript. They must not edit shared files or other pages.

In Module 1, replace the placeholders below with runnable commands. The Start command serves the static files and keeps running. The Test command runs your smoke checks and exits nonzero on failure.

```
Start command: `<command that serves the site>`
Test command: `<command that runs the smoke checks>`
```

## Every page

Across the five modules, create exactly the five HTML files listed below. Every page has a viewport meta tag with `width=device-width`, a single `h1`, a shared header and navigation, and a shared footer. Put these links in the navigation in this order.

| Label | Target |
| --- | --- |
| Home | `index.html` |
| Lineup | `lineup.html` |
| Experience | `experience.html` |
| Gallery | `gallery.html` |
| Tickets | `tickets.html` |

The footer reads **PHASE//SHIFT**. Keep keyboard focus visible, honour `prefers-reduced-motion` and prevent horizontal scrolling at 375 px. Use the copy below verbatim, including headings, labels and the listed order. Each individual act, installation, gallery piece and ticket tier has its own element with a `data-item` attribute.

## Module 1 — `index.html` and shared parts

Use **PHASE//SHIFT** as the `h1`. Show this introduction, date and venue.

> A three-night audiovisual festival of light, sound and generative art inside a decommissioned geothermal power station near Reykjavík.

- 12-14 March 2027
- Hellisheiði Power Hall, 816 Ölfus, Iceland

Use **Manifesto** as the heading above this paragraph.

> We gather where the earth once turned heat into power. For three nights, light and sound give the station a different pulse. Bring your attention and see what changes when we listen together.

## Module 2 — `lineup.html`

Use `css/lineup.css` and `js/lineup.js` for page-specific styles and scripts if needed.

Use **Lineup** as the `h1`. Group the eight acts under **Night 1**, **Night 2** and **Night 3**.

| Night | Act | Description |
| --- | --- | --- |
| Night 1 | Basalt Choir | Voices and low oscillators ring through the turbine hall. |
| Night 1 | Vena Flux | Broken rhythms move in lockstep with strips of cold light. |
| Night 1 | Silt Index | Tape loops turn field recordings of glacial rivers into a live score. |
| Night 2 | Morrow Array | Modular synths drive a wall of shifting geometric forms. |
| Night 2 | Rúna Veil | Bowed metal and breath trace a slow arc through the room. |
| Night 2 | Tidal Relay | Dub bass and scattered percussion pass between opposing speaker stacks. |
| Night 3 | Glass Current | A laser lattice changes shape with each struck note. |
| Night 3 | Null Fjord | A live code set sends a wash of colour across the hall as the final tones fade. |

## Module 3 — `experience.html`

Use `css/experience.css` and `js/experience.js` for page-specific styles and scripts if needed.

Use **Experience** as the `h1`. Show these four installations.

| Installation | Description |
| --- | --- |
| Pressure Field | A low drone changes pitch as visitors move between suspended pipes. |
| Heat Trace | Bands of light follow the path that steam once took across the ceiling. |
| Dark Reservoir | A shallow mirror doubles a constellation of slowly dimming lights. |
| Relay Room | Brass contacts click in overlapping patterns inside a glass cabinet. |

## Module 4 — `gallery.html`

Use `css/gallery.css` and `js/gallery.js` for page-specific styles and scripts if needed.

Use **Gallery** as the `h1`. Show these eight pieces with a CSS, inline SVG or canvas visual for each.

| Title | Artist | Caption |
| --- | --- | --- |
| Fault Line | Íris Lund | A split grid opens around a seam of red. |
| Aftersteam | Niko Voss | White threads unravel across a slate field. |
| Cold Loop | Edda Mare | Two overlapping rings drift out of sync. |
| Return Signal | Sora Vale | A faint waveform bends back into its source. |
| Mineral Bloom | Mika Sol | Branching forms grow outward from a point of bright amber. |
| Night Survey | Elin Orr | Sparse marks chart the edges of an unlit hall. |
| Phase Map | Taro Ives | Parallel bands meet in a field of interference. |
| Last Ember | Asa Kade | A single point of light breaks into a scattered field. |

## Module 5 — `tickets.html`

Use `css/tickets.css` and `js/tickets.js` for page-specific styles and scripts if needed.

Use **Tickets** as the `h1`. Show these three tiers with two perks each.

| Tier | Price | Perk 1 | Perk 2 |
| --- | --- | --- | --- |
| Single Night | 9,900 ISK | One night of entry | All four installations |
| Three Nights | 24,900 ISK | All three nights | All four installations |
| Hall Pass | 34,900 ISK | All three nights | Priority entry |

Show these details.

- 12-14 March 2027
- Doors 20:00-04:00
- Hellisheiði Power Hall, 816 Ölfus, Iceland
- Capacity 3,000 per night
- hello@phaseshift.is

Under **Ticket enquiry**, include a form with the visible labels **Name**, **Email**, **Message** and **Tier**. Require all four fields. Use an email input with `type="email"` and a select with **Choose a tier** as the empty option followed by the three tier names in order. Use **Send enquiry** for the submit button. The browser must reject incomplete forms and malformed email addresses. On a valid submission, stay on the page and show **Enquiry validated.** No form data is sent to a server.
