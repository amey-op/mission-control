(function () {
  'use strict';
  var S = (window.OfficeScreens = window.OfficeScreens || {});
  var fx = window.OfficeFX;
  var picked = null;
  var scope;
  var drafts = new Map();
  var peopleById = new Map();
  var lastRooms = new Map();
  var lastItems = new Map();
  var updateEffects = fx.effects();
  var ROLES = /^(analyst|builder|designer|head|manager|marketer|researcher|reviewer|writer)$/;
  var PERSON_ACTIONS = [['Nudge', 'steer'], ['Pause', 'pause'], ['Resume', 'resume'], ['Stop', 'stop']];

  function personId(id) { return 'office-person-' + id; }

  document.addEventListener('pointerdown', function (e) {
    var menu = document.querySelector('.fl-context:popover-open');
    if (menu && !menu.contains(e.target)) menu.hidePopover();
  }, true);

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
    { key: 'head', name: 'Head office', floor: 'floor-head', tw: 80, th: 16, none: 'Nobody waiting.' },
    { key: 'well', name: 'Wellness', floor: 'floor-reviewer', tw: 32, th: 32, none: 'No one in review.' },
    { key: 'brk', name: 'Break room', floor: 'floor-break', tw: 32, th: 32, none: 'Nobody on break.' }
  ];

  function itemFor(w, items) {
    return items.get(w.item) || Array.from(items.values()).find(function (item) { return item.owner === w.id; });
  }

  function roomFor(w, it) {
    var status = it ? it.status : w.status || w.state;
    if (status === 'doing' || status === 'typing') return 'mdr';
    if (status === 'review') return 'well';
    if (status === 'rework' || (status === 'todo' && it &&
        (Number(it.rework) > 0 || (lastItems.get(w.id) === it.id &&
        (lastRooms.get(w.id) === 'well' || lastRooms.get(w.id) === 'brk'))))) return 'brk';
    return 'head';
  }

  // The bridge lists doing workers only. Keep a person on the floor after hand-off while their item is still on the board.
  function roster(state, items) {
    var workers = new Map((state.workers || []).map(function (w) { return [w.id, w]; }));
    items.forEach(function (it) {
      if (!it.owner || workers.has(it.owner)) return;
      var prior = peopleById.get(it.owner);
      workers.set(it.owner, Object.assign({}, prior, { id: it.owner, item: it.id, role: (prior && prior.role) || it.role }));
    });
    peopleById.forEach(function (prior, id) {
      var item = items.get(prior.item);
      if (workers.has(id) || !item) return;
      workers.set(id, Object.assign({}, prior, { status: 'idle', state: 'idle', item: item.owner ? null : item.id }));
    });
    if ((items.size || workers.size || (state.memos || []).length) &&
        !Array.from(workers.values()).some(function (w) { return w.id === 'head' || w.role === 'head'; })) {
      workers.set('head', { id: 'head', label: 'Lead', role: 'head' });
    }
    workers.forEach(function (worker, id) {
      var prior = peopleById.get(id), it = itemFor(worker, items);
      workers.set(id, Object.assign({}, worker, { role: worker.role || (it && it.role) || (prior && prior.role) }));
    });
    peopleById = workers;
    return workers;
  }

  function memoFor(w, memos, includeRecipient) {
    var keys = [w.id, w.role, w.label].filter(Boolean);
    if (w.role === 'head') keys.push('lead');
    return memos.slice().reverse().find(function (m) {
      return keys.includes(m.from) || (includeRecipient && keys.includes(m.to));
    });
  }

  function whiteboard(items, effects) {
    var board = el('section', 'fl-board');
    var done = Array.from(items.values()).filter(function (it) { return it.status === 'done'; }).length;
    var header = el('div', 'fl-panel-head');
    header.appendChild(el('h2', '', 'Whiteboard'));
    header.appendChild(el('span', '', done + ' / ' + items.size + ' done'));
    board.appendChild(header);
    var list = el('ul', 'fl-board-list');
    items.forEach(function (it) {
      var row = el('li', 'fl-board-row');
      var status = it.status || 'todo';
      var tick = el('span', 'fl-tick', status === 'done' ? '✓' : status === 'review' ? '◇' : status === 'doing' ? '▸' : '○');
      tick.setAttribute('aria-hidden', 'true');
      row.appendChild(tick);
      var title = el('span', 'fl-board-title', it.title || it.id);
      if (it.tier === 'codex') title.append(' ', el('span', 'codex-badge', 'codex'));
      row.appendChild(title);
      var mark = el('span', status === 'done' ? 'fl-stamp' : 'fl-board-status', status);
      if (effects.stamps.has(it.id)) {
        mark.classList.add('fl-stamping');
        mark.style.animationDelay = -(performance.now() - effects.stamps.get(it.id)) + 'ms';
      }
      row.appendChild(mark);
      list.appendChild(row);
    });
    if (items.size) board.appendChild(list);
    else board.appendChild(el('p', 'fl-board-empty', 'No items on the board.'));
    return board;
  }

  function sendSteer(send, w, ta, fb) {
    var text = ta.value.trim();
    if (!text) { fb.textContent = 'Type a note first.'; ta.focus(); return; }
    var command = w.id === 'head' && w.role === 'head'
      ? { type: 'steer', item: 'head', text: text }
      : { type: 'steer', to: w.id, text: text };
    send(command);
    drafts.delete(w.id); ta.value = ''; fb.textContent = '';
  }

  function personAction(send, action, w) {
    send({ type: action, to: w.id });
  }

  function menuButton(action, label, invoke) {
    var style = action === 'stop' ? ' warn' : action === 'steer' ? '' : ' alt';
    var button = el('button', 'btn' + style, label);
    button.type = 'button';
    button.addEventListener('click', invoke);
    return button;
  }

  function openWebMenu(anchor, w, actions, x, y) {
    var wrap = anchor.closest('.fl');
    var previous = wrap.querySelector('.fl-context');
    if (previous) previous.remove();
    var menu = el('div', 'fl-context');
    // A hold opens while the finger is still down. Dismiss on a new press outside the menu.
    menu.setAttribute('popover', 'manual');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Actions for ' + (w.label || w.id));
    var buttons = actions.map(function (action, i) {
      var button = menuButton(PERSON_ACTIONS[i][1], action.label, function () {
        menu.hidePopover();
        anchor.focus({ preventScroll: true });
        action.click();
      });
      button.setAttribute('role', 'menuitem');
      button.tabIndex = -1;
      menu.appendChild(button);
      return button;
    });
    menu.addEventListener('toggle', function (e) { if (e.newState === 'closed') menu.remove(); });
    menu.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        menu.hidePopover(); anchor.focus({ preventScroll: true });
        return;
      }
      if (e.key === 'Tab') { menu.hidePopover(); anchor.focus({ preventScroll: true }); return; }
      var i = buttons.indexOf(document.activeElement), next;
      if (e.key === 'ArrowDown') next = (i + 1) % buttons.length;
      else if (e.key === 'ArrowUp') next = (i + buttons.length - 1) % buttons.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = buttons.length - 1;
      if (next !== undefined) { e.preventDefault(); buttons[next].focus(); }
    });
    wrap.appendChild(menu);
    menu.showPopover();
    var bounds = menu.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(x, document.documentElement.clientWidth - bounds.width - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(y, window.innerHeight - bounds.height - 8)) + 'px';
    buttons[0].focus({ preventScroll: true });
  }

  async function openPersonMenu(w, send, chatKey, x, y) {
    function anchor() { return chatKey === scope && document.getElementById(personId(w.id)); }
    var actions = PERSON_ACTIONS.map(function (action) {
      return { label: action[0], click: function () {
        var actor = anchor();
        if (!actor) return;
        if (action[1] !== 'steer') { personAction(send, action[1], w); return; }
        if (actor.getAttribute('aria-pressed') !== 'true') actor.click();
        var input = document.getElementById('fl-steer-' + w.id);
        if (input) input.focus();
      } };
    });
    try {
      var desktop = await window.claude?.use?.('desktop');
      if (!anchor()) return;
      if (typeof desktop?.Menu?.popup === 'function') { await desktop.Menu.popup(actions); return; }
    } catch {
      // The in-page menu is available if the desktop menu capability fails.
    }
    var actor = anchor();
    if (actor) openWebMenu(actor, w, actions, x, y);
  }

  function panel(state, send, w, items, close) {
    var side = el('section', 'fl-side' + (w ? ' fl-side-open' : ''));
    side.id = 'office-crt';
    side.setAttribute('aria-label', 'Selected person');
    var header = el('div', 'fl-panel-head');
    var heading = el('h2', '', 'CRT terminal');
    heading.tabIndex = -1;
    heading.id = 'office-crt-heading';
    header.appendChild(heading);
    if (w) {
      var closeButton = el('button', 'fl-close', '×');
      closeButton.type = 'button';
      closeButton.id = 'office-crt-close';
      closeButton.setAttribute('aria-label', 'Close CRT terminal');
      closeButton.addEventListener('click', close);
      header.appendChild(closeButton);
    }
    side.appendChild(header);
    var screen = el('div', 'fl-crt');
    if (!w) {
      screen.appendChild(el('p', '', 'Select a person to read their hand-off.'));
      side.appendChild(screen);
      return side;
    }
    var it = itemFor(w, items);
    var handoff = Array.from(items.values()).filter(function (item) {
      return (item === it || item.owner === w.id) && item.handoff && item.handoff.summary;
    }).sort(function (a, b) {
      return (b.handoffAt || b.doneAt || 0) - (a.handoffAt || a.doneAt || 0) || Number(b === it) - Number(a === it);
    })[0];
    var memo = memoFor(w, state.memos || [], true);
    screen.appendChild(el('h3', '', w.label || w.id));
    if (handoff) screen.appendChild(el('p', '', handoff.handoff.summary));
    else screen.appendChild(el('p', 'fl-crt-muted', 'No hand-off recorded.'));
    if (memo) {
      screen.appendChild(el('p', 'fl-crt-meta', 'Memo from ' + memo.from));
      screen.appendChild(el('p', '', memo.text));
    }
    side.appendChild(screen);
    var dl = el('dl', 'fl-dl');
    [['Role', w.role || '-'], ['Item', it ? it.id + ' ' + (it.title || '') : 'none'],
     ['Status', it ? it.status + (it.rework ? ' (rework ' + it.rework + ')' : '') : (w.state || w.status || 'idle')],
     ['Tier', it ? (it.tier || '-') : '-']].forEach(function (r) {
      dl.appendChild(el('dt', '', r[0])); dl.appendChild(el('dd', '', r[1]));
    });
    side.appendChild(dl);

    var id = 'fl-steer-' + w.id;
    var lab = el('label', 'fl-lab', 'Nudge ' + (w.label || w.id)); lab.htmlFor = id;
    var ta = el('textarea', 'fl-ta'); ta.id = id; ta.rows = 3;
    ta.maxLength = 2000;
    ta.placeholder = it ? 'A note for ' + it.id : 'A note for them';
    ta.value = drafts.get(w.id) || '';
    ta.addEventListener('input', function () { drafts.set(w.id, ta.value); });
    var fb = el('p', 'muted of-meta'); fb.setAttribute('role', 'status');
    ta.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); if (!e.repeat) sendSteer(send, w, ta, fb); }
    });
    side.appendChild(lab); side.appendChild(ta);

    var menu = el('div', 'fl-menu'); menu.setAttribute('role', 'group'); menu.setAttribute('aria-label', 'Actions for ' + (w.label || w.id));
    PERSON_ACTIONS.forEach(function (action) {
      var button = menuButton(action[1], action[0], function () {
        if (action[1] === 'steer') sendSteer(send, w, ta, fb);
        else personAction(send, action[1], w);
      });
      button.id = 'office-crt-' + action[1];
      menu.appendChild(button);
    });
    var chat = el('button', 'btn alt', 'Open chat'); chat.type = 'button';
    chat.id = 'office-crt-chat';
    chat.addEventListener('click', function () { send({ type: 'open-chat', to: w.id, item: it ? it.id : null }); });
    menu.appendChild(chat);
    if (((state.run || {}).phase || state.phase) === 'approve') {
      var ap = el('button', 'btn warn', 'Approve plan'); ap.type = 'button';
      ap.id = 'office-crt-approve';
      ap.addEventListener('click', function () { send({ type: 'approve', to: w.id, item: it ? it.id : null }); });
      menu.appendChild(ap);
    }
    side.appendChild(menu); side.appendChild(fb);
    return side;
  }

  S.floor = function (root, state, send, chatKey) {
    state = state || {};
    var oldPositions = new Map();
    var focus = document.activeElement;
    var focusId = root.contains(focus) && focus.id;
    var activePerson = root.contains(focus) && focus.dataset.id;
    var selection = focusId && focus.tagName === 'TEXTAREA' ? [focus.selectionStart, focus.selectionEnd] : null;
    if (scope !== chatKey) {
      scope = chatKey;
      picked = null;
      drafts.clear();
      peopleById.clear();
      lastRooms.clear();
      lastItems.clear();
      updateEffects = fx.effects();
    } else {
      oldPositions = fx.positions(root);
    }

    var items = new Map((state.board || state.items || []).map(function (it) { return [it.id, it]; }));
    var workers = roster(state, items);
    var effects = updateEffects(Array.from(items.values()), state.memos || []);
    if (!workers.has(picked)) picked = null;

    var wrap = el('div', 'fl');
    var map = el('div', 'fl-map');
    var rooms = el('div', 'fl-rooms');
    rooms.setAttribute('role', 'group'); rooms.setAttribute('aria-label', 'Office floor');
    var rail = el('div', 'fl-rail');
    var btns = new Map();
    var by = new Map();
    workers.forEach(function (w) {
      var it = itemFor(w, items);
      var key = roomFor(w, it);
      if (!by.has(key)) by.set(key, []);
      by.get(key).push(w);
      lastRooms.set(w.id, key);
      lastItems.set(w.id, it && it.id);
    });
    lastRooms.forEach(function (_, id) {
      if (!workers.has(id)) { lastRooms.delete(id); lastItems.delete(id); drafts.delete(id); }
    });

    ROOMS.forEach(function (r) {
      var room = el('section', 'fl-room fl-room-' + r.key);
      room.setAttribute('aria-label', r.name);
      var list = by.get(r.key) || [];
      room.appendChild(floorBg(r.floor, r.tw, r.th, r.key));
      var name = el('h3', 'fl-name', r.name);
      name.appendChild(el('span', 'fl-count', String(list.length)));
      room.appendChild(name);
      var people = el('div', 'fl-people');
      list.forEach(function (w) {
        var it = itemFor(w, items);
        var isCodex = ((it && it.tier) || w.tier) === 'codex';
        var spot = el('div', 'fl-spot');
        if (r.key === 'mdr') {
          var desk = use('prop-work-desk', 48, 28);
          desk.setAttribute('class', 'fl-desk');
          spot.appendChild(desk);
        }
        var b = el('button', 'fl-p');
        b.type = 'button'; b.dataset.id = w.id; b.dataset.room = r.key;
        b.id = personId(w.id);
        b.setAttribute('aria-controls', 'office-crt');
        b.setAttribute('aria-haspopup', 'menu');
        b.setAttribute('aria-keyshortcuts', 'Shift+F10');
        b.setAttribute('aria-pressed', String(picked === w.id));
        b.setAttribute('aria-label', (w.label || w.id) + (isCodex ? ', codex' : '') + ', ' + (w.role || 'worker') + ', ' + r.name + (it ? ', ' + it.id + ' ' + it.status : ', idle'));
        var role = ROLES.test(w.role) ? w.role : 'builder';
        b.appendChild(use('sp-' + role + '-front', 48, 64, 'big'));
        b.appendChild(el('span', 'fl-person-name', w.label || w.id));
        if (isCodex) b.appendChild(el('span', 'codex-badge', 'codex'));
        var bubble = effects.bubbles.get(w.id) || effects.bubbles.get(w.role);
        if (!bubble && w.role === 'head') bubble = effects.bubbles.get('lead');
        if (bubble) {
          var speech = el('span', 'fl-bubble', bubble.text);
          speech.setAttribute('aria-hidden', 'true');
          b.appendChild(speech);
          fx.showBubble(speech, bubble);
        }
        b.addEventListener('click', function () {
          pick(picked === w.id ? null : w.id);
          if (picked && window.matchMedia('(max-width: 700px)').matches) rail.querySelector('.fl-side h2').focus();
        });
        fx.contextPress(b, function (x, y) { openPersonMenu(w, send, chatKey, x, y); });
        btns.set(w.id, b);
        spot.appendChild(b);
        people.appendChild(spot);
      });
      if (!list.length) people.appendChild(el('p', 'fl-none', r.none));
      room.appendChild(people);
      rooms.appendChild(room);
    });

    function close() {
      var trigger = btns.get(picked);
      pick(null);
      if (trigger) trigger.focus();
    }
    function pick(id) {
      picked = id;
      btns.forEach(function (b, key) { b.setAttribute('aria-pressed', String(id === key)); });
      var next = panel(state, send, workers.get(id), items, close);
      var current = rail.querySelector('.fl-side');
      if (current) current.replaceWith(next);
      else rail.appendChild(next);
    }
    rooms.addEventListener('keydown', function (e) {
      var buttons = Array.from(btns.values());
      var i = buttons.indexOf(document.activeElement);
      if (i < 0) return;
      var delta = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 0;
      if (delta) {
        e.preventDefault();
        buttons[(i + delta + buttons.length) % buttons.length].focus();
      }
    });
    wrap.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && picked) { e.preventDefault(); close(); }
    });

    var mapHead = el('div', 'fl-panel-head fl-map-head');
    mapHead.appendChild(el('h2', '', 'Office floor'));
    if (state._demo) {
      var replay = el('button', 'btn alt fl-replay', 'Replay shift');
      replay.id = 'office-replay';
      replay.type = 'button';
      replay.addEventListener('click', function () { fx.replay(state, window.OfficeApp.setState); });
      mapHead.appendChild(replay);
    }
    map.appendChild(mapHead);
    map.appendChild(rooms);
    rail.appendChild(whiteboard(items, effects));
    pick(picked);
    wrap.appendChild(map);
    wrap.appendChild(rail);
    root.replaceChildren(wrap);
    btns.forEach(function (b, id) { fx.walk(b, oldPositions.get(id)); });

    var target = activePerson ? btns.get(activePerson) : focusId && document.getElementById(focusId);
    if (target) {
      target.focus({ preventScroll: true });
      if (selection) target.setSelectionRange(selection[0], selection[1]);
    }
  };
})();
