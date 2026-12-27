const test = require('node:test')
const assert = require('node:assert/strict')
const { findProgram, childEnv, npxCacheDir } = require('./platform.js')
const codex = require('./codex.js')
const agy = require('./agy.js')

const mac = (files = [], env = {}) => ({ platform: 'darwin', env, home: '/Users/a b', exists: f => files.includes(f) })

test('findProgram on Windows returns the bare name without looking', () => {
  assert.equal(findProgram('agy', { platform: 'win32', env: {}, exists: () => assert.fail('looked') }), 'agy')
})

test('findProgram on macOS takes PATH in order, before the usual folders', () => {
  const env = { PATH: '/first:/second' }
  assert.equal(findProgram('agy', mac(['/opt/homebrew/bin/agy', '/second/agy', '/first/agy'], env)), '/first/agy')
  assert.equal(findProgram('agy', mac(['/opt/homebrew/bin/agy', '/second/agy'], env)), '/second/agy')
})

test('findProgram on macOS falls back to the usual folders in order', () => {
  const all = ['/opt/homebrew/bin/agy', '/usr/local/bin/agy', '/Users/a b/.local/bin/agy', '/Users/a b/.npm-global/bin/agy']
  all.forEach((file, i) => assert.equal(findProgram('agy', mac(all.slice(i))), file))
})

test('findProgram on macOS handles a folder with spaces and no match', () => {
  assert.equal(findProgram('agy', mac(['/My Tools/agy'], { PATH: '/My Tools' })), '/My Tools/agy')
  assert.equal(findProgram('agy', mac([], { PATH: '/bin' })), 'agy')
})

test('childEnv on macOS adds the node folder to a copy of env', () => {
  const env = { PATH: '/usr/bin', A: '1' }
  assert.deepEqual(childEnv({ platform: 'darwin', env }, '/My Tools/bin/node'), { PATH: '/usr/bin:/My Tools/bin', A: '1' })
  assert.equal(env.PATH, '/usr/bin')
  assert.equal(childEnv({ platform: 'darwin', env: {} }, '/n/node').PATH, '/n')
  assert.equal(childEnv({ platform: 'darwin', env: { PATH: '/n:/usr/bin' } }, '/n/node').PATH, '/n:/usr/bin')
})

test('childEnv on Windows returns env unchanged', () => {
  const env = { Path: 'C:\\x' }
  assert.equal(childEnv({ platform: 'win32', env }, 'C:\\node\\node.exe'), env)
  assert.deepEqual(env, { Path: 'C:\\x' })
})

test('npxCacheDir for macOS and Windows', () => {
  assert.equal(npxCacheDir({ platform: 'darwin', home: '/Users/a b' }), '/Users/a b/.npm/_npx')
  assert.equal(npxCacheDir({ platform: 'win32', home: 'C:\\Users\\a b' }), 'C:\\Users\\a b\\AppData\\Local\\npm-cache\\_npx')
})

test('codex: CODEX_EXE wins on both', () => {
  for (const platform of ['darwin', 'win32']) {
    assert.equal(codex.resolveExe({ platform, env: { CODEX_EXE: '/x y/codex' }, exec: () => assert.fail('ran') }), '/x y/codex')
  }
})

test('codex on macOS finds codex and never runs PowerShell', () => {
  let runs = 0
  const exec = () => { runs++; return '' }
  assert.equal(codex.resolveExe({ ...mac(['/opt/homebrew/bin/codex']), exec }), '/opt/homebrew/bin/codex')
  assert.equal(codex.resolveExe({ ...mac(), exec }), 'codex')
  assert.equal(runs, 0)
})

test('codex on Windows takes the npm exe, then asks PowerShell', () => {
  const env = { APPDATA: 'C:\\Users\\a b\\AppData\\Roaming' }
  const npm = codex.resolveExe({ platform: 'win32', env, exists: () => true, exec: () => assert.fail('ran') })
  assert.ok(npm.startsWith(env.APPDATA) && npm.endsWith('codex.exe'))
  const app = 'C:\\App\\app\\resources\\codex.exe'
  const exec = cmd => { assert.equal(cmd, 'powershell'); return 'C:\\App\r\n' }
  assert.equal(codex.resolveExe({ platform: 'win32', env, exists: f => f === app, exec }), app)
  assert.equal(codex.resolveExe({ platform: 'win32', env, exists: () => false, exec }), 'codex')
})

test('agy: AGY_EXE wins, else findProgram', () => {
  assert.equal(agy.resolveExe(mac(['/usr/local/bin/agy'], { AGY_EXE: '/x y/agy' })), '/x y/agy')
  assert.equal(agy.resolveExe(mac(['/usr/local/bin/agy'])), '/usr/local/bin/agy')
  assert.equal(agy.resolveExe({ platform: 'win32', env: {} }), 'agy')
})
