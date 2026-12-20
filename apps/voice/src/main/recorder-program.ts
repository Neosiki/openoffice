/**
 * Which recorder may be started. It opens the microphone of whoever sits at the
 * computer, so only an installed app finds one by itself: its own. Everywhere
 * else the person who runs the app or a test names it.
 */
import { existsSync } from 'node:fs'
import { findRecorderProgram, type RecorderHost } from '@genoffice/voice-recorder'
import { DocError } from '@genoffice/voice-note'

export function recorderProgram(places: {
  packaged: boolean
  resourcesPath: string
  env: NodeJS.ProcessEnv
  exists?: (path: string) => boolean
}): string | null {
  const { packaged, resourcesPath, env, exists = existsSync } = places
  // `from` is empty: no build of this repository is looked for.
  if (packaged) return findRecorderProgram({ resourcesPath, exists, from: [] })
  const named = env.IEUM_VOICE_RECORDER
  return named && exists(named) ? named : null
}

/** For what starts a recorder. One that is running already is found without its program. */
export function withProgram(host: RecorderHost): RecorderHost {
  if (!host.program) throw new DocError('not-possible')
  return host
}
