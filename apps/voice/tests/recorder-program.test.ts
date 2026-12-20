/**
 * Which recorder the app may start. The one a build of this repository leaves in
 * `target/release` opens the real microphone, so a test or a development run
 * never finds it by itself. Nothing is started here.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recorderProgram, withProgram } from '../src/main/recorder-program'

const everywhere = () => true
const resourcesPath = join('C:', 'App', 'resources')

describe('the recorder of an app that is not installed', () => {
  let dir = ''
  beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'recorder-'))))
  afterEach(() => rmSync(dir, { recursive: true }))

  it('is none when none was named, whatever lies in the repository', () => {
    expect(
      recorderProgram({ packaged: false, resourcesPath, env: {}, exists: everywhere }),
    ).toBeNull()
    // as it is run here, where the release build may well be there
    expect(recorderProgram({ packaged: false, resourcesPath, env: {} })).toBeNull()
  })

  it('is the one that was named, and no other when that is not there', () => {
    const named = join(dir, 'ieum-voice-recorder.exe')
    const places = { packaged: false, resourcesPath, env: { IEUM_VOICE_RECORDER: named } }
    expect(recorderProgram(places)).toBeNull()
    writeFileSync(named, '')
    expect(recorderProgram(places)).toBe(named)
  })
})

describe('the recorder of an installed app', () => {
  const env = { IEUM_VOICE_RECORDER: join('C:', 'elsewhere', 'ieum-voice-recorder.exe') }

  it('is its own, whatever the surroundings name', () => {
    const found = recorderProgram({ packaged: true, resourcesPath, env, exists: everywhere })
    expect(found).toContain(join(resourcesPath, 'native'))
  })

  it('is none when its own is missing, not one of a repository', () => {
    const exists = (path: string) => !path.startsWith(resourcesPath)
    expect(recorderProgram({ packaged: true, resourcesPath, env, exists })).toBeNull()
  })
})

it('nothing is started without a program', () => {
  const host = { home: '', relaunch: [], mayUseMicrophone: () => Promise.resolve(true) }
  expect(() => withProgram({ ...host, program: '' })).toThrow('not-possible')
  expect(withProgram({ ...host, program: 'recorder' }).program).toBe('recorder')
})
