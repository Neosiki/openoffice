import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const SHELL = resolve(import.meta.dirname, '..')
const nsh = readFileSync(join(SHELL, 'build/installer.nsh'), 'utf8')
const templates = join(dirname(require.resolve('app-builder-lib/package.json')), 'templates/nsis')

const macro = (text: string, name: string): string => {
  const at = text.indexOf(`!macro ${name}`)
  expect(at, name).toBeGreaterThanOrEqual(0)
  return text.slice(at, text.indexOf('!macroend', at))
}

/** The lines that do something, without comments and indentation. */
const statements = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith(';') && !line.startsWith('#'))

// What the installer puts somewhere goes when the app is uninstalled or updated
// (electron-builder removes the folder whole). The installer and the uninstaller
// are run on the runner only (.github/workflows), never on a computer of ours.
describe('the folder the app is installed in', () => {
  it('removes a folder as electron-builder does, but never one that others share', () => {
    const stock = readFileSync(join(templates, 'uninstaller.nsh'), 'utf8')
    const from = stock.indexOf('!insertmacro customRemoveFiles')
    const block = stock.slice(stock.indexOf('!else', from) + 5, stock.indexOf('!endif', from))
    const ours = macro(nsh, 'customRemoveFiles')
    const kept = ours.slice(ours.indexOf('${else}') + 7, ours.lastIndexOf('${endif}'))
    expect(statements(block).length).toBeGreaterThan(10)
    // when electron-builder changes its removal, this copy has to follow
    expect(statements(kept)).toEqual(statements(block))
    const guard = ours.indexOf('!insertmacro GenOfficeIsUnshared $INSTDIR')
    expect(guard).toBeGreaterThan(0)
    expect(guard).toBeLessThan(ours.indexOf('RMDir /r'))
  })

  it('puts a silent install into a folder of its own, and leaves an install in a shared one alone', () => {
    const init = macro(nsh, 'customInit')
    expect(init).toContain('!insertmacro GenOfficeRefuseSharedInstall HKCU')
    expect(init).toContain('!insertmacro GenOfficeRefuseSharedInstall HKLM')
    expect(init).toContain('StrCpy $INSTDIR "$INSTDIR\\${APP_FILENAME}"')
    // the same words electron-builder has for an old install that cannot be removed, in every language
    expect(macro(nsh, 'GenOfficeRefuseSharedInstall')).toContain('$(uninstallFailed)')
    // electron-builder reads the folder (initMultiUser) before customInit
    const installer = readFileSync(join(templates, 'installer.nsi'), 'utf8')
    expect(installer.indexOf('!insertmacro initMultiUser')).toBeLessThan(
      installer.indexOf('!insertmacro customInit'),
    )
  })

  it('knows the folders that others share', () => {
    const shared = macro(nsh, 'GenOfficeIsUnshared')
    for (const folder of [
      '$WINDIR',
      '$SYSDIR',
      '$PROGRAMFILES',
      '$PROGRAMFILES64',
      '$LOCALAPPDATA',
      '"$LOCALAPPDATA\\Programs"',
      '$APPDATA',
      '$PROFILE',
      '$DESKTOP',
      '$DOCUMENTS',
    ]) {
      expect(shared).toContain(`\${OrIf} $R2 == ${folder}\n`)
    }
    expect(shared).toContain('${If} $R3 < 4')
  })
})
