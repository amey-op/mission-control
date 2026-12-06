(function () {
  'use strict';
  var S = (window.OfficeScreens = window.OfficeScreens || {});
  var fx = window.OfficeFX;
  var picked = null;
  var scope;
  var drafts = new Map();
  var previousScenes = new Map();
  var currentScene;
  var updateEffects = fx.effects();
  // Floor coordinates shared with hooks/office/map.ts.
  var FLOOR_W = 480;
  var FLOOR_H = 608;
  var ROLES = /^(analyst|builder|designer|head|manager|marketer|researcher|reviewer|writer)$/;
  var PERSON_ACTIONS = [['Nudge', 'steer'], ['Pause', 'pause'], ['Resume', 'resume'], ['Stop', 'stop']];

  function personId(id) { return 'office-person-' + id; }

  document.addEventListener('pointerdown', function (e) {
    var menu = document.querySelector('.fl-context:popover-open');
    if (menu && !menu.contains(e.target)) menu.hidePopover();
  }, true);

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function itemFor(w, items) {
    return items.get(w.item) || (w.id && Array.from(items.values()).find(function (item) { return item.owner === w.id; }));
  }

  function sceneInput(state, items) {
    var workers = new Map((state.workers || []).map(function (w) { return [w.item, w]; }));
    var board = Array.from(items.values(), function (it) {
      var worker = workers.get(it.id);
      var owner = it.owner || (worker && worker.id);
      return Object.assign({}, it, {
        owner: owner,
        ownerKind: it.ownerKind || (owner && owner !== 'head' ? 'agent' : undefined),
        role: ROLES.test(it.role) ? it.role : (worker && ROLES.test(worker.role) ? worker.role : undefined),
        rework: Number(it.rework) || 0
      });
    });
    var agents = new Map((state.agents || []).map(function (agent) { return [agent.id, agent]; }));
    (state.workers || []).forEach(function (w) {
      if (!w.id || agents.has(w.id) || w.id === 'head' || w.role === 'head') return;
      if (w.status === 'running' || w.state === 'running' || (state._demo && w.role === 'reviewer')) {
        agents.set(w.id, { id: w.id, type: w.role || 'builder', status: 'running', description: '' });
      }
    });
    var phase = (state.run || {}).phase || state.phase;
    var planState = state.planState || (phase === 'approve' || (!state._demo && state.plan) ? 'proposed' : phase);
    return { items: board, agents: Array.from(agents.values()), planState: planState };
  }

  function roster(scene) {
    var people = new Map(scene.people.map(function (p) { return [p.id, p]; }));
    var seats = new Map(scene.seats.map(function (s) { return [s.id, s]; }));
    return new Map(scene.hits.map(function (hit) {
      var p = people.get(hit.id);
      return [hit.id, {
        key: hit.id,
        id: p && (p.agentId || (p.role === 'head' ? 'head' : undefined)),
        label: hit.name,
        item: hit.itemId,
        role: seats.get(hit.id).role
      }];
    }));
  }

  function sceneFrames(frames) {
    var layer = el('div', 'fl-frames');
    layer.setAttribute('aria-hidden', 'true');
    frames.forEach(function (frame) {
      // Each SVG owns its definitions and its animation timeline.
      var img = el('img');
      img.alt = '';
      img.src = 'data:image/svg+xml,' + encodeURIComponent(frame);
      layer.appendChild(img);
    });
    return layer;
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
    menu.setAttribute('aria-label', 'Actions for ' + w.label);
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
    function anchor() { return chatKey === scope && document.getElementById(personId(w.key)); }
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

  function panel(state, send, w, items, people, close) {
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
      return (item === it || (w.id && item.owner === w.id)) && item.handoff && item.handoff.summary;
    }).sort(function (a, b) {
      return (b.handoffAt || b.doneAt || 0) - (a.handoffAt || a.doneAt || 0) || Number(b === it) - Number(a === it);
    })[0];
    var memo = memoFor(w, state.memos || [], true);
    screen.appendChild(el('h3', '', w.label));
    if (handoff) screen.appendChild(el('p', '', handoff.handoff.summary));
    else screen.appendChild(el('p', 'fl-crt-muted', 'No hand-off recorded.'));
    if (memo) {
      var author = Array.from(people.values()).find(function (p) {
        return (p.id && p.id === memo.from) || p.role === memo.from || (p.role === 'head' && memo.from === 'lead');
      });
      screen.appendChild(el('p', 'fl-crt-meta', 'Memo from ' + (author ? author.label : 'a coworker')));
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
    if (!w.id) return side;

    var id = 'fl-steer-' + w.id;
    var lab = el('label', 'fl-lab', 'Nudge ' + w.label); lab.htmlFor = id;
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

    var menu = el('div', 'fl-menu'); menu.setAttribute('role', 'group'); menu.setAttribute('aria-label', 'Actions for ' + w.label);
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
    var focus = document.activeElement;
    var focusId = scope === chatKey && root.contains(focus) && focus.id;
    var selection = focusId && focus.tagName === 'TEXTAREA' ? [focus.selectionStart, focus.selectionEnd] : null;
    if (scope !== chatKey) {
      scope = chatKey;
      picked = null;
      drafts.clear();
      updateEffects = fx.effects();
    }

    var items = new Map((state.board || state.items || []).map(function (it) { return [it.id, it]; }));
    var input = sceneInput(state, items);
    var signature = JSON.stringify(input);
    if (!currentScene || currentScene.chatKey !== chatKey || currentScene.signature !== signature || !root.contains(currentScene.layer)) {
      var scene = window.OfficeScene.render(Object.assign(input, {
        clock: performance.now() / 1000,
        prev: previousScenes.get(chatKey)
      }));
      previousScenes.set(chatKey, { items: input.items, people: scene.people, seats: scene.seats, tracks: scene.tracks });
      currentScene = { chatKey: chatKey, signature: signature, data: scene, layer: sceneFrames(scene.frames) };
    }
    var workers = roster(currentScene.data);
    var effects = updateEffects(Array.from(items.values()), state.memos || []);
    if (!workers.has(picked)) picked = null;

    var wrap = el('div', 'fl');
    var map = el('div', 'fl-map');
    var floor = el('div', 'fl-scene');
    floor.style.aspectRatio = FLOOR_W + ' / ' + FLOOR_H;
    floor.setAttribute('role', 'group'); floor.setAttribute('aria-label', 'Office floor');
    floor.appendChild(currentScene.layer);
    var rail = el('div', 'fl-rail');
    var btns = new Map();
    currentScene.data.hits.forEach(function (hit) {
      var w = workers.get(hit.id);
      var it = itemFor(w, items);
      var b = el('button', 'fl-p');
      b.type = 'button';
      b.id = personId(hit.id);
      b.style.left = (hit.x / FLOOR_W * 100) + '%';
      b.style.top = (hit.y / FLOOR_H * 100) + '%';
      b.style.width = (hit.w / FLOOR_W * 100) + '%';
      b.style.height = (hit.h / FLOOR_H * 100) + '%';
      b.setAttribute('aria-controls', 'office-crt');
      b.setAttribute('aria-label', w.label + (it ? ', ' + it.id + ' ' + it.status : ''));
      if (w.id) {
        b.setAttribute('aria-haspopup', 'menu');
        b.setAttribute('aria-keyshortcuts', 'Shift+F10');
        fx.contextPress(b, function (x, y) { openPersonMenu(w, send, chatKey, x, y); });
      }
      b.addEventListener('click', function () {
        pick(picked === hit.id ? null : hit.id);
        if (picked && window.matchMedia('(max-width: 700px)').matches) rail.querySelector('.fl-side h2').focus();
      });
      btns.set(hit.id, b);
      floor.appendChild(b);
    });

    function close() {
      var trigger = btns.get(picked);
      pick(null);
      if (trigger) trigger.focus();
    }
    function pick(id) {
      picked = id;
      btns.forEach(function (b, key) { b.setAttribute('aria-pressed', String(id === key)); });
      var next = panel(state, send, workers.get(id), items, workers, close);
      var current = rail.querySelector('.fl-side');
      if (current) current.replaceWith(next);
      else rail.appendChild(next);
    }
    floor.addEventListener('keydown', function (e) {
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
    map.appendChild(floor);
    rail.appendChild(whiteboard(items, effects));
    pick(picked);
    wrap.appendChild(map);
    wrap.appendChild(rail);
    root.replaceChildren(wrap);
    var target = focusId && document.getElementById(focusId);
    if (target) {
      target.focus({ preventScroll: true });
      if (selection) target.setSelectionRange(selection[0], selection[1]);
    }
  };
})();
