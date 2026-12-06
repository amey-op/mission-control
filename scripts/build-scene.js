const { spawnSync } = require('node:child_process');
const { existsSync, readdirSync } = require('node:fs');
const { homedir } = require('node:os');
const { join, resolve } = require('node:path');

const root = resolve(__dirname, '..');
const cache = join(homedir(), 'AppData', 'Local', 'npm-cache', '_npx');
const esbuild = existsSync(cache) && readdirSync(cache).sort().reverse()
  .map(entry => join(cache, entry, 'node_modules', 'esbuild', 'bin', 'esbuild'))
  .find(entry => existsSync(entry));

const args = [
  'hooks/office/browser.ts', '--bundle', '--format=iife', '--global-name=OfficeScene',
  '--minify', '--outfile=office-app/scene.js', '--footer:js=window.OfficeScene=OfficeScene',
];
const result = esbuild
  ? spawnSync(process.execPath, [esbuild, ...args], { cwd: root, stdio: 'inherit' })
  : spawnSync('npx', ['-y', 'esbuild', ...args], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });

if (result.error) throw result.error;
if (result.status !== 0) process.exitCode = result.status ?? 1;
