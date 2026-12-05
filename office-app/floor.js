(function () {
  'use strict';
  var S = (window.OfficeScreens = window.OfficeScreens || {});
  var picked = null;     // picked worker id, survives re-renders
  var drafts = {};       // steer text per worker, survives re-renders

  var css = [
    '.fl{display:grid;gap:12px;grid-template-columns:minmax(0,1fr) 300px;align-items:start}',
    '@media (max-width:820px){.fl{grid-template-columns:1fr}}',
    '.fl-rooms{display:grid;gap:12px;grid-template-columns:repeat(2,minmax(0,1fr))}',
    '@media (max-width:520px){.fl-rooms{grid-template-columns:1fr}}',
    '.fl-room{position:relative;border:2px solid var(--ink);background:var(--paper-2);min-height:200px;display:flex;flex-direction:column;overflow:hidden}',
    '.fl-room.wide{grid-column:1/-1;min-height:150px}',
    '.fl-bg{position:absolute;inset:0;width:100%;height:100%;opacity:.55;pointer-events:none}',
    '.fl-name{position:relative;margin:0;padding:4px 10px;font-size:12px;letter-spacing:.1em;text-transform:uppercase;background:var(--ink);color:var(--paper);display:flex;justify-content:space-between}',
    '.fl-people{position:relative;display:flex;flex-wrap:wrap;gap:8px;padding:12px;align-items:flex-end;flex:1}',
    '.fl-none{position:relative;margin:0;padding:0 12px 12px;font-size:12px;opacity:.6}',
    '.fl-spot{display:flex;flex-direction:column;align-items:center;position:relative}',
    '.fl-desk{display:block;margin-bottom:-26px}',
    '.fl-p{position:relative;min-width:56px;min-height:44px;padding:2px 6px 0;border:2px solid transparent;background:transparent;color:var(--ink);font:inherit;font-size:12px;cursor:pointer;display:flex;flex-direction:column;align-items:center}',
    '.fl-p:hover{background:var(--green-lt)}',
    '.fl-p:focus-visible{outline:3px solid var(--green-dk);outline-offset:1px}',
    '.fl-p[aria-pressed=true]{border-color:var(--ink);background:var(--paper);box-shadow:3px 3px 0 var(--ink)}',
    '.fl-p svg{display:block;image-rendering:pixelated}',
    '.fl-p.typing svg,.fl-p.waiting svg{animation:fl-bob 1s steps(2) infinite}',
    '@keyframes fl-bob{50%{transform:translateY(-2px)}}',
    '@media (prefers-reduced-motion:reduce){.fl-p svg{animation:none!important}}',
    '.fl-side{position:sticky;top:8px}',
    '.fl-side h2{margin:0 0 6px}',
    '.fl-dl{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;margin:8px 0;font-size:14px}',
    '.fl-dl dt{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--green-dk)}',
    '.fl-dl dd{margin:0}',
    '.fl-lab{display:block;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--green-dk);margin:10px 0 4px}',
    '.fl-ta{width:100%;min-height:72px;padding:8px 10px;font:inherit;background:var(--paper);color:var(--ink);border:2px solid var(--ink);resize:vertical}',
    '.fl-ta:focus-visible{outline:3px solid var(--green-dk);outline-offset:-3px}',
    '.fl-menu{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}',
    '.fl-menu .btn,.fl-side .btn{min-height:44px}'
  ].join('\n');

  function ensureCss() {
    if (document.getElementById('of-floor-css')) return;
    var st = document.createElement('style'); st.id = 'of-floor-css'; st.textContent = css;
    document.head.appendChild(st);
  }
  var NS = 'http://www.w3.org/2000/svg';
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function use(id, w, h, cls) {
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('width', w); s.setAttribute('height', h);
    s.setAttribute('viewBox', '0 0 ' + (w / (cls === 'big' ? 2 : 1)) + ' ' + (h / (cls === 'big' ? 2 : 1)));
    s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
    var u = document.createElementNS(NS, 'use');
    u.setAttribute('href', 'sprites.svg#' + id);
    s.appendChild(u);
    return s;
  }
  // Tiled floor drawn from a sprite symbol, behind the room.
  function floorBg(id, tw, th, key) {
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('class', 'fl-bg'); s.setAttribute('aria-hidden', 'true');
    s.setAttribute('shape-rendering', 'crispEdges');
    var d = document.createElementNS(NS, 'defs'), p = document.createElementNS(NS, 'pattern');
    p.setAttribute('id', 'flp-' + key); p.setAttribute('width', tw * 2); p.setAttribute('height', th * 2);
    p.setAttribute('patternUnits', 'userSpaceOnUse');
    var g = document.createElementNS(NS, 'g'); g.setAttribute('transform', 'scale(2)');
    var u = document.createElementNS(NS, 'use'); u.setAttribute('href', 'sprites.svg#' + id);
    g.appendChild(u); p.appendChild(g); d.appendChild(p);
    var r = document.createElementNS(NS, 'rect');
    r.setAttribute('width', '100%'); r.setAttribute('height', '100%'); r.setAttribute('fill', 'url(#flp-' + key + ')');
    s.appendChild(d); s.appendChild(r);
    return s;
  }

  var ROOMS = [
    { key: 'mdr', name: 'MDR desks', floor: 'floor-work', tw: 32, th: 32, none: 'Nobody at a desk.' },
    { key: 'head', name: 'Head office', floor: 'floor-head', tw: 80, th: 16, none: 'Nobody waiting.', wide: true },
    { key: 'well', name: 'Wellness', floor: 'floor-reviewer', tw: 32, th: 32, none: 'No one in review.' },
    { key: 'brk', name: 'Break room', floor: 'floor-break', tw: 32, th: 32, none: 'Nobody on break.' }
  ];

  function roomFor(w, items) {
    var it = w.item ? items[w.item] : null;
    if (!it) return 'head';
    if (it.status === 'doing') return 'mdr';
    if (it.status === 'review') return 'well';
    if (it.status === 'rework' || (it.status === 'todo' && Number(it.rework) > 0)) return 'brk';
    return 'head';
  }

  function sendSteer(send, w, it, ta, fb) {
    var text = ta.value.trim();
    if (!text) { fb.textContent = 'Type a note first.'; ta.focus(); return; }
    send({ type: 'steer', to: w.id, item: it ? it.id : null, text: text });
    drafts[w.id] = ''; ta.value = ''; fb.textContent = 'Sent to ' + (w.label || w.id) + '.';
  }

  function panel(root, state, send, w, items) {
    var side = el('section', 'card fl-side');
    side.setAttribute('aria-label', 'Selected person');
    if (!w) {
      side.appendChild(el('h2', '', 'Nobody picked'));
      side.appendChild(el('p', 'muted', 'Pick a person on the floor to see their work, steer them or open a chat.'));
      return side;
    }
    var it = w.item ? items[w.item] : null;
    side.appendChild(el('h2', '', w.label || w.id));
    var dl = el('dl', 'fl-dl');
    [['Role', w.role || '-'], ['Item', it ? it.id + ' ' + (it.title || '') : 'none'],
     ['Status', it ? it.status + (it.rework ? ' (rework ' + it.rework + ')' : '') : (w.state || 'idle')],
     ['Tier', it ? (it.tier || '-') : '-']].forEach(function (r) {
      dl.appendChild(el('dt', '', r[0])); dl.appendChild(el('dd', '', r[1]));
    });
    side.appendChild(dl);

    var id = 'fl-steer-' + w.id;
    var lab = el('label', 'fl-lab', 'Steer ' + (w.label || w.id)); lab.htmlFor = id;
    var ta = el('textarea', 'fl-ta'); ta.id = id; ta.rows = 3;
    ta.placeholder = it ? 'A note for ' + it.id : 'A note for them';
    ta.value = drafts[w.id] || '';
    ta.addEventListener('input', function () { drafts[w.id] = ta.value; });
    var fb = el('p', 'muted of-meta'); fb.setAttribute('role', 'status');
    ta.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); sendSteer(send, w, it, ta, fb); }
    });
    var go = el('button', 'btn', 'Send steer'); go.type = 'button';
    go.addEventListener('click', function () { sendSteer(send, w, it, ta, fb); });
    side.appendChild(lab); side.appendChild(ta);

    var menu = el('div', 'fl-menu'); menu.setAttribute('role', 'group'); menu.setAttribute('aria-label', 'Actions for ' + (w.label || w.id));
    menu.appendChild(go);
    var chat = el('button', 'btn alt', 'Open chat'); chat.type = 'button';
    chat.addEventListener('click', function () { send({ type: 'open-chat', to: w.id, item: it ? it.id : null }); });
    menu.appendChild(chat);
    if (state.run && state.run.phase === 'approve') {
      var ap = el('button', 'btn warn', 'Approve plan'); ap.type = 'button';
      ap.addEventListener('click', function () { send({ type: 'approve', to: w.id, item: it ? it.id : null }); });
      menu.appendChild(ap);
    }
    side.appendChild(menu); side.appendChild(fb);
    return side;
  }

  S.floor = function (root, state, send) {
    ensureCss();
    var workers = (state && state.workers) || [];
    var items = {};
    ((state && state.items) || []).forEach(function (i) { items[i.id] = i; });
    if (picked && !workers.some(function (w) { return w.id === picked; })) picked = null;

    var wrap = el('div', 'fl');
    var rooms = el('div', 'fl-rooms');
    rooms.setAttribute('role', 'group'); rooms.setAttribute('aria-label', 'Office floor');
    var btns = [];
    var by = {};
    workers.forEach(function (w) { (by[roomFor(w, items)] = by[roomFor(w, items)] || []).push(w); });

    ROOMS.forEach(function (r) {
      var room = el('section', 'fl-room' + (r.wide ? ' wide' : ''));
      room.setAttribute('aria-label', r.name);
      var list = by[r.key] || [];
      room.appendChild(floorBg(r.floor, r.tw, r.th, r.key));
      room.appendChild(el('h3', 'fl-name')).appendChild(document.createTextNode(r.name));
      room.firstChild.nextSibling.appendChild(el('span', '', String(list.length)));
      var people = el('div', 'fl-people');
      list.forEach(function (w) {
        var it = w.item ? items[w.item] : null;
        var spot = el('div', 'fl-spot');
        if (r.key === 'mdr') { var dk = use('prop-work-desk', 48, 28); dk.setAttribute('class', 'fl-desk'); spot.appendChild(dk); }
        var b = el('button', 'fl-p ' + (w.state || ''));
        b.type = 'button'; b.dataset.id = w.id;
        b.setAttribute('aria-pressed', picked === w.id ? 'true' : 'false');
        b.setAttribute('aria-label', (w.label || w.id) + ', ' + (w.role || 'worker') + ', ' + r.name + (it ? ', ' + it.id + ' ' + it.status : ', idle'));
        var role = /^(analyst|builder|designer|head|manager|marketer|researcher|reviewer|writer)$/.test(w.role) ? w.role : 'builder';
        b.appendChild(use('sp-' + role + '-front', 48, 64, 'big'));
        b.appendChild(el('span', '', w.label || w.id));
        b.addEventListener('click', function () { pick(w.id); });
        btns.push(b);
        spot.appendChild(b);
        people.appendChild(spot);
      });
      room.appendChild(people);
      if (!list.length) room.appendChild(el('p', 'fl-none', r.none));
      rooms.appendChild(room);
    });

    function pick(id) {
      picked = picked === id ? null : id;
      render(id);
    }
    // Arrow keys move between people in reading order.
    rooms.addEventListener('keydown', function (e) {
      var i = btns.indexOf(document.activeElement), n = -1;
      if (i < 0) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = (i + 1) % btns.length;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = (i + btns.length - 1) % btns.length;
      if (n >= 0) { e.preventDefault(); btns[n].focus(); }
    });

    function render(focusId) {
      root.textContent = '';
      S.floor(root, state, send);
      if (focusId) { var b = root.querySelector('.fl-p[data-id="' + focusId + '"]'); if (b) b.focus(); }
    }

    wrap.appendChild(rooms);
    if (!workers.length) rooms.appendChild(el('p', 'muted', 'No workers on the floor yet.'));
    wrap.appendChild(panel(root, state || {}, send, workers.filter(function (w) { return w.id === picked; })[0], items));
    root.appendChild(wrap);
  };
})();
