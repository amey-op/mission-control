// Where the home folder and Claude's desktop data live. Pure: the caller reads the platform and environment.

export type EnvValues = { USERPROFILE?: string; HOME?: string; APPDATA?: string }

/** Windows sets USERPROFILE; macOS and Linux set HOME. */
export const homeFrom = (env: EnvValues): string | undefined => env.USERPROFILE || env.HOME || undefined

/** The folder Claude's desktop app keeps its `Claude/` data under. */
export const appDataFrom = (platform: string, env: EnvValues): string | undefined => {
  if (env.APPDATA) return env.APPDATA
  const home = homeFrom(env)
  return platform === 'macos' && home ? `${home}/Library/Application Support` : undefined
}
