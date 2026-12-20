/**
 * Installing over a recording, and uninstalling under one, lets it finish first.
 *
 * The installer ends programs. This is for a computer that is thrown away after
 * it, a runner of GitHub, and is left out everywhere else: on a person's computer
 * a mistake in here ends what they are working with.
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { startRecording, type Recording } from '../src'
import { clearRooms, isRunning, room, until, wait } from './room/room'

const { GITHUB_ACTIONS, RUNNER_ENVIRONMENT, IEUM_INSTALLER, IEUM_INSTALLED } = process.env
const here =
  process.platform === 'win32' &&
  GITHUB_ACTIONS === 'true' &&
  RUNNER_ENVIRONMENT === 'github-hosted' &&
  Boolean(IEUM_INSTALLER && IEUM_INSTALLED)

let recording: Recording | null = null
afterEach(async () => {
  recording?.detach()
  delete process.env.IEUM_VOICE_TEST_INPUT
  await clearRooms()
})

describe.runIf(here)('a recording', () => {
  const folder = IEUM_INSTALLED ?? ''
  const program = join(folder, 'resources/native/ieum-voice-recorder.exe')

  it.each(['installed over', 'uninstalled'])(
    'is finished before the app is %s',
    async (how) => {
      const place = room()
      process.env.IEUM_VOICE_TEST_INPUT = place.env.IEUM_VOICE_TEST_INPUT
      // the one that plays a sound, in the place of the one that ships
      copyFileSync(place.recorder, program)
      place.host.program = program
      const order = { session: place.session, microphone: 'test-1' }
      recording = await startRecording(place.host, order)
      const pid = await place.recorderPid()
      await until('some sound', () => recording!.status.durationMs > 2_000)

      const run =
        how === 'uninstalled'
          ? spawnSync(join(folder, 'Uninstall IeumOffice.exe'), ['/S', `_?=${folder}`], {
              windowsVerbatimArguments: true,
            })
          : spawnSync(IEUM_INSTALLER!, ['/S'])
      expect(run.status).toBe(0)
      expect(isRunning(pid)).toBe(false)
      expect(place.sessionJson()).toMatchObject({ state: 'finished', finishReason: 'system' })
      // and nothing brings it back
      await wait(3_000)
      expect(place.processes()).toEqual([])
      if (how === 'uninstalled') expect(existsSync(program)).toBe(false)
      else expect(readFileSync(program).includes('IEUM_VOICE_TEST_INPUT')).toBe(false)
    },
    300_000,
  )
})
