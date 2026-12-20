import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'

const plugin = resolve(import.meta.dirname, '../src-tauri/plugins/tauri-plugin-ieum-mobile')
const read = (file: string) => readFileSync(resolve(plugin, file), 'utf8')

// Notes could once be neither saved nor opened on a phone: the files lay where the plugins refuse them.
it('is the same on both phones and in the tests: where documents are copied to and from', () => {
  const java = 'android/src/main/java/com/ieumoffice/mobile/plugin'
  expect(read('src/fs.rs')).toContain('= ("voice/open", "voicenote")')
  expect(read(`${java}/NoteCopies.kt`)).toMatch(/FOLDER = "voice\/open"[^]*EXTENSION = "voicenote"/)
  expect(read('ios/Sources/AppLocalPath.swift')).toMatch(
    /appendingPathComponent\("voice\/open"[^]*pathExtension == "voicenote"/,
  )
  for (const file of [`${java}/IeumFilePlugin.kt`, 'ios/Sources/IeumFilePlugin.swift']) {
    const source = read(file)
    for (const name of ['copyUriToFile', 'writeUriFromFile']) {
      const body = source.slice(source.search(new RegExp(`fun[c]? ${name}\\(`)))
      expect(body.slice(0, 900), `${name} in ${file}`).toContain('= documentFile(args.path)')
    }
  }
})
