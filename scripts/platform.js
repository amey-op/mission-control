// Starting programs on macOS as well as Windows. Every input can be passed in, so both can be tested on either.
const fs = require('fs')
const os = require('os')
const path = require('path')

// Windows finds a bare name by itself. Elsewhere look on PATH, then in the usual install folders:
// an app opened from the Dock may get a short PATH.
function findProgram(name, { platform = process.platform, env = process.env, home = os.homedir(), exists = fs.existsSync } = {}) {
  if (platform === 'win32') return name
  const dirs = [...(env.PATH || '').split(':').filter(Boolean), '/opt/homebrew/bin', '/usr/local/bin',
    path.posix.join(home, '.local', 'bin'), path.posix.join(home, '.npm-global', 'bin')]
  return dirs.map(dir => path.posix.join(dir, name)).find(file => exists(file)) || name
}

// npm's codex starts with '#!/usr/bin/env node', so off Windows the running node's folder must be on PATH.
function childEnv({ platform = process.platform, env = process.env } = {}, execPath = process.execPath) {
  if (platform === 'win32') return env
  const dirs = (env.PATH || '').split(':').filter(Boolean)
  const node = path.posix.dirname(execPath)
  if (!dirs.includes(node)) dirs.push(node)
  return { ...env, PATH: dirs.join(':') }
}

function npxCacheDir({ platform = process.platform, home = os.homedir() } = {}) {
  return platform === 'win32'
    ? path.win32.join(home, 'AppData', 'Local', 'npm-cache', '_npx')
    : path.posix.join(home, '.npm', '_npx')
}

module.exports = { findProgram, childEnv, npxCacheDir }
