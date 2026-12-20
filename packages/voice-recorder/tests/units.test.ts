import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  findRecorderProgram,
  mayUseMicrophone,
  readyRecorderProgram,
  relaunchCommand,
  type AppFacts,
} from '../src'
import { recorderEnv } from '../src/app'

const app = (facts: Partial<AppFacts>): AppFacts => ({
  platform: 'linux',
  packaged: true,
  execPath: '/opt/app/app',
  args: [],
  env: {},
  ...facts,
})

describe('starting the app again', () => {
  it('uses the program itself where that stays in its place', () => {
    const execPath = 'C:\\Apps\\App.exe'
    expect(relaunchCommand(app({ platform: 'win32', execPath, args: ['C:\\x.docx'] }))).toEqual([
      execPath,
    ])
    expect(relaunchCommand(app({}))).toEqual(['/opt/app/app'])
  })

  it('asks Windows for an app from the store, whose folder changes', () => {
    const facts = app({
      platform: 'win32',
      execPath: 'C:\\Program Files\\WindowsApps\\Some.App_1.2.3.0_x64__abc123def\\app\\App.exe',
      env: { SystemRoot: 'D:\\Windows' },
      store: { applicationId: 'App' },
    })
    expect(relaunchCommand(facts)).toEqual([
      'D:\\Windows\\explorer.exe',
      'shell:AppsFolder\\Some.App_abc123def!App',
    ])
  })

  it('opens the bundle on a Mac and the image on Linux', () => {
    const execPath = '/Applications/An App.app/Contents/MacOS/An App'
    expect(relaunchCommand(app({ platform: 'darwin', execPath }))).toEqual([
      '/usr/bin/open',
      '-n',
      '/Applications/An App.app',
    ])
    const env = { APPIMAGE: '/home/me/App.AppImage' }
    expect(relaunchCommand(app({ execPath: '/tmp/.mount_x/app', env }))).toEqual([env.APPIMAGE])
  })

  it('keeps the arguments of a development run', () => {
    expect(relaunchCommand(app({ packaged: false, args: ['.'] }))).toEqual(['/opt/app/app', '.'])
  })

  it('leaves out what belongs to the app that is gone', () => {
    const env = { PATH: 'x', ELECTRON_RUN_AS_NODE: '1', LD_LIBRARY_PATH: 'y', APPDIR: 'z' }
    expect(recorderEnv(env)).toEqual({ PATH: 'x' })
  })
})

describe('the permission for the microphone', () => {
  const says = (status: string, asked = false) => ({
    getMediaAccessStatus: () => status,
    askForMediaAccess: () => Promise.resolve(asked),
  })
  it('is asked for on a Mac and looked up on Windows', async () => {
    expect(await mayUseMicrophone(says('not-determined', true), 'darwin')).toBe(true)
    expect(await mayUseMicrophone(says('denied', false), 'darwin')).toBe(false)
    expect(await mayUseMicrophone(says('denied'), 'win32')).toBe(false)
    expect(await mayUseMicrophone(says('granted'), 'win32')).toBe(true)
    expect(await mayUseMicrophone(says('unknown'), 'linux')).toBe(true)
  })
})

describe('the program', () => {
  it('is the installed one, or the one built here', () => {
    const installed = join('res', 'native', 'ieum-voice-recorder.exe')
    const has = (...paths: string[]) => ({
      exists: (p: string) => paths.includes(p),
      platform: 'win32' as const,
      from: [join('repo', 'apps', 'shell')],
    })
    expect(findRecorderProgram({ ...has(installed), resourcesPath: 'res' })).toBe(installed)
    const built = join(
      ...['repo', 'packages', 'voice-recorder', 'native', 'target', 'release'],
      'ieum-voice-recorder.exe',
    )
    expect(findRecorderProgram({ ...has(built), resourcesPath: 'res' })).toBe(built)
    expect(findRecorderProgram(has())).toBeNull()
    // in this checkout, from where the tests run
    expect(findRecorderProgram()).toContain('release')
  })

  it('is copied beside the recordings on Linux, once for each version', async () => {
    const home = mkdtempSync(join(tmpdir(), 'home-'))
    const program = join(home, 'original')
    writeFileSync(program, 'one')
    expect(await readyRecorderProgram(program, home, 'win32')).toBe(program)
    const first = await readyRecorderProgram(program, home, 'linux')
    expect(first).not.toBe(program)
    expect(await readyRecorderProgram(program, home, 'linux')).toBe(first)
    writeFileSync(program, 'two')
    const second = await readyRecorderProgram(program, home, 'linux')
    expect(readFileSync(second, 'utf8')).toBe('two')
    expect(readdirSync(join(home, 'program'))).toHaveLength(1)
    // where it cannot be copied, the original has to do
    expect(await readyRecorderProgram(join(home, 'gone'), home, 'linux')).toBe(join(home, 'gone'))
    rmSync(home, { recursive: true })
  })

  it('that ships knows nothing of the sound file the tests play', () => {
    const release = readFileSync(findRecorderProgram()!)
    const debug = readFileSync(findRecorderProgram()!.replace('release', 'debug'))
    for (const word of ['IEUM_VOICE_TEST_INPUT', 'test-1', 'unplug', 'disk-free']) {
      expect(debug.includes(word), word).toBe(true)
      expect(release.includes(word), word).toBe(false)
    }
  })
})
