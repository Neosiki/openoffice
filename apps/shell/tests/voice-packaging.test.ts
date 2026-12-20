/** Voice notes on trial: nothing of them is in a package before they are released. */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import voiceRelease from '../../voice/release.json'

const require = createRequire(import.meta.url)
const shell = resolve(import.meta.dirname, '..')
const root = resolve(shell, '../..')
const read = (path: string): string => readFileSync(join(shell, path), 'utf8')

type Entry = { from: string; to: string }

/** The packaging config as it is with the switch on or off. */
function configOf(released: boolean, env: Record<string, string> = {}) {
  const load = (path: string, require_: (id: string) => unknown): any => {
    const module = { exports: {} as any }
    const process_ = { ...process, platform: 'linux', arch: 'x64', env }
    runInNewContext(read(path), { module, __dirname: shell, process: process_, require: require_ })
    return module.exports
  }
  const parts = load('voice-packaging.cjs', require)
  return load('electron-builder.cjs', (id) => {
    if (id.endsWith('voice-packaging.cjs')) return { ...parts, voiceReleased: () => released }
    const real = require(id)
    return id === 'node:fs' ? { ...real, existsSync: () => true } : real
  })
}

/** Where in a config something of voice notes is said. */
function tracesOf(value: unknown, at = ''): string[] {
  if (typeof value === 'string') {
    return /voice|speech|microphone|libasound|mac-info-strings/i.test(value) ? [at] : []
  }
  if (value === null || typeof value !== 'object') return []
  return Object.entries(value).flatMap(([key, v]) => [
    ...tracesOf(key, `${at}/${key}`),
    ...tracesOf(v, `${at}/${key}`),
  ])
}

describe('a package', () => {
  it('has nothing of voice notes before they are released', () => {
    expect(tracesOf(configOf(false))).toEqual([])
    expect(tracesOf(configOf(false, { GENOFFICE_WIN_ARM64: '1' }))).toEqual([])
  })

  it('has all of them afterwards, and everything else as it was', () => {
    const [off, on] = [configOf(false), configOf(true)]
    const to = (entries: Entry[]) => entries.map((entry) => entry.to)
    const added = (pick: (config: any) => Entry[]) =>
      to(pick(on)).filter((path) => !to(pick(off)).includes(path))
    expect(added((c) => c.extraResources)).toEqual(['modules/voice', 'speech/host'])
    expect(added((c) => c.win.extraResources)).toEqual([
      'native/ieum-voice-recorder.exe',
      'native/ieum-voice-tool.exe',
      'speech/kit/win32-${arch}',
    ])
    expect(added((c) => c.mac.extraResources)).toEqual([
      'native/ieum-voice-recorder',
      'native/ieum-voice-tool',
      'speech/kit/darwin-${arch}',
      '.',
    ])
    expect(added((c) => c.linux.extraResources)).toEqual([
      'native/ieum-voice-recorder',
      'native/ieum-voice-tool',
      'speech/kit/linux-${arch}',
    ])
    for (const os of ['win', 'mac', 'linux']) {
      const exts = on[os].fileAssociations.map((a: { ext: string }) => a.ext)
      expect(exts.filter((ext: string) => ext === 'voicenote')).toHaveLength(1)
      expect(exts).toHaveLength(off[os].fileAssociations.length + 1)
    }
    const win = on.win.fileAssociations.find((a: { ext: string }) => a.ext === 'voicenote')
    expect(win.name).toBe('IeumOffice.VoiceNote')
    expect(on.deb.depends).toEqual([...off.deb.depends, 'libasound2 | libasound2t64'])
    expect(on.mac.extendInfo.NSMicrophoneUsageDescription).toBeTruthy()
  })

  it('has no speech engine on Windows on ARM, where there is none', () => {
    const { win } = configOf(true, { GENOFFICE_WIN_ARM64: '1' })
    const voice = win.extraResources.filter((e: Entry) => /voice|speech/.test(e.from + e.to))
    expect(voice.map((e: Entry) => e.to)).toEqual([
      'native/ieum-voice-recorder.exe',
      'native/ieum-voice-tool.exe',
    ])
    for (const { from } of voice) expect(from).toContain('aarch64-pc-windows-msvc')
  })

  it('lets a Mac ask for the microphone, and changes no other right', () => {
    const on = configOf(true).mac
    expect(on.entitlementsInherit).toBe(on.entitlements)
    const microphone = /\s*<key>com\.apple\.security\.device\.audio-input<\/key>\s*<true\/>/
    expect(read(on.entitlements)).toMatch(microphone)
    expect(read(on.entitlements).replace(microphone, '')).toBe(
      read(configOf(false).mac.entitlements),
    )
    for (const lang of ['en', 'ko']) {
      const strings = read(`build/mac-info-strings/${lang}.lproj/InfoPlist.strings`)
      expect(strings).toMatch(/^"NSMicrophoneUsageDescription" = "[^"]+";\s*$/)
    }
  })

  it('from the Microsoft Store asks for the microphone once they are released', () => {
    const manifest = read('build/msstore/AppxManifest.xml')
    expect(manifest).not.toMatch(/microphone/i)
    // the schema wants device capabilities behind all the others
    expect(manifest).toMatch(/runFullTrust" \/>__DEVICE_CAPABILITIES__\s*<\/Capabilities>/)
    const script = readFileSync(join(root, 'scripts/package-msstore.ps1'), 'utf8')
    expect(script).toContain("Replace('__DEVICE_CAPABILITIES__'")
  })
})

describe('the Windows installer', () => {
  it('follows the same switch', () => {
    const script = read('build/installer.nsh')
    expect(/^!define GENOFFICE_VOICE_RELEASED$/m.test(script)).toBe(voiceRelease.released)
    const inside = [
      ...script.matchAll(/^ *!ifdef GENOFFICE_VOICE_RELEASED$([\s\S]*?)^ *!endif$/gm),
    ].map(([, body]) => body!.trim())
    expect(inside).toEqual([
      '!insertmacro GenOfficeFinishRecording',
      expect.stringContaining('".voicenote" "IeumOffice.VoiceNote"'),
    ])
    expect(script.match(/insertmacro GenOfficeFinishRecording/g)).toHaveLength(1)
    expect(script.match(/\.voicenote"/g)).toHaveLength(1)
  })

  // Only read: what this does to a computer when it is wrong is tried on none of ours.
  it('ends programs only in a folder that is its own', () => {
    const script = read('build/installer.nsh')
    const macro = (name: string): string =>
      new RegExp(`^!macro ${name}\\b.*$([\\s\\S]*?)^!macroend$`, 'm').exec(script)![1]!
    const check = macro('customCheckAppRunning')
    expect(check.trim()).toMatch(
      /^!insertmacro GenOfficeMayEndPrograms\s+\$\{If\} \$R5 == 1\n[\s\S]*\$\{EndIf\}$/,
    )
    expect(check.indexOf('_CHECK_APP_RUNNING')).toBeGreaterThan(check.indexOf('== 1'))
    const guard = macro('GenOfficeMayEndPrograms')
    for (const shared of ['WINDIR', 'PROGRAMFILES', 'PROGRAMFILES64', 'LOCALAPPDATA', 'PROFILE']) {
      expect(guard).toContain(`$R2 == $${shared}\n`)
    }
    expect(guard).toContain('${If} $R3 < 4')
    expect(guard).toContain('${IfNot} ${FileExists} "$R2\\${APP_EXECUTABLE_FILENAME}"')
    // nothing else in here ends a program, and the one that does has compared the folder
    expect(script.match(/KILL_PROCESS|taskkill|Stop-Process/g)).toHaveLength(1)
    expect(macro('GenOfficeFinishRecording')).toMatch(/\$R4 == "\$INSTDIR\\"[\s\S]*KILL_PROCESS/)
  })
})

describe('the check of a packed app', () => {
  const check = (dir: string, released: boolean): string => {
    const args = [join(root, 'tools/check-voice-packaged.mjs'), dir]
    if (released) args.push('--as-released')
    try {
      execFileSync(process.execPath, args, { stdio: 'pipe' })
      return ''
    } catch (e) {
      return String((e as { stderr: Buffer }).stderr)
    }
  }

  it('finds what should not be there, and misses what should', () => {
    const dir = mkdtempSync(join(tmpdir(), 'packed-'))
    const put = (path: string): void => {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      writeFileSync(join(dir, path), '')
    }
    try {
      put('native/xlsx-sidecar')
      expect(check(dir, false)).toBe('')
      expect(check(dir, true)).toContain('ieum-voice-recorder')
      for (const path of [
        'native/ieum-voice-tool',
        'speech/host/run.mjs',
        'modules/voice/renderer/index.html',
      ]) {
        put(path)
        expect(check(dir, false), path).toContain(path.split('/').slice(0, 2).join('/'))
        rmSync(join(dir, path.split('/').slice(0, 2).join('/')), { recursive: true })
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
