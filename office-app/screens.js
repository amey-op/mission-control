(function () {
  'use strict';
  var S = window.OfficeScreens = window.OfficeScreens || {};

  var css = [
    '.of-grid{display:grid;gap:12px}',
    '.of-tbl{width:100%;border-collapse:collapse;font-size:14px}',
    '.of-tbl th{text-align:left;font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:var(--green-dk);border-bottom:2px solid var(--ink);padding:4px 8px 4px 0}',
    '.of-tbl td{padding:8px 8px 8px 0;border-bottom:1px solid var(--line);vertical-align:top}',
    '.of-tbl td.num,.of-tbl th.num{text-align:right;font-variant-numeric:tabular-nums;padding-right:0;padding-left:8px}',
    '.of-tblwrap{overflow-x:auto}',
    '.of-pill{display:inline-block;padding:0 8px;border:2px solid var(--green);color:var(--green-dk);font-size:12px;text-transform:uppercase;letter-spacing:.08em}',
    '.of-pill.doing{background:var(--green-lt)}.of-pill.done{background:var(--green);color:var(--paper)}',
    '.of-pill.review{border-color:var(--warn);color:var(--warn)}.of-pill.todo{border-style:dashed}',
    '.of-pill.blocked{background:var(--warn);border-color:var(--warn);color:var(--paper)}',
    '.of-row{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--line)}',
    '.of-row:last-child{border-bottom:0}',
    '.of-grow{flex:1 1 220px;min-width:0}',
    '.of-meta{font-size:12px;opacity:.7}',
    '.of-actions{display:flex;flex-wrap:wrap;gap:8px}',
    '.of-dir{border:2px solid var(--ink);padding:10px 12px;background:var(--paper);display:flex;flex-direction:column;gap:8px}',
    '.of-dirs{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}',
    '.of-dir h3{margin:0;font-size:15px}',
    '.of-dir p{margin:0;flex:1}',
    '.of-attn{border-color:var(--warn);box-shadow:4px 4px 0 var(--warn)}',
    '.of-bar{height:12px;border:2px solid var(--ink);background:var(--paper);margin:4px 0}',
    '.of-bar i{display:block;height:100%;background:var(--green)}',
    '.of-bar.hot i{background:var(--warn)}',
    '.of-input{flex:1 1 200px;min-height:44px;padding:0 10px;font:inherit;background:var(--paper);color:var(--ink);border:2px solid var(--ink)}',
    '.of-input:focus-visible{outline:3px solid var(--green-dk);outline-offset:-3px}',
    '.of-empty{padding:8px 0}',
    '.of-line{margin:2px 0}'
  ].join('\n');
  function ensureCss() {
    if (document.getElementById('of-screens-css')) return;
    var st = document.createElement('style'); st.id = 'of-screens-css'; st.textContent = css;
    document.head.appendChild(st);
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function add(p) { for (var i = 1; i < arguments.length; i++) if (arguments[i]) p.appendChild(arguments[i]); return p; }
  function card(title) { var c = el('section', 'card'); if (title) c.appendChild(el('h2', '', title)); return c; }
  function empty(msg) { return el('p', 'muted of-empty', msg); }
  function btn(label, cls, fn, aria) {
    var b = el('button', 'btn' + (cls ? ' ' + cls : ''), label);
    b.type = 'button';
    if (aria) b.setAttribute('aria-label', aria);
    b.addEventListener('click', fn);
    return b;
  }
  function list(v) { return Array.isArray(v) ? v : []; }
  var roles = ['head', 'lead', 'manager', 'builder', 'researcher', 'marketer', 'designer', 'writer', 'analyst', 'reviewer', 'user'];
  function workerLabel(s, id, item, worker) {
    var items = list(s.board || s.items);
    item = item || (worker && items.find(function (it) { return it.id === worker.item; })) ||
      (id && items.find(function (it) { return it.owner === id; }));
    worker = worker || (id && list(s.workers).find(function (w) {
      return w.id === id && (!item || !w.item || w.item === item.id);
    }));
    if (worker && worker.label && worker.label !== id) return worker.label;
    if (item) return item.role || (item.tier ? item.tier + ' worker' : 'worker');
    if (worker && worker.role) return worker.role;
    return roles.indexOf(id) >= 0 ? id : 'worker';
  }
  function num(v) { return Number(v) || 0; }
  function usd(n) { return '$' + num(n).toFixed(2); }
  function tok(n) {
    n = num(n);
    return n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(Math.round(n));
  }
  function ago(t, now) {
    if (!t) return '';
    var s = Math.max(0, Math.round((now - t) / 1000));
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' h ago';
    return Math.floor(s / 86400) + ' d ago';
  }
  function bar(pct, hot) {
    var b = el('div', 'of-bar' + (hot ? ' hot' : ''));
    b.setAttribute('aria-hidden', 'true');
    var i = el('i'); i.style.width = Math.max(0, Math.min(100, pct)) + '%';
    b.appendChild(i); return b;
  }
  function norm(v) { // array, or object map keyed by name, into [{name,...}]
    if (Array.isArray(v)) return v;
    if (v && typeof v === 'object') return Object.keys(v).map(function (k) {
      var o = v[k]; return typeof o === 'object' && o ? Object.assign({ name: k }, o) : { name: k, usd: o };
    });
    return [];
  }

  // ---------- Run ----------
  var PHASES = [
    ['scout', 'Scout'], ['pick', 'Direction'], ['plan', 'Plan'], ['approve', 'Approval'],
    ['build', 'Build'], ['review', 'Review'], ['checks', 'Checks'], ['report', 'Report']
  ];

  function phaseProgress(phase, items) {
    var key = ['integrate', 'integrate-failed'].includes(phase) ? 'checks' : phase;
    var current = PHASES.findIndex(function (row) { return row[0] === key; });
    var list = el('ol', 'of-phase');
    PHASES.forEach(function (row, i) {
      var on = i === current;
      var pct = phase === 'done' || i < current ? 100 : 0;
      var value = pct === 100 ? 'Complete' : 'Pending';
      if (on) {
        value = key === 'pick' ? 'Waiting for your pick' : phase === 'integrate-failed' ? 'Failed' : 'In progress';
        if (items.length && (key === 'build' || key === 'review')) {
          var count = items.filter(function (item) {
            return item.status === 'done' || (key === 'build' && item.status === 'review');
          }).length;
          pct = count / items.length * 100;
          value = count + ' / ' + items.length + (key === 'build' ? ' built' : ' accepted');
        } else {
          pct = phase === 'integrate-failed' ? 0 : null;
        }
      }
      var li = el('li', 'of-phase-step' + (on ? ' on' : ''));
      if (on) li.setAttribute('aria-current', 'step');
      var label = el('span', 'of-phase-label', row[1]);
      var track = el('progress', 'of-phase-track');
      track.max = 100;
      if (pct !== null) track.value = pct;
      track.setAttribute('aria-label', row[1] + ' progress');
      add(li, label, track, el('small', '', value));
      list.appendChild(li);
    });
    return list;
  }

  function directionsOf(s) { return list(s.directions || (s.run && s.run.directions)).slice(0, 3); }
  function planOf(s) { return s.plan || (s.run && s.run.plan) || null; }

  function approvalRows(s) {
    var rows = [];
    var plan = planOf(s);
    if (plan) rows.push({ item: 'plan', title: 'Proposed plan', text: plan.goal || plan.title || plan.summary || (typeof plan === 'string' ? plan : '') });
    var budget = s.budget;
    var over = typeof budget === 'string'
      ? /\b(?:over(?:\s+the)?[\s-]+budget|budget\s+(?:(?:cap|limit)\s+)?(?:exceeded|exhausted|reached)|pace\s+stop|0\s+points left)\b/i.test(budget) ||
        Array.from(budget.matchAll(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s+pts/gi)).some(function (m) { return Number(m[1]) >= Number(m[2]); })
      : budget && (budget.overBudget || (num(budget.capUsd) > 0 && num(budget.usd) >= num(budget.capUsd)));
    if (over) rows.push({
      item: 'budget',
      title: 'Budget limit reached',
      text: typeof budget === 'string' ? budget : budget.capUsd ? usd(budget.usd) + ' spent of ' + usd(budget.capUsd) : ''
    });
    list(s.board || s.items).forEach(function (it) {
      if (it.status !== 'blocked') return;
      rows.push({ item: it.id, to: it.owner, title: it.title || it.id, text: it.notes || 'Worker blocked' });
    });
    return rows;
  }

  S.inboxCount = function (state) {
    var s = state || {};
    return approvalRows(s).length + list(s.memos).filter(function (m) { return m.needsReply; }).length;
  };

  function decisionButtons(row, send) {
    var actions = el('div', 'of-actions');
    [['Approve', 'approve'], ['Deny', 'deny']].forEach(function (action) {
      actions.appendChild(btn(action[0], action[1] === 'deny' ? 'alt' : '', function () {
        var cmd = { type: action[1], item: row.item };
        if (row.to) cmd.to = row.to;
        send(cmd);
      }, action[0] + ' ' + row.title));
    });
    return actions;
  }

  var tones = [
    ['cream', /white|flour|cream|butter|beige|ivory|yellow/],
    ['paper', /blush|pink|pale|pearl/],
    ['ink', /black|ink|charcoal|brown|crust/],
    ['warn', /red|berry|orange|tomato|rust|coral/],
    ['carpet', /mint|lime|sage|leaf/],
    ['green', /green|emerald|teal|olive/],
    ['screen-lit', /blue|navy|violet|purple|indigo/],
    ['line', /gray|grey|slate/],
    ['green-lt', /aqua|turquoise|cyan/]
  ];

  function rgb(hex) {
    if (hex.length === 4) hex = '#' + Array.from(hex.slice(1), function (c) { return c + c; }).join('');
    return [1, 3, 5].map(function (n) { return parseInt(hex.slice(n, n + 2), 16); });
  }

  function palettePreview(palette) {
    var preview = el('div', 'of-palette');
    var swatches = el('div', 'of-swatches');
    swatches.setAttribute('aria-hidden', 'true');
    var labels = String(palette).split(/[,;/|]+|\s+(?=#)/).map(function (part) { return part.trim(); }).filter(Boolean);
    var theme = getComputedStyle(document.documentElement);
    labels.slice(0, 6).forEach(function (label) {
      var hex = label.match(/#(?:[\da-f]{6}|[\da-f]{3})\b/i);
      var tone = tones.find(function (entry) { return entry[1].test(label.toLowerCase()); });
      if (hex) {
        var input = rgb(hex[0]), nearest = Infinity;
        tones.forEach(function (entry) {
          var channels = rgb(theme.getPropertyValue('--' + entry[0]).trim());
          var distance = channels.reduce(function (sum, value, i) { return sum + (input[i] - value) ** 2; }, 0);
          if (distance < nearest) { nearest = distance; tone = entry; }
        });
      }
      var swatch = el('span', 'of-swatch');
      swatch.style.setProperty('--swatch', 'var(--' + (tone ? tone[0] : 'paper-2') + ')');
      swatch.title = label;
      swatches.appendChild(swatch);
    });
    return add(preview, swatches, el('div', 'of-meta', 'Palette: ' + palette));
  }

  function stopRun(send) {
    var armed = false;
    var timer;
    var button = btn('Stop run', 'warn', function () {
      if (armed) {
        reset();
        send({ type: 'ship-stop' });
        return;
      }
      armed = true;
      button.textContent = 'Press again to stop';
      prompt.textContent = 'Press again within 5 seconds to stop the run.';
      timer = setTimeout(reset, 5000);
    });
    var prompt = el('span', 'of-stop-status');
    prompt.setAttribute('role', 'status');
    function reset() {
      clearTimeout(timer);
      armed = false;
      button.textContent = 'Stop run';
      prompt.textContent = '';
    }
    button.addEventListener('keydown', function (e) {
      if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
      if (e.key === 'Escape') reset();
    });
    button.addEventListener('blur', reset);
    return add(el('div', 'of-stop'), button, prompt);
  }

  var ORDERS = [['codex,agy,claude', 'Codex > agy > Claude'], ['agy,codex,claude', 'agy > Codex > Claude'], ['claude', 'Claude only'], ['codex,claude', 'Codex > Claude'], ['agy,claude', 'agy > Claude']];
  function codingOrderCard(s, send) {
    var c = card('Coding order');
    var cur = Array.isArray(s.codingOrder) ? s.codingOrder.join(',') : 'codex,agy,claude';
    var row = el('div', 'of-order');
    ORDERS.forEach(function (o) {
      var b = btn(o[1], o[0] === cur ? '' : 'alt', function () { send({ type: 'coding-order', text: o[0] }); }, 'Coding order: ' + o[1]);
      b.setAttribute('aria-pressed', o[0] === cur ? 'true' : 'false');
      row.appendChild(b);
    });
    return add(c, row, el('div', 'of-meta', 'Who the lead tries first for coding items. Takes effect on the next plan.'));
  }

  S.run = function (root, state, send) {
    ensureCss();
    var s = state || {}, run = s.run || {}, items = list(s.board || s.items);
    var wrap = el('div', 'of-grid');
    wrap.appendChild(codingOrderCard(s, send));

    var head = card('Ship phase');
    var dirs = directionsOf(s);
    var phase = String(run.phase || s.phase || 'idle');
    // Older snapshots may still report scout after directions arrive.
    if (phase === 'scout' && dirs.length) phase = 'pick';
    add(head, el('p', '', [run.name, run.goal].filter(Boolean).join(' · ') || (s.plan && s.plan.goal) || ('Status: ' + phase)));
    add(head, phaseProgress(phase, items));
    if (PHASES.some(function (row) { return row[0] === phase; }) || ['integrate', 'integrate-failed'].includes(phase)) {
      head.appendChild(stopRun(send));
    }
    wrap.appendChild(head);

    if (dirs.length && (phase === 'pick' || s._demo)) {
      var dc = card('Pick a direction');
      dc.classList.add('of-attn');
      var g = el('div', 'of-dirs');
      dirs.forEach(function (d, i) {
        var o = typeof d === 'string' ? { title: d } : d || {};
        var box = el('div', 'of-dir');
        var name = o.name || o.title || 'Direction ' + (i + 1);
        add(box, el('h3', '', name));
        if (o.concept || o.summary || o.text) box.appendChild(el('p', '', o.concept || o.summary || o.text));
        if (o.palette) box.appendChild(palettePreview(o.palette));
        [['Type', o.type], ['Layout', o.layout]].forEach(function (f) {
          if (f[1]) box.appendChild(el('div', 'of-meta', f[0] + ': ' + f[1]));
        });
        box.appendChild(btn('Pick', '', function () {
          send({ type: 'pick-direction', choice: i + 1 });
        }, 'Pick direction ' + (i + 1) + ': ' + name));
        g.appendChild(box);
      });
      dc.appendChild(g); wrap.appendChild(dc);
    }

    var plan = planOf(s);
    if (plan) {
      var pc = card('Plan waiting for you');
      pc.classList.add('of-attn');
      var po = typeof plan === 'string' ? { summary: plan } : plan;
      var pid = po.item || po.id || 'plan';
      if (po.title || po.goal) add(pc, el('p', '', po.title || po.goal));
      if (po.summary) add(pc, el('p', '', po.summary));
      var steps = list(po.items || po.steps);
      if (steps.length) {
        var ol = el('ol');
        steps.forEach(function (t) {
          var label = typeof t === 'string' ? t : (t.title || t.text || '');
          var meta = typeof t === 'string' ? '' : [t.tier, t.size].filter(Boolean).join(' / ');
          var step = el('li', '', (t.id ? t.id + ' ' : '') + label);
          if (t.tier === 'codex' || t.tier === 'agy') step.append(' ', el('span', 'codex-badge', t.tier), t.size ? ' (' + t.size + ')' : '');
          else if (meta) step.append(' (' + meta + ')');
          ol.appendChild(step);
        });
        pc.appendChild(ol);
      }
      if (po.estimateUsd != null) add(pc, el('p', 'muted', 'Estimate: ' + usd(po.estimateUsd)));
      var act = el('div', 'of-actions');
      add(act, btn('Approve', '', function () { send({ type: 'approve', item: String(pid) }); }, 'Approve the plan'),
        btn('Reject', 'alt', function () { send({ type: 'reject', item: String(pid) }); }, 'Reject the plan'));
      pc.appendChild(act); wrap.appendChild(pc);
    }

    var ic = card('Items');
    if (!items.length) add(ic, empty('No items on the board yet.'));
    else {
      var tw = el('div', 'of-tblwrap'), t = el('table', 'of-tbl');
      tw.tabIndex = 0;
      tw.setAttribute('role', 'region');
      tw.setAttribute('aria-label', 'Board items');
      var hr = el('tr');
      ['ID', 'Item', 'Status', 'Tier', 'Owner'].forEach(function (h) { hr.appendChild(el('th', '', h)); });
      add(t, add(el('thead'), hr));
      var tb = el('tbody');
      items.forEach(function (it) {
        var r = el('tr');
        add(r, el('td', '', it.id || ''));
        var td = el('td');
        add(td, el('div', '', it.title || ''));
        if (it.role || it.size) td.appendChild(el('div', 'of-meta', [it.role, it.size].filter(Boolean).join(' / ')));
        if (it.rework) td.appendChild(el('div', 'of-meta', 'sent back ' + it.rework + 'x'));
        r.appendChild(td);
        var st = String(it.status || 'todo');
        add(r, add(el('td'), el('span', 'of-pill ' + st, st)));
        var tier = el('td');
        if (it.tier === 'codex' || it.tier === 'agy') tier.appendChild(el('span', 'codex-badge', it.tier));
        else tier.textContent = it.tier || '-';
        r.appendChild(tier);
        add(r, el('td', '', workerLabel(s, it.owner, it)));
        // plan approval per item
        if (it.status === 'plan' || it.status === 'awaiting-approval') {
          var ac = el('td', 'of-actions');
          add(ac, btn('Approve', '', function () { send({ type: 'approve', item: it.id }); }, 'Approve ' + it.id),
            btn('Reject', 'alt', function () { send({ type: 'reject', item: it.id }); }, 'Reject ' + it.id));
          r.appendChild(ac);
        }
        tb.appendChild(r);
      });
      t.appendChild(tb); tw.appendChild(t); ic.appendChild(tw);
    }
    wrap.appendChild(ic);
    root.appendChild(wrap);
  };

  // ---------- Inbox ----------
  S.inbox = function (root, state, send) {
    ensureCss();
    var s = state || {}, now = num(s.updatedAt || s.at) || Date.now();
    var rows = [];
    list(s.memos).forEach(function (m) { rows.push({ t: num(m.t || m.at), from: m.from, kind: m.kind || 'memo', text: m.text, memo: m }); });
    list(s.board || s.items).forEach(function (it) {
      var h = it.handoff;
      if (!h) return;
      var txt = [h.summary, h.files && 'Files: ' + h.files, h.checks && 'Checks: ' + h.checks, h.issues && 'Issues: ' + h.issues].filter(Boolean).join('  ');
      rows.push({ t: num(it.doneAt || it.handoffAt), from: it.owner, item: it, kind: 'hand-off', text: it.id + ' ' + (it.title || '') + ': ' + txt });
    });
    rows.sort(function (a, b) { return b.t - a.t; });

    var c = card('Inbox');
    var approvals = approvalRows(s);
    if (approvals.length) {
      var pending = el('section', 'of-decisions');
      pending.appendChild(el('h3', '', 'Needs a decision'));
      approvals.forEach(function (entry) {
        var row = el('div', 'of-row of-decision');
        var body = add(el('div', 'of-grow'), el('strong', '', entry.title));
        if (entry.text) body.appendChild(el('div', 'of-meta', entry.text));
        add(pending, add(row, body, decisionButtons(entry, send)));
      });
      c.appendChild(pending);
    }
    if (!rows.length && !approvals.length) add(c, empty('Nothing here yet. Memos and hand-offs will land in this list.'));
    rows.forEach(function (r) {
      var row = el('div', 'of-row');
      var body = el('div', 'of-grow');
      var label = workerLabel(s, r.from, r.item);
      add(body, el('div', 'of-meta', [label, r.kind, r.t ? ago(r.t, now) : ''].filter(Boolean).join(' / ')));
      add(body, el('div', '', r.text || ''));
      row.appendChild(body);
      if (r.memo && r.memo.needsReply) {
        row.appendChild(el('span', 'of-pill review', 'needs reply'));
        var inp = el('input', 'of-input');
        inp.type = 'text'; inp.placeholder = 'Reply'; inp.setAttribute('aria-label', 'Reply to ' + label);
        var go = function () {
          var v = inp.value.trim();
          if (!v) { inp.focus(); return; }
          send({ type: 'send', to: r.from, text: v }); inp.value = '';
        };
        inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
        add(row, inp, btn('Send', '', go, 'Send reply to ' + label));
      }
      c.appendChild(row);
    });
    root.appendChild(c);
  };

  // ---------- People ----------
  S.people = function (root, state, send) {
    ensureCss();
    var s = state || {}, now = num(s.updatedAt || s.at) || Date.now();
    var chats = list(s.chats), seen = Object.create(null), rows = [];
    function lastLine(keys) {
      var best = null;
      chats.forEach(function (ch) {
        if (keys.indexOf(ch.with) < 0) return;
        list(ch.lines).forEach(function (l) { if (!best || num(l.t) >= num(best.t)) best = l; });
      });
      return best;
    }
    list(s.workers).forEach(function (w) {
      seen[w.id] = seen[w.role] = true;
      rows.push({ id: w.id, item: w.item, label: workerLabel(s, w.id, null, w), sub: [w.role, w.state || w.status].filter(Boolean).join(' / '), line: lastLine([w.id, w.role]) });
    });
    chats.forEach(function (ch) {
      if (seen[ch.with]) return;
      seen[ch.with] = true;
      rows.push({ id: ch.with, label: workerLabel(s, ch.with), sub: 'chat', line: lastLine([ch.with]) });
    });

    var c = card('People');
    if (!rows.length) add(c, empty('No one to talk to yet.'));
    rows.forEach(function (r) {
      var row = el('div', 'of-row');
      var body = el('div', 'of-grow');
      add(body, el('div', '', r.label), el('div', 'of-meta', r.sub));
      if (r.line) body.appendChild(el('div', 'of-line', (r.line.from ? workerLabel(s, r.line.from) + ': ' : '') + r.line.text + (r.line.t ? '  (' + ago(r.line.t, now) + ')' : '')));
      else body.appendChild(el('div', 'of-meta', 'No messages yet.'));
      row.appendChild(body);
      row.appendChild(btn('Open chat', 'alt', function () { send({ type: 'open-chat', to: r.id, item: r.item }); }, 'Open chat with ' + r.label));
      c.appendChild(row);
    });
    root.appendChild(c);
  };

  // ---------- Ledger ----------
  function codexUsage(codex, title) {
    var c = card(title || 'Codex usage');
    c.classList.add('of-codex');
    var rows = el('ul', 'of-cost-chart');
    [['5-hour', codex.fiveHour], ['Weekly', codex.week]].forEach(function (entry) {
      var row = el('li', 'of-cost-row');
      var heading = el('div', 'of-cost-head');
      var usage = entry[1] || {};
      var pct = usage.usedPct;
      add(heading, el('span', '', entry[0]), el('strong', '', Number.isFinite(pct) ? pct + '%' : 'Unavailable'));
      row.appendChild(heading);
      if (Number.isFinite(pct)) row.appendChild(bar(pct, pct >= 90));
      var reset = new Date(usage.resetsAt || NaN);
      if (Number.isFinite(reset.getTime())) {
        var time = el('time', '', reset.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }));
        time.dateTime = reset.toISOString();
        var note = el('small', 'muted', 'Resets ');
        row.appendChild(add(note, time));
      }
      rows.appendChild(row);
    });
    var checked = new Date(Number(codex.checkedAt) || NaN);
    if (Number.isFinite(checked.getTime())) rows.appendChild(el('li', 'muted', 'Checked ' + checked.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })));
    return add(c, rows);
  }

  function usageChart(title, rows, max, state) {
    var c = card(title);
    if (!rows.length) { add(c, empty('No usage recorded.')); return c; }
    var ordered = rows.slice().sort(function (a, b) { return num(b.usd) - num(a.usd); });
    var chart = el('ul', 'of-cost-chart');
    ordered.forEach(function (r) {
      var name = r.name || r.agent || r.phase || 'Unknown';
      if (state && name.indexOf('other:') === 0) name = workerLabel(state, name.slice(6));
      var input = num(r.input), output = num(r.output);
      var tokens = tok(input + output) + ' tokens';
      if (input && output) tokens += ' · ' + tok(input) + ' in / ' + tok(output) + ' out';
      var row = el('li', 'of-cost-row');
      var heading = el('div', 'of-cost-head');
      add(heading, el('span', '', name), el('strong', '', usd(r.usd)));
      add(row, heading, bar(max ? num(r.usd) / max * 100 : 0, false), el('small', 'muted', tokens));
      chart.appendChild(row);
    });
    c.appendChild(chart);
    return c;
  }

  function finishedRuns(state) {
    return list(state && state.ledger).filter(function (r) { return r && (r.when != null || r.endedAt != null); });
  }

  async function loadPastRuns(load, state, chatId) {
    var index = await load('index.json').catch(function () { return []; });
    var ids = new Set(list(index).map(function (chat) { return chat && chat.sessionId; }).filter(function (id) {
      return typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id);
    }));
    var past = await Promise.all(Array.from(ids, function (id) {
      if (id === chatId && state) return finishedRuns(state);
      return load('state-' + id + '.json').then(finishedRuns, function () { return []; });
    }));
    if (!ids.has(chatId)) past.push(finishedRuns(state));
    return past.flat().sort(function (a, b) {
      return (b.when ?? b.endedAt) - (a.when ?? a.endedAt);
    });
  }

  function fetchJson(path) {
    return fetch(path, { cache: 'no-store' }).then(function (response) {
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return response.json();
    });
  }

  function spentUsd(s, bud, usage) {
    if (s.runSpentUsd != null) return num(s.runSpentUsd);
    var phase = (s.run && s.run.phase) || s.phase;
    var finished = finishedRuns(s)[0];
    if (['done', 'stopped', 'rejected'].includes(phase) && finished && finished.usd != null) return num(finished.usd);
    if (bud.usd != null) return num(bud.usd);
    var phases = norm(usage.byPhase || usage.phases), agents = norm(usage.byAgent || usage.agents);
    var total = function (rows) { return rows.reduce(function (sum, r) { return sum + num(r.usd); }, 0); };
    return Math.max(total(phases), total(agents));
  }

  S.ledger = function (root, state, send, chatId) {
    ensureCss();
    var s = state || {}, bud = s.budget || {}, usage = s.usage || {};
    var wrap = el('div', 'of-grid of-ledger');
    var past = finishedRuns(s);

    if (!s.run && !s.usage && !past.length && (!s.phase || s.phase === 'idle')) {
      wrap.appendChild(add(card('Ledger'), empty('No run selected.')));
      if (s.codex) wrap.appendChild(codexUsage(s.codex));
      if (s.agy) wrap.appendChild(codexUsage(s.agy, 'agy usage'));
    } else {
      var bc = card('Budget');
      var cap = num(bud.capUsd), spent = spentUsd(s, bud, usage), pct = cap ? spent / cap * 100 : 0;
      add(bc, el('p', '', usd(spent) + (cap ? ' of ' + usd(cap) + ' (' + Math.round(pct) + '%)' : ' spent, no cap set')));
      if (cap) bc.appendChild(bar(pct, pct >= 80));
      var tk = bud.tokens || {};
      var kinds = [['input', 'Input'], ['output', 'Output'], ['cacheRead', 'Cache read'], ['cacheWrite', 'Cache write']];
      var tmax = Math.max.apply(null, kinds.map(function (k) { return num(tk[k[0]]); }).concat([1]));
      kinds.forEach(function (k) {
        if (tk[k[0]] == null) return;
        var line = el('div', 'of-line', k[1] + ': ' + tok(tk[k[0]]) + ' tokens');
        add(bc, line, bar(num(tk[k[0]]) / tmax * 100, false));
      });
      wrap.appendChild(bc);
      if (s.codex) wrap.appendChild(codexUsage(s.codex));
      if (s.agy) wrap.appendChild(codexUsage(s.agy, 'agy usage'));

      var agents = norm(usage.byAgent || usage.agents), phases = norm(usage.byPhase || usage.phases);
      var costMax = agents.concat(phases).reduce(function (max, row) { return Math.max(max, num(row.usd)); }, 0);
      wrap.appendChild(usageChart('Cost by agent', agents, costMax, s));
      wrap.appendChild(usageChart('Cost by phase', phases, costMax));
    }

    var pc = card('Past runs');
    renderPastRuns(pc, past);
    wrap.appendChild(pc);
    root.appendChild(wrap);
    if (!s._demo) {
      return loadPastRuns(fetchJson, state, chatId).then(function (runs) {
        if (pc.isConnected) renderPastRuns(pc, runs);
      });
    }
  };

  function renderPastRuns(pc, past) {
    pc.replaceChildren(pc.firstChild);
    if (!past.length) add(pc, empty('No finished runs yet.'));
    var pmax = Math.max.apply(null, past.map(function (r) { return num(r.usd); }).concat([0.0001]));
    past.forEach(function (r) {
      var row = el('div', 'of-row');
      var b = el('div', 'of-grow');
      var meta = el('div', 'of-meta');
      var finished = new Date(r.when != null ? r.when : r.endedAt);
      if (Number.isFinite(finished.getTime())) {
        var time = el('time', '', finished.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }));
        time.dateTime = finished.toISOString();
        meta.appendChild(time);
      }
      if (r.tokens != null) meta.append(' · ' + tok(num(r.tokens)) + ' tokens');
      add(b, el('div', '', r.goal || r.title || r.id || 'Untitled run'), meta, bar(num(r.usd) / pmax * 100, false));
      add(row, b, el('strong', '', usd(r.usd)));
      pc.appendChild(row);
    });
  }

})();
