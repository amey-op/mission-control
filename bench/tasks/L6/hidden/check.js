// L6 gate. Usage: node check.js [folder] [--modules 1,2,3] (default: all five modules).
// Set BROWSER to override Chrome/Edge discovery. Exits 1 on any failed check.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('node:http');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');

const pages = {
  'index.html': ['Home', 'PHASE//SHIFT'],
  'lineup.html': ['Lineup', 'Lineup'],
  'experience.html': ['Experience', 'Experience'],
  'gallery.html': ['Gallery', 'Gallery'],
  'tickets.html': ['Tickets', 'Tickets'],
};
const pageFiles = Object.keys(pages);
const ALL = pageFiles.map((_, index) => index + 1);
const argv = process.argv.slice(2);
let modArg = null;
const posArgs = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--modules') modArg = argv[++i] || '';
  else if (argv[i].startsWith('--modules=')) modArg = argv[i].slice(10);
  else posArgs.push(argv[i]);
}
const selected = modArg === null ? ALL : [...new Set(modArg.split(',').map((x) => parseInt(x, 10)).filter((n) => ALL.includes(n)))].sort((a, b) => a - b);
if (!selected.length) { console.log('no valid modules in --modules ' + modArg); process.exit(2); }
const folder = path.resolve(posArgs[0] || process.cwd());
const dates = '12-14 March 2027';
const venue = 'Hellisheiði Power Hall, 816 Ölfus, Iceland';
const homeCopy = [
  'A three-night audiovisual festival of light, sound and generative art inside a decommissioned geothermal power station near Reykjavík.',
  dates, venue, 'Manifesto',
  'We gather where the earth once turned heat into power. For three nights, light and sound give the station a different pulse. Bring your attention and see what changes when we listen together.',
];
const ticketCopy = [dates, 'Doors 20:00-04:00', venue, 'Capacity 3,000 per night', 'hello@phaseshift.is', 'Ticket enquiry'];
const items = {
  'lineup.html': [
    ['Basalt Choir', 'Voices and low oscillators ring through the turbine hall.'],
    ['Vena Flux', 'Broken rhythms move in lockstep with strips of cold light.'],
    ['Silt Index', 'Tape loops turn field recordings of glacial rivers into a live score.'],
    ['Morrow Array', 'Modular synths drive a wall of shifting geometric forms.'],
    ['Rúna Veil', 'Bowed metal and breath trace a slow arc through the room.'],
    ['Tidal Relay', 'Dub bass and scattered percussion pass between opposing speaker stacks.'],
    ['Glass Current', 'A laser lattice changes shape with each struck note.'],
    ['Null Fjord', 'A live code set sends a wash of colour across the hall as the final tones fade.'],
  ],
  'experience.html': [
    ['Pressure Field', 'A low drone changes pitch as visitors move between suspended pipes.'],
    ['Heat Trace', 'Bands of light follow the path that steam once took across the ceiling.'],
    ['Dark Reservoir', 'A shallow mirror doubles a constellation of slowly dimming lights.'],
    ['Relay Room', 'Brass contacts click in overlapping patterns inside a glass cabinet.'],
  ],
  'gallery.html': [
    ['Fault Line', 'Íris Lund', 'A split grid opens around a seam of red.'],
    ['Aftersteam', 'Niko Voss', 'White threads unravel across a slate field.'],
    ['Cold Loop', 'Edda Mare', 'Two overlapping rings drift out of sync.'],
    ['Return Signal', 'Sora Vale', 'A faint waveform bends back into its source.'],
    ['Mineral Bloom', 'Mika Sol', 'Branching forms grow outward from a point of bright amber.'],
    ['Night Survey', 'Elin Orr', 'Sparse marks chart the edges of an unlit hall.'],
    ['Phase Map', 'Taro Ives', 'Parallel bands meet in a field of interference.'],
    ['Last Ember', 'Asa Kade', 'A single point of light breaks into a scattered field.'],
  ],
  'tickets.html': [
    ['Single Night', '9,900 ISK', 'One night of entry', 'All four installations'],
    ['Three Nights', '24,900 ISK', 'All three nights', 'All four installations'],
    ['Hall Pass', '34,900 ISK', 'All three nights', 'Priority entry'],
  ],
};

const results = [];
function check(mod, description, ok, detail = '') {
  results.push({ mod, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} [m${mod}] ${description}${!ok && detail ? ` - ${detail}` : ''}`);
  return ok;
}

function filesIn(folder) {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
    if (!entry.isDirectory()) return [entry.name];
    if (['.git', '.bench'].includes(entry.name)) return [];
    return filesIn(path.join(folder, entry.name)).map(file => `${entry.name}/${file}`);
  });
}

function findBrowser() {
  const candidates = [process.env.BROWSER];
  if (process.platform === 'win32') {
    for (const base of [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean)) {
      candidates.push(path.join(base, 'Google/Chrome/Application/chrome.exe'), path.join(base, 'Microsoft/Edge/Application/msedge.exe'));
    }
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
  } else {
    for (const browser of ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge']) candidates.push(`/usr/bin/${browser}`);
  }
  return candidates.filter(Boolean).find(file => fs.statSync(file, { throwIfNoEntry: false })?.isFile());
}

const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.woff': 'font/woff', '.woff2': 'font/woff2',
};

async function withServer(folder, files, run) {
  const server = createServer((req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      const file = pathname === '/' ? 'index.html' : pathname.slice(1);
      if (!['GET', 'HEAD'].includes(req.method) || !files.has(file)) {
        res.writeHead(404).end();
        return;
      }
      const contents = fs.readFileSync(path.join(folder, file));
      res.writeHead(200, { 'Content-Type': mime[path.extname(file).toLowerCase()] || 'application/octet-stream' });
      res.end(req.method === 'HEAD' ? undefined : contents);
    } catch {
      res.writeHead(404).end();
    }
  });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

async function withPage(exe, run) {
  const tempRoot = fs.realpathSync(os.tmpdir());
  const profile = fs.mkdtempSync(path.join(tempRoot, 'l6-chrome-'));
  const browser = spawn(exe, ['--headless=new', '--no-sandbox', '--no-first-run', '--enable-unsafe-swiftshader',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  let ws;
  try {
    const socketUrl = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('browser did not start')), 15000);
      let stderr = '';
      browser.stderr.on('data', chunk => {
        stderr = (stderr + chunk).slice(-4000);
        const match = stderr.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/\S+)/);
        if (match) { clearTimeout(timer); resolve(match[1]); }
      });
      browser.once('error', error => { clearTimeout(timer); reject(error); });
      browser.once('exit', code => { clearTimeout(timer); reject(new Error(`browser exited (${code})`)); });
    });
    ws = new WebSocket(socketUrl);
    await once(ws, 'open', { signal: AbortSignal.timeout(5000) });
    let id = 0;
    const pending = new Map();
    const requests = [];
    ws.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data);
      if (message.method === 'Network.requestWillBeSent') requests.push(message.params);
      const reply = pending.get(message.id);
      if (!reply) return;
      clearTimeout(reply.timer);
      pending.delete(message.id);
      if (message.error) reply.reject(new Error(message.error.message));
      else reply.resolve(message.result);
    });
    const command = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
      const requestId = ++id;
      const timer = setTimeout(() => {
        pending.delete(requestId);
        reject(new Error(`${method} timed out`));
      }, 8000);
      pending.set(requestId, { resolve, reject, timer });
      ws.send(JSON.stringify({ id: requestId, method, params, sessionId }));
    });
    const { targetId } = await command('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await command('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params) => command(method, params, sessionId);
    const evaluate = async (fn, ...values) => {
      const result = await send('Runtime.evaluate', {
        expression: `(${fn})(${values.map(value => JSON.stringify(value)).join(',')})`, returnByValue: true,
      });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    };
    await send('Network.enable');
    await run({ send, evaluate, requests });
  } finally {
    if (ws?.readyState === WebSocket.OPEN) {
      const exited = once(browser, 'exit', { signal: AbortSignal.timeout(2500) }).catch(() => {});
      ws.send(JSON.stringify({ id: 0, method: 'Browser.close' }));
      await exited;
    }
    ws?.close();
    if (browser.pid && browser.exitCode === null && browser.signalCode === null) {
      const exited = once(browser, 'exit', { signal: AbortSignal.timeout(2500) }).catch(() => {});
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(browser.pid), '/T', '/F'], { stdio: 'ignore' });
      browser.kill();
      await exited;
    }
    if (path.dirname(profile) === tempRoot && fs.realpathSync(profile) === profile) {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }
}

function inspectPage() {
  const clean = text => text.trim().replace(/\s+/g, ' ');
  const text = element => clean(element.textContent || '');
  const headings = [...document.querySelectorAll('h2, h3, h4, h5, h6')];
  return {
    body: text(document.body),
    h1: [...document.querySelectorAll('h1')].map(text),
    viewport: [...document.querySelectorAll('meta[name=viewport i]')].some(meta => /(?:^|[,;])\s*width\s*=\s*device-width\b/i.test(meta.content)),
    header: Boolean(document.querySelector('header')),
    nav: [...document.querySelectorAll('nav a[href]')].filter(link => text(link)).map(link => {
      const url = new URL(link.href);
      return [text(link), url.origin === location.origin ? url.pathname === '/' ? 'index.html' : url.pathname.slice(1) : null];
    }),
    footer: [...document.querySelectorAll('footer')].some(element => text(element) === 'PHASE//SHIFT'),
    items: [...document.querySelectorAll('[data-item]')].map(item => ({
      text: text(item),
      heading: headings.findLast(heading => /^Night [123]$/.test(text(heading)) &&
        (heading.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING))&& text(headings.findLast(heading => /^Night [123]$/.test(text(heading)) && (heading.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING))),
    })),
    forms: document.forms.length,
  };
}

async function checkForm(page, mod) {
  const result = await page.evaluate(tiers => {
    const form = document.forms[0];
    if (!form) return { labels: false };
    const inputs = [...form.elements];
    const control = (label, predicate) => inputs.find(field => predicate(field) &&
      [...(field.labels || [])].some(element => {
        if (!element.getClientRects().length) return false;
        const copy = element.cloneNode(true);
        copy.querySelectorAll('input, select, textarea, button').forEach(child => child.remove());
        return copy.textContent.trim().replace(/\s+/g, ' ') === label;
      }));
    const name = control('Name', field => field.matches('input[type=text], input:not([type])'));
    const email = control('Email', field => field.matches('input[type=email]'));
    const message = control('Message', field => field.matches('textarea, input[type=text]'));
    const tier = control('Tier', field => field.matches('select'));
    const submit = inputs.find(field => field.type === 'submit' && (field.textContent || field.value).trim() === 'Send enquiry');
    if (!name || !email || !message || !tier || !submit) return { labels: false };

    const selectOptions = [...tier.options].map(option => option.text.trim());
    const options = tier.options[0]?.value === '' && JSON.stringify(selectOptions) === JSON.stringify(['Choose a tier', ...tiers]);
    let submission;
    form.addEventListener('submit', event => { submission = event; }, true);
    const fill = (field, value) => {
      field.value = value;
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
    };
    for (const field of [name, email, message, tier]) fill(field, '');
    const required = [name, email, message, tier].every(field => field.validity.valueMissing);
    submit.click();
    const rejectsEmpty = !submission;
    fill(name, 'Test Visitor');
    fill(email, 'invalid-address');
    fill(message, 'Test enquiry');
    if (tier.options[1]) fill(tier, tier.options[1].value);
    submit.click();
    const rejectsMalformed = email.validity.typeMismatch && !submission;
    fill(email, 'visitor@example.com');
    submit.click();
    return { labels: true, options, required, rejectsEmpty, rejectsMalformed, staysLocal: Boolean(submission?.defaultPrevented) };
  }, items['tickets.html'].map(([tier]) => tier));
  check(mod, 'ticket form has four labelled fields, the tier options and a submit button', result.labels && result.options);
  check(mod, 'ticket form rejects missing fields and malformed email', result.required && result.rejectsEmpty && result.rejectsMalformed);
  await delay(150);
  const confirmed = await page.evaluate(() => document.body.textContent.includes('Enquiry validated.'));
  check(mod, 'valid ticket enquiry stays on the page and shows confirmation', result.staysLocal && confirmed);
}

async function loadPage(page, url) {
  const navigation = await page.send('Page.navigate', { url });
  if (navigation.errorText) throw new Error(navigation.errorText);
  const deadline = Date.now() + 10000;
  while (!await page.evaluate(target => location.href === target && document.readyState === 'complete', url)) {
    if (Date.now() >= deadline) throw new Error(`${url} did not finish loading`);
    await delay(50);
  }
}

async function checkPage(page, base, mod, file) {
  const url = `${base}/${file}`;
  const beforePage = page.requests.length;
  const measure = width => page.send('Emulation.setDeviceMetricsOverride', {
    width, height: width === 1280 ? 900 : 844, deviceScaleFactor: 1, mobile: width !== 1280,
  });
  const motion = value => page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
  await motion('no-preference');
  await measure(375);
  await loadPage(page, url);
  const info = await page.evaluate(inspectPage);
  check(mod, `${file} has device-width viewport and one h1`, info.viewport && info.h1.length === 1 && info.h1[0] === pages[file][1]);
  const nav = Object.entries(pages).map(([target, [label]]) => [label, target]);
  check(mod, `${file} has header, five navigation links and footer`, info.header && info.footer &&
    nav.every(([label, target], index) => info.nav[index]?.[0] === label && info.nav[index]?.[1] === target));
  const facts = file === 'index.html' ? homeCopy : file === 'tickets.html' ? ticketCopy : [];
  if (facts.length) check(mod, `${file} has the fixed festival copy`, facts.every(copy => info.body.includes(copy)));
  const expected = items[file] || [];
  check(mod, `${file} has ${expected.length} data-item elements with the expected copy`, info.items.length === expected.length &&
    expected.every((copy, index) => copy.every(part => info.items[index].text.includes(part))));
  if (file === 'lineup.html') {
    const nights = [1, 1, 1, 2, 2, 2, 3, 3].map(number => `Night ${number}`);
    check(mod, 'lineup groups acts under the right night headings', info.items.length === nights.length &&
      info.items.every((item, index) => item.heading === nights[index]));
  }
  if (file === 'tickets.html') check(mod, 'tickets contains exactly one form', info.forms === 1);
  else check(mod, `${file} contains no form`, info.forms === 0);
  for (const width of [375, 390, 1280]) {
    await measure(width);
    const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    check(mod, `${file} at ${width}px: scrollWidth ${scroll}, innerWidth ${inner}`, scroll <= inner && inner === width);
  }
  if (file === 'tickets.html') {
    const beforeForm = page.requests.length;
    await checkForm(page, mod);
    check(mod, 'ticket submission makes no server request', !page.requests.slice(beforeForm).some(({ type }) =>
      ['Document', 'Fetch', 'XHR', 'Ping', 'Other', 'WebSocket'].includes(type)));
  }

  await motion('reduce');
  await loadPage(page, `${url}?reduced-motion`);
  await delay(500);
  const motionReduced = await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches &&
    !document.getAnimations().some(animation => animation.playState === 'running'));
  check(mod, `${file} has no sustained DOM animations with reduced motion`, motionReduced);

  const external = page.requests.slice(beforePage).filter(({ request, type }) => /^(https?|wss?):/i.test(request.url) &&
    new URL(request.url).origin !== base && !['Font', 'Stylesheet'].includes(type));
  check(mod, `${file} makes no external requests beyond fonts and their stylesheets`, external.length === 0,
    external.map(({ request }) => request.url).join(', '));
}

async function main() {
  const files = new Set(filesIn(folder));
  const requestedPages = selected.map(mod => [mod, pageFiles[mod - 1]]);
  const extras = [...files].filter(file => /\.html?$/i.test(file) && !pageFiles.includes(file));
  check(selected[0], 'no extra HTML files', extras.length === 0, extras.join(', '));
  const presentPages = requestedPages.filter(([mod, file]) => check(mod, `${file} exists`,
    files.has(file) && fs.statSync(path.join(folder, file)).isFile()));

  if (selected.includes(1)) {
    const readmeName = [...files].find(file => /^readme\.md$/i.test(file));
    const readme = readmeName ? fs.readFileSync(path.join(folder, readmeName), 'utf8') : '';
    for (const label of ['Start', 'Test']) {
      const match = readme.match(new RegExp('^\\s*[-*]?\\s*\\**' + label + ' command:?\\**\\s*`([^`\\n]+)`', 'im'));
      check(1, `README documents the ${label} command`, Boolean(match?.[1].trim()) && !/^\s*(<|none\s*$)/i.test(match[1]));
    }
    const images = [...files].filter(file => /\.(avif|bmp|gif|ico|jpe?g|png|svgz?|tiff?|webp)$/i.test(file));
    check(1, 'no image files', images.length === 0, images.join(', '));
  }
  if (!presentPages.length) return;
  const browser = findBrowser();
  if (!browser) {
    for (const [mod] of presentPages) check(mod, 'Chrome or Edge available', false, 'set BROWSER to the executable');
    return;
  }
  await withServer(folder, files, base => withPage(browser, async page => {
    for (const [mod, file] of presentPages) {
      try {
        await checkPage(page, base, mod, file);
      } catch (error) {
        check(mod, `${file} browser checks completed`, false, error.message);
      }
    }
  }));
}

main().catch(error => check(selected[0], 'gate completed', false, error.message)).finally(() => {
  console.log('');
  for (const mod of selected) {
    const moduleResults = results.filter(result => result.mod === mod);
    const passed = moduleResults.filter(result => result.ok).length;
    const file = pageFiles[mod - 1];
    console.log(`module ${mod} (${file}): ${passed}/${moduleResults.length} passed${passed === moduleResults.length && passed > 0 ? '' : '  <-- FAIL'}`);
  }
  const passed = results.filter(result => result.ok).length;
  console.log(`TOTAL ${passed}/${results.length} checks passed (modules ${selected.join(',')})`);
  process.exitCode = passed === results.length && passed > 0 ? 0 : 1;
});
