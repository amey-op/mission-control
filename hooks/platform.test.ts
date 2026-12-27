import { expect, test } from 'claude-code/testing'

import { projectFolder } from './office/transcript'
import { appDataFrom, homeFrom } from './platform'
import { boardDir, homeOf, scanSkills, type SkillScanHost } from './shared'

const MAC = { HOME: '/Users/x' }
const WIN = { USERPROFILE: 'C:\\Users\\x y', HOME: '/c/Users/x', APPDATA: 'C:\\Users\\x y\\AppData\\Roaming' }

test('home folder on Windows and macOS', () => {
  expect(homeFrom(WIN)).toBe('C:\\Users\\x y')
  expect(homeFrom(MAC)).toBe('/Users/x')
  expect(homeFrom({ USERPROFILE: '', HOME: '/Users/x y' })).toBe('/Users/x y')
  expect(homeFrom({ USERPROFILE: '', HOME: '' })).toBe(undefined)
  expect(homeFrom({})).toBe(undefined)
})

test('app data folder on Windows and macOS', () => {
  expect(appDataFrom('windows', WIN)).toBe('C:\\Users\\x y\\AppData\\Roaming')
  expect(appDataFrom('unknown', WIN)).toBe('C:\\Users\\x y\\AppData\\Roaming')
  expect(appDataFrom('windows', { USERPROFILE: 'C:\\Users\\x', APPDATA: '' })).toBe(undefined)
  expect(appDataFrom('macos', MAC)).toBe('/Users/x/Library/Application Support')
  expect(appDataFrom('macos', { APPDATA: '', HOME: '/Users/x y' })).toBe('/Users/x y/Library/Application Support')
  expect(appDataFrom('macos', { HOME: '' })).toBe(undefined)
  expect(appDataFrom('linux', MAC)).toBe(undefined)
})

test('a macOS home gives .claude paths', async () => {
  const home = await homeOf({ env: { profile: async () => homeFrom(MAC) } } as never)
  expect(boardDir(home, 'main')).toBe('/Users/x/.claude/boards/main')
})

test('project folder names on macOS and Windows', () => {
  expect(projectFolder('/Users/x/my app')).toBe('-Users-x-my-app')
  expect(projectFolder('C:/dev/my app')).toBe('C--dev-my-app')
})

const ROOT = '/Users/x/Library/Application Support/Claude/local-agent-mode-sessions'

const scan = async (dirs: Record<string, string[]>, files: Record<string, string>) => {
  let found: { name: string; source: string }[] = []
  await scanSkills({
    env: { profile: async () => homeFrom(MAC) },
    appData: async () => appDataFrom('macos', MAC),
    session: { cwd: async () => '/Users/x/my app' },
    fs: {
      list: async (p: string) => {
        if (!dirs[p]) throw new Error('missing')
        return dirs[p].map(name => ({ name }))
      },
      read: async (p: string) => {
        if (files[p] === undefined) throw new Error('missing')
        return files[p]
      },
    },
    skills: { set: async (c: (s: never[]) => typeof found) => (found = c([])) },
  } as unknown as SkillScanHost)
  return found
}

test('skills from the macOS desktop folder are found', async () => {
  const rpm = `${ROOT}/a/b/rpm`
  const found = await scan(
    { [ROOT]: ['a'], [`${ROOT}/a`]: ['b'], [rpm]: ['plugin_p'], [`${rpm}/plugin_p/skills`]: ['s'] },
    { [`${rpm}/plugin_p/skills/s/SKILL.md`]: '---\nname: s\ndescription: d\n---\n' },
  )
  expect(found.map(s => [s.name, s.source])).toEqual([['plugin_p:s', 'Plugin: plugin_p']])
})

test('a missing desktop folder is not an error', async () => {
  expect(await scan({}, {})).toEqual([])
})
