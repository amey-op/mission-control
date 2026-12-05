(function () {
  'use strict';
  var TABS = [['floor', 'Floor'], ['run', 'Run'], ['inbox', 'Inbox'], ['chats', 'Chats'], ['ledger', 'Ledger']];
  var params = new URLSearchParams(location.search);
  var demo = params.get('demo') === '1';
  var state = null;
  var current = 'floor';
  var writer = null;
  var toastTimer = 0;
  var $ = function (id) { return document.getElementById(id); };

  // Screen modules register here: function(root, state, send).
  var screens = (window.OfficeScreens = window.OfficeScreens || {});

  function toast(msg) {
    var t = $('toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2600);
  }

  function nonce() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  var demoWriter = function (cmd) {
    console.log('[office] command (demo)', cmd);
    toast('Sent (demo): ' + cmd.type);
  };

  // send(cmd): stamps a nonce and hands the command to the pluggable writer.
  function send(cmd) {
    var out = Object.assign({}, cmd);
    if (!out.type) { console.warn('[office] command without type', cmd); return null; }
    out.nonce = out.nonce || nonce();
    // every chat polls the same inbox: name the chat this command is for
    var cur = typeof currentChat === 'function' ? currentChat() : null;
    if (cur && !out.chat) out.chat = cur.sessionId;
    var w = state && state._demo ? demoWriter : writer || function (c) {
      console.log('[office] command (no writer)', c);
      toast('No command writer connected');
    };
    try { w(out); } catch (e) { console.error('[office] writer failed', e); toast('Command failed: ' + e.message); }
    return out.nonce;
  }

  function banner(msg) {
    var b = $('banner');
    b.hidden = !msg; b.textContent = msg || '';
  }

  function fmtUsd(n) { return '$' + (Number(n) || 0).toFixed(2); }

  function renderHeader() {
    var s = state || {};
    var run = s.run || {}, bud = s.budget || {};
    var phase = run.phase || s.phase || 'idle';
    $('phase').textContent = (s._demo ? 'demo / ' : '') + phase;
    $('runname').textContent = run.name || '';
    var cap = Number(bud.capUsd) || 0;
    $('budgetText').textContent = cap ? fmtUsd(bud.usd) + ' / ' + fmtUsd(cap) : fmtUsd(bud.usd);
    var pct = cap ? Math.min(100, (Number(bud.usd) || 0) / cap * 100) : 0;
    $('budgetFill').style.width = pct + '%';
    $('budgetFill').parentNode.classList.toggle('hot', pct >= 80);
  }

  function renderTabs() {
    var nav = $('tabs');
    if (!nav.children.length) {
      TABS.forEach(function (t) {
        var b = document.createElement('button');
        b.className = 'tab'; b.type = 'button'; b.id = 'tab-' + t[0];
        b.setAttribute('role', 'tab'); b.dataset.tab = t[0];
        b.addEventListener('click', function () { select(t[0], false); });
        nav.appendChild(b);
      });
    }
    TABS.forEach(function (t) {
      var b = $('tab-' + t[0]);
      var n = t[0] === 'inbox' && screens.inboxCount ? screens.inboxCount(state) : 0;
      b.textContent = t[1];
      if (n) { var c = document.createElement('span'); c.className = 'count'; c.textContent = n; b.appendChild(c); }
      var on = t[0] === current;
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
    $('main').setAttribute('aria-labelledby', 'tab-' + current);
  }

  function renderMain() {
    var root = $('main');
    if (current !== 'floor') root.textContent = '';
    var fn = screens[current];
    if (typeof fn === 'function') {
      try { fn(root, state, send, state && state._demo ? 'demo' : (currentChat() || {}).sessionId || 'default'); } catch (e) {
        console.error('[office] screen ' + current + ' failed', e);
        root.textContent = '';
        var c = document.createElement('div'); c.className = 'card';
        c.textContent = 'The ' + current + ' screen hit an error: ' + e.message;
        root.appendChild(c);
      }
      return;
    }
    var card = document.createElement('div'); card.className = 'card';
    var h = document.createElement('h2'); h.textContent = current;
    var p = document.createElement('p'); p.className = 'muted';
    var s = state || {};
    p.textContent = 'Screen not loaded yet. State has ' + ((s.items || []).length) + ' items, ' +
      ((s.workers || []).length) + ' workers, ' + ((s.memos || []).length) + ' memos.';
    var btn = document.createElement('button'); btn.className = 'btn'; btn.type = 'button';
    btn.textContent = 'Send test command';
    btn.addEventListener('click', function () { send({ type: 'ping' }); });
    card.appendChild(h); card.appendChild(p); card.appendChild(btn);
    root.appendChild(card);
  }

  function select(name, focusTab) {
    var changed = current !== name;
    current = name;
    renderTabs(); renderMain();
    if (changed) window.scrollTo(0, 0);
    if (focusTab) $('tab-' + name).focus();
    if (location.hash !== '#' + name) history.replaceState(null, '', location.search + '#' + name);
  }

  $('tabs').addEventListener('keydown', function (e) {
    var i = TABS.findIndex(function (t) { return t[0] === current; });
    var k = e.key, n = -1;
    if (k === 'ArrowRight') n = (i + 1) % TABS.length;
    else if (k === 'ArrowLeft') n = (i + TABS.length - 1) % TABS.length;
    else if (k === 'Home') n = 0;
    else if (k === 'End') n = TABS.length - 1;
    if (n < 0) return;
    e.preventDefault(); select(TABS[n][0], true);
  });

  function setState(s) {
    state = s;
    renderHeader(); renderTabs(); renderMain();
  }

  function load(url) {
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  function useDemo(reason) {
    return load('demo-state.json').then(function (d) {
      d._demo = true;
      banner(reason || '');
      setState(d);
    }).catch(function (e) {
      banner('Could not read demo-state.json (' + e.message + '). If you opened this file directly, serve the folder over local http.');
      setState({ _demo: true, run: {}, budget: {}, items: [], workers: [], memos: [] });
    });
  }

  window.OfficeApp = {
    setWriter: function (fn) { writer = typeof fn === 'function' ? fn : null; },
    setState: setState,
    send: send,
    toast: toast,
    select: function (n) { if (TABS.some(function (t) { return t[0] === n; })) select(n, false); },
    get state() { return state; }
  };

  var h = location.hash.slice(1);
  if (TABS.some(function (t) { return t[0] === h; })) current = h;
  renderTabs();

  // ---------- chats: index.json lists chats, state-<id>.json holds each; state.json is the fallback ----------
  var chats = [], selectedId = null;
  var pick = document.createElement('select');
  pick.id = 'chatpick'; pick.hidden = true;
  pick.setAttribute('aria-label', 'Chat');
  pick.style.cssText = 'font:inherit;font-size:13px;max-width:200px;padding:2px 6px;background:var(--green-dk);color:var(--paper);border:2px solid var(--green-lt);margin-left:auto';
  var bar0 = document.querySelector('header.bar');
  if (bar0) bar0.appendChild(pick);

  function chatLabel(c) {
    var base = String(c.cwd || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() || c.sessionId;
    var d = new Date(Number(c.updatedAt) || 0);
    return base + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }
  function currentChat() {
    var hit = chats.filter(function (c) { return c.sessionId === selectedId; })[0];
    return hit || chats[0] || null;
  }
  function renderPicker() {
    var cur = currentChat();
    pick.hidden = chats.length < 2;
    pick.textContent = '';
    chats.forEach(function (c) {
      var o = document.createElement('option');
      o.value = c.sessionId; o.textContent = chatLabel(c); o.selected = !!cur && c.sessionId === cur.sessionId;
      pick.appendChild(o);
    });
  }
  pick.addEventListener('change', function () { selectedId = pick.value; lastRaw = ''; refresh().catch(function () {}); });

  function fetchCurrent() {
    return load('index.json').then(function (ix) {
      var rows = Array.isArray(ix) ? ix : [];
      chats = rows.filter(function (c) { return c && /^[A-Za-z0-9_-]+$/.test(String(c.sessionId)); })
        .sort(function (x, y) { return (Number(y.updatedAt) || 0) - (Number(x.updatedAt) || 0); });
      if (!chats.length) throw new Error('empty index');
      renderPicker();
      return load('state-' + currentChat().sessionId + '.json');
    }, function () { chats = []; renderPicker(); return load('state.json'); });
  }

  var lastRaw = '';
  function adopt(s) {
    var raw = JSON.stringify(s);
    banner(''); if (raw === lastRaw) return;
    lastRaw = raw; setState(s);
  }
  function refresh() { return fetchCurrent().then(adopt); }

  if (demo) {
    useDemo('');
  } else {
    fetchCurrent().catch(function () { return load('state.json'); }).then(function (s) {
      adopt(s); setInterval(function () { refresh().catch(function (e) {
        banner('Cannot read the Office state (' + e.message + '). Check the app has permission to read the mod folder.');
      }); }, 2000);
    }).catch(function (e) {
      useDemo('Cannot read state.json (' + e.message + '). Showing demo data. Check the app has permission to read the mod folder.');
      var retry = setInterval(function () {
        refresh().then(function () {
          clearInterval(retry);
          setInterval(function () { refresh().catch(function () {}); }, 2000);
        }).catch(function () {});
      }, 4000);
    });
  }
})();
