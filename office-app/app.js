(function () {
  'use strict';
  var TABS = [['floor', 'Floor'], ['run', 'Run'], ['inbox', 'Inbox'], ['people', 'People'], ['ledger', 'Ledger']];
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
    var isDemo = state && state._demo;
    var chatId = isDemo ? state.sessionId : selectedId;
    if (chatId && !out.chat) out.chat = chatId;
    var w = isDemo ? demoWriter : writer || function (c) {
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
      try { fn(root, state, send, state && state._demo ? 'demo' : selectedId || 'default'); } catch (e) {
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
      if (!d.agy) d.agy = { ok: true, fiveHour: { usedPct: 18 }, week: { usedPct: 41 } };
      if (!d.codingOrder) d.codingOrder = ['codex', 'agy', 'claude'];
      renderPicker([d], d.sessionId);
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
    select: function (n) {
      if (n === 'chats') n = 'people';
      if (TABS.some(function (t) { return t[0] === n; })) select(n, false);
    },
    get state() { return state; }
  };

  var h = location.hash.slice(1);
  if (h === 'chats') h = 'people';
  if (TABS.some(function (t) { return t[0] === h; })) current = h;
  renderTabs();

  // ---------- chats: index.json lists chats, state-<id>.json holds each; state.json is the fallback ----------
  var selectedId = null;
  var pick = $('chatpick');

  function chatLabel(c) {
    var title = String(c.title || '').trim();
    var goal = String(c.goal || '').trim();
    var folder = String(c.cwd || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() || c.sessionId;
    var d = new Date(Number(c.updatedAt) || 0);
    return (title || goal || folder) + ' · ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }
  function renderPicker(chats, id) {
    $('chatpicker').hidden = !chats.length;
    var options = chats.map(function (c) { return new Option(chatLabel(c), c.sessionId); });
    if (options.length !== pick.options.length || options.some(function (o, i) {
      return o.value !== pick.options[i].value || o.text !== pick.options[i].text;
    })) pick.replaceChildren.apply(pick, options);
    pick.value = id || '';
    pick.title = pick.selectedOptions.length ? pick.selectedOptions[0].text : '';
  }

  function chooseChat(id) {
    if (id === selectedId) return;
    selectedId = id;
    lastRaw = '';
    setState(null);
  }

  var lastRaw = '';
  var request = 0;
  function refresh() {
    var generation = ++request;
    return load('index.json').catch(function () {
      if (selectedId) throw new Error('Chat index unavailable');
      return [];
    }).then(function (ix) {
      if (generation !== request) return;
      var chats = (Array.isArray(ix) ? ix : [])
        .filter(function (c) { return c && typeof c.sessionId === 'string' && /^[A-Za-z0-9_-]+$/.test(c.sessionId); })
        .sort(function (x, y) { return (Number(y.updatedAt) || 0) - (Number(x.updatedAt) || 0); });
      if (!chats.length && selectedId) throw new Error('Chat index is empty');
      var chat = chats.find(function (c) { return c.sessionId === selectedId; }) ||
        chats.find(function (c) { return c.active === true; }) || chats[0];
      chooseChat(chat ? chat.sessionId : null);
      renderPicker(chats, selectedId);
      return load(chat ? 'state-' + chat.sessionId + '.json' : 'state.json');
    }).then(function (s) {
      if (generation !== request) return;
      var raw = JSON.stringify(s);
      banner(''); if (raw === lastRaw) return;
      lastRaw = raw; setState(s);
    }).catch(function (e) {
      if (generation === request) throw e;
    });
  }

  function showLiveError(e) {
    banner('Cannot read the Office state (' + e.message + '). Check the app has permission to read the mod folder.');
  }

  function poll() {
    setTimeout(function () { refresh().catch(showLiveError).then(poll); }, 2000);
  }

  pick.addEventListener('change', function () {
    chooseChat(pick.value);
    refresh().catch(showLiveError);
  });

  if (demo) {
    useDemo('');
  } else {
    refresh().catch(function (e) {
      if (selectedId) {
        showLiveError(e);
      } else {
        return useDemo('Cannot read state.json (' + e.message + '). Showing demo data. Check the app has permission to read the mod folder.');
      }
    }).then(poll);
  }
})();
