// L1 gate. Usage: node check.js [folder]  (default: current folder). No dependencies.
const fs = require('fs');
const path = require('path');
const dir = path.resolve(process.argv[2] || process.cwd());
const fails = [];
const fail = (m) => fails.push(m);
const PAGES = ['index.html', 'services.html', 'prices.html', 'contact.html'];
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
const exists = (f) => { try { return fs.statSync(path.join(dir, f)).isFile(); } catch { return false; } };

const html = {};
for (const p of PAGES) {
  if (!exists(p)) fail(`missing page ${p}`);
  else html[p] = read(p);
}

function attrs(tag) {
  const out = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m;
  const body = tag.replace(/^<\s*[a-zA-Z0-9]+/, '').replace(/\/?>$/, '');
  while ((m = re.exec(body))) out[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  return out;
}
const tags = (src, name) => src.match(new RegExp(`<${name}\\b[^>]*>`, 'gi')) || [];

for (const [p, src] of Object.entries(html)) {
  const viewport = tags(src, 'meta').some((t) => {
    const a = attrs(t);
    return (a.name || '').toLowerCase() === 'viewport' && /width\s*=\s*device-width/i.test(a.content || '');
  });
  if (!viewport) fail(`${p}: missing meta viewport with width=device-width`);

  // internal links and local resources resolve
  const refs = [];
  for (const t of tags(src, 'a')) { const a = attrs(t); if (a.href !== undefined) refs.push(['href', a.href]); }
  for (const t of tags(src, 'link')) { const a = attrs(t); if (a.href !== undefined) refs.push(['href', a.href]); }
  for (const n of ['script', 'img', 'source', 'iframe']) {
    for (const t of tags(src, n)) { const a = attrs(t); if (a.src !== undefined) refs.push(['src', a.src]); }
  }
  for (const [kind, ref] of refs) {
    if (!ref || /^(mailto:|tel:|javascript:|data:)/i.test(ref)) continue;
    if (/^(https?:)?\/\//i.test(ref)) continue; // external handled below
    const [file, hash] = ref.split('#');
    const target = file === '' ? p : path.posix.normalize(file.split('?')[0].replace(/^\.\//, ''));
    if (!exists(target)) { fail(`${p}: ${kind} "${ref}" does not resolve`); continue; }
    if (hash && target.endsWith('.html') && file !== undefined) {
      const dst = read(target);
      if (!new RegExp(`\\bid\\s*=\\s*["']${hash.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`).test(dst)) fail(`${p}: anchor "${ref}" has no matching id`);
    }
  }
  // each page links to the others
  for (const other of PAGES) {
    if (other === p) continue;
    const linked = tags(src, 'a').some((t) => {
      const h = (attrs(t).href || '').split('#')[0].split('?')[0].replace(/^\.\//, '').replace(/^\//, '');
      return h === other || (other === 'index.html' && (h === '' || h === './' || h === '/'));
    });
    if (!linked) fail(`${p}: no link to ${other}`);
  }

  // no external http resources except fonts
  const ext = [];
  for (const t of tags(src, 'link')) {
    const a = attrs(t);
    if (/^(https?:)?\/\//i.test(a.href || '')) {
      const font = /fonts\.(googleapis|gstatic)\.com|use\.typekit\.net|fonts\.bunny\.net/i.test(a.href) || /^(preconnect|dns-prefetch)$/i.test(a.rel || '') || /font/i.test(a.as || '');
      if (!font) ext.push(a.href);
    }
  }
  for (const n of ['script', 'img', 'source', 'iframe', 'video', 'audio']) {
    for (const t of tags(src, n)) { const a = attrs(t); if (/^(https?:)?\/\//i.test(a.src || '')) ext.push(a.src); }
  }
  for (const m of src.matchAll(/url\(\s*["']?((?:https?:)?\/\/[^)"']+)/gi)) if (!/\.(woff2?|ttf|otf|eot)(\?|$)/i.test(m[1]) && !/fonts\.(googleapis|gstatic)\.com/i.test(m[1])) ext.push(m[1]);
  for (const e of ext) fail(`${p}: external resource ${e}`);
}

// local CSS files: no external non-font url() or @import
for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
  if (!f.endsWith('.css')) continue;
  const css = read(f);
  for (const m of css.matchAll(/(?:url\(\s*["']?|@import\s+(?:url\(\s*)?["'])((?:https?:)?\/\/[^)"']+)/gi)) {
    if (!/\.(woff2?|ttf|otf|eot)(\?|$)/i.test(m[1]) && !/fonts\.(googleapis|gstatic)\.com/i.test(m[1])) fail(`${f}: external resource ${m[1]}`);
  }
}

// contact form
if (html['contact.html']) {
  const src = html['contact.html'];
  const form = src.match(/<form\b[\s\S]*?<\/form>/i);
  if (!form) fail('contact.html: no <form>');
  else {
    const f = form[0];
    const fields = [...tags(f, 'input'), ...tags(f, 'textarea'), ...tags(f, 'select')].map(attrs)
      .filter((a) => !['submit', 'button', 'hidden', 'reset'].includes((a.type || '').toLowerCase()));
    const has = (re) => fields.find((a) => re.test(`${a.name || ''} ${a.id || ''} ${a.type || ''}`));
    const name = has(/name/i), email = has(/email/i), msg = has(/message|comment|enquiry|inquiry|details/i);
    if (!name) fail('contact form: no name field');
    if (!email) fail('contact form: no email field');
    else if ((email.type || '').toLowerCase() !== 'email') fail('contact form: email field is not type=email');
    if (!msg) fail('contact form: no message field');
    for (const [label, fld] of [['name', name], ['email', email], ['message', msg]]) {
      if (fld && fld.required === undefined && !/true/i.test(fld['aria-required'] || '')) fail(`contact form: ${label} field is not required`);
      if (fld && fld.id && !new RegExp(`<label\\b[^>]*\\bfor\\s*=\\s*["']${fld.id}["']`, 'i').test(f)) fail(`contact form: ${label} field has no <label for>`);
    }
    // client-side validation: JS that handles submit/validation and writes error text
    const scripts = [...src.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
    for (const t of tags(src, 'script')) {
      const s = attrs(t).src;
      if (s && !/^(https?:)?\/\//i.test(s) && exists(s.replace(/^\.\//, ''))) scripts.push(read(s.replace(/^\.\//, '')));
    }
    const js = scripts.join('\n');
    const handles = /addEventListener\(\s*['"](submit|input|blur|change)['"]|\bonsubmit\b|\.checkValidity\(|\.validity\b|setCustomValidity|\.test\(/.test(js);
    const showsErr = /textContent|innerText|innerHTML|setCustomValidity|reportValidity|classList|aria-invalid|\.hidden/.test(js);
    const prevents = /preventDefault\(/.test(js) || /reportValidity|setCustomValidity/.test(js);
    if (!js.trim()) fail('contact.html: no JavaScript for client-side validation');
    else {
      if (!handles) fail('contact form: JS does not handle submit/input validation');
      if (!showsErr) fail('contact form: JS does not show error messages');
      if (!prevents) fail('contact form: JS never blocks an invalid submit');
    }
    if (!/aria-live|role\s*=\s*["']alert["']|class\s*=\s*["'][^"']*error|id\s*=\s*["'][^"']*error/i.test(f + js)) fail('contact form: no error message element');
  }
}

if (fails.length) {
  console.error(`L1 check FAILED (${fails.length}):`);
  for (const m of fails) console.error(' - ' + m);
  process.exit(1);
}
console.log('L1 check passed');
