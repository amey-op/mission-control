(function () {
  'use strict';

  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  var demoStart;
  var replaying = false;

  function effects() {
    var previous;
    var seen = new Set();
    var bubbles = new Map();
    var stamps = new Map();

    return function update(items, memos) {
      var now = performance.now();
      var next = new Map(items.map(function (item) { return [item.id, item.status]; }));
      var keys = new Set();
      memos.forEach(function (memo) {
        var key = memo.id || JSON.stringify([memo.at || memo.t, memo.from, memo.to, memo.text]);
        keys.add(key);
        if (previous && !seen.has(key) && memo.from && memo.text) {
          bubbles.set(memo.from, { text: memo.text, at: now });
        }
      });
      if (previous) next.forEach(function (status, id) {
        if (status === 'done' && previous.has(id) && previous.get(id) !== 'done') stamps.set(id, now);
      });
      bubbles.forEach(function (bubble, from) { if (now - bubble.at >= 4000) bubbles.delete(from); });
      stamps.forEach(function (at, id) { if (now - at >= 750 || next.get(id) !== 'done') stamps.delete(id); });
      previous = next;
      seen = keys;
      return { bubbles: bubbles, stamps: stamps };
    };
  }

  // Capture before the old floor is replaced. An update mid-walk continues from the visible position.
  function positions(root) {
    return new Map(Array.from(root.querySelectorAll('.fl-p'), function (actor) {
      return [actor.dataset.id, {
        rect: actor.getBoundingClientRect(),
        room: actor.dataset.room,
        walking: actor.classList.contains('fl-walking')
      }];
    }));
  }

  function walk(actor, from) {
    if (reduced.matches || !from || (actor.dataset.room === from.room && !from.walking)) return;
    var rect = actor.getBoundingClientRect();
    var x = from.rect.left - rect.left, y = from.rect.top - rect.top;
    var distance = Math.hypot(x, y);
    if (distance < 2) return;
    var duration = Math.max(180, Math.min(900, distance * 1.65));
    var sprite = actor.querySelector('use');
    var base = sprite.getAttribute('href');
    var direction = Math.abs(x) > Math.abs(y) ? 'S' : y > 0 ? 'B' : 'F';
    var prefix = base.replace(/front$/, 'walk' + direction);
    actor.style.setProperty('--walk-x', x + 'px');
    actor.style.setProperty('--walk-y', y + 'px');
    actor.style.setProperty('--walk-time', duration + 'ms');
    actor.classList.add('fl-walking');
    if (direction === 'S' && x > 0) actor.classList.add('fl-facing-left');
    var frame = 0;
    sprite.setAttribute('href', prefix + frame);
    var frames = setInterval(function () {
      if (!actor.isConnected || reduced.matches) { finish(); return; }
      frame = (frame + 1) % 4;
      sprite.setAttribute('href', prefix + frame);
    }, 100);
    function finish() {
      clearInterval(frames);
      actor.classList.remove('fl-walking', 'fl-facing-left');
      sprite.setAttribute('href', base);
    }
    setTimeout(finish, duration + 40);
  }

  function showBubble(node, bubble) {
    var elapsed = performance.now() - bubble.at;
    if (elapsed >= 4000) { node.remove(); return; }
    node.style.animationDelay = -elapsed + 'ms';
    setTimeout(function () { node.remove(); }, 4000 - elapsed);
  }

  function replay(state, publish) {
    if (!state._demo || replaying) return;
    demoStart = demoStart || state;
    var item = demoStart.items.find(function (row) { return row.status === 'doing' && row.owner; });
    if (!item) return;
    replaying = true;
    function step(status, text, rework) {
      var at = Date.now();
      publish(Object.assign({}, demoStart, {
        updatedAt: at,
        items: demoStart.items.map(function (row) {
          return row === item ? Object.assign({}, row, { status: status, rework: rework }) : row;
        }),
        memos: demoStart.memos.concat({ from: item.owner, at: at, text: text })
      }));
    }
    publish(demoStart);
    setTimeout(function () { step('review', 'Order form is ready for review.', 0); }, 350);
    setTimeout(function () { step('todo', 'I’ll add a check for empty orders.', 1); }, 1900);
    setTimeout(function () { step('doing', 'Back at my desk to run the checks.', 1); }, 3450);
    setTimeout(function () {
      replaying = false;
      step('done', 'Checks passed. The order form is done.', 1);
    }, 5000);
  }

  function contextPress(button, open) {
    var press = null;
    var held = null;
    function cancel() {
      if (press) clearTimeout(press.timer);
      press = null;
    }
    button.addEventListener('pointerdown', function (e) {
      cancel();
      held = null;
      if (e.pointerType === 'mouse' || e.button !== 0 || !e.isPrimary) return;
      press = { id: e.pointerId, x: e.clientX, y: e.clientY };
      press.timer = setTimeout(function () {
        held = press;
        cancel();
        if (button.isConnected) open(held.x, held.y);
      }, 500);
    });
    button.addEventListener('pointermove', function (e) {
      if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) cancel();
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (name) { button.addEventListener(name, cancel); });
    button.addEventListener('click', function (e) {
      if (held && e.detail) { held = null; e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);
    button.addEventListener('contextmenu', function (e) {
      e.preventDefault();
      if (held) return;
      if (press) {
        // Some browsers offer their own touch menu before the hold timer finishes.
        return;
      }
      open(e.clientX, e.clientY);
    });
    button.addEventListener('keydown', function (e) {
      if (e.key !== 'ContextMenu' && !(e.shiftKey && e.key === 'F10')) return;
      e.preventDefault();
      if (e.repeat) return;
      var rect = button.getBoundingClientRect();
      open(rect.left, rect.bottom);
    });
  }

  window.OfficeFX = { effects: effects, positions: positions, walk: walk, showBubble: showBubble, replay: replay, contextPress: contextPress };
})();
