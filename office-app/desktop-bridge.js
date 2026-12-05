// Desktop bridge for the Office app when it runs as an installed Claude artifact app.
// The mod writes ~/.claude/boards/office/index.json, state-<id>.json and state.json, and reads inbox/*.json.
// In the installed app there is no local server, so this file answers app.js's fetch() of those JSON files
// from disk through the desktop capability, and writes the app's commands into inbox/.
// Outside the installed app (a browser, the static server) it does nothing.
(function () {
  'use strict';
  var DIR = '~/.claude/boards/office';
  var STATE_FILE = /^(?:\.\/)?(index|state(?:-[A-Za-z0-9_-]+)?)\.json(?:\?.*)?$/;

  function start(desktop) {
    if (!desktop || !desktop.fs) return;
    var fs = desktop.fs;
    var nativeFetch = window.fetch.bind(window);

    // app.js loads 'index.json', 'state-<id>.json' and 'state.json' by relative URL; answer those from disk
    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      var m = STATE_FILE.exec(url);
      if (!m) return nativeFetch(input, init);
      return fs.readFile(DIR + '/' + m[1] + '.json', 'utf8').then(function (text) {
        return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json' } });
      }, function (err) {
        var code = String(err && err.message || '').startsWith('ENOENT') ? 404 : 500;
        return new Response('{}', { status: code, statusText: String(err && err.message || 'read failed') });
      });
    };

    // commands: write to a temp name then rename, so the mod never reads half a file
    function writer(cmd) {
      var name = String(cmd.nonce || Date.now()).replace(/[^A-Za-z0-9_-]/g, '');
      var tmp = DIR + '/inbox/.' + name + '.tmp';
      var dest = DIR + '/inbox/' + name + '.json';
      fs.mkdir(DIR + '/inbox', { recursive: true })
        // the mod drops commands without the current hello nonce (it writes hello.json)
        .then(function () { return fs.readFile(DIR + '/hello.json', 'utf8').then(function (t) { return JSON.parse(t).nonce; }, function () { return undefined; }); })
        .then(function (hello) { var out = Object.assign({}, cmd); if (hello) out.hello = hello; return fs.writeFile(tmp, JSON.stringify(out), 'utf8'); })
        .then(function () { return fs.rename(tmp, dest); })
        .then(function () { if (window.OfficeApp) window.OfficeApp.toast('Sent: ' + cmd.type); })
        .catch(function (e) { if (window.OfficeApp) window.OfficeApp.toast('Could not send: ' + e.message); });
    }
    function hook() {
      if (window.OfficeApp) window.OfficeApp.setWriter(writer);
      else setTimeout(hook, 200);
    }
    hook();

    if (desktop.app && desktop.app.dock) desktop.app.dock.setIcon(icon()).catch(function () {});
  }

  // a 256 px pixel icon in the app's palette (read from the CSS variables)
  function icon() {
    var c = document.createElement('canvas');
    c.width = c.height = 256;
    var g = c.getContext('2d');
    var css = getComputedStyle(document.documentElement);
    var v = function (n, d) { return (css.getPropertyValue(n) || '').trim() || d; };
    g.fillStyle = v('--green-dk', '#0f3d2e'); g.fillRect(0, 0, 256, 256);
    g.fillStyle = v('--green-lt', '#5fb38a'); g.fillRect(32, 64, 192, 112);
    g.fillStyle = v('--paper', '#f2efe6'); g.fillRect(48, 80, 160, 80);
    g.fillStyle = v('--green-dk', '#0f3d2e'); g.fillRect(112, 176, 32, 32); g.fillRect(80, 208, 96, 16);
    return c.toDataURL('image/png');
  }

  if (window.claude && typeof window.claude.use === 'function') {
    window.claude.use('desktop').then(start, function () {});
  }
})();
