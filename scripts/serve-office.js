// Serve the Office app with live data: static files from office-app/, and index.json / state*.json
// from ~/.claude/boards/office (where the mod writes them). Read-only: commands need the desktop app.
// Usage: node scripts/serve-office.js [port]   (default 8769)
const http = require('http')
const fs = require('fs')
const path = require('path')
const os = require('os')

const port = Number(process.argv[2]) || 8769
const appDir = path.join(__dirname, '..', 'office-app')
const stateDir = path.join(os.homedir(), '.claude', 'boards', 'office')
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.ttf': 'font/ttf' }
const STATE = /^\/(index|state(?:-[A-Za-z0-9_-]+)?)\.json$/

http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0])
  const m = STATE.exec(url)
  const file = m ? path.join(stateDir, m[1] + '.json') : path.join(appDir, url === '/' ? 'index.html' : url)
  if (!m && !file.startsWith(appDir)) { res.writeHead(403); return res.end() }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found') }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' })
    res.end(data)
  })
}).listen(port, '127.0.0.1', () => console.log(`Office app with live data: http://localhost:${port}/`))
