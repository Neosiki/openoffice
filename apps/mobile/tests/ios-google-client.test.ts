import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  CARGO_CONFIG,
  CLIENT_ID_VARIABLE,
  iosClientId,
  programHasClientId,
  removeCargoConfig,
  writeCargoConfig,
} from '../scripts/ios-google-client.mjs'

const ROOT = resolve(import.meta.dirname, '../../..')
const ID = '123456-abcdef.apps.googleusercontent.com'
const withId = (value: string) => ({ [CLIENT_ID_VARIABLE]: value })

let folder = ''
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'ios-google-client-'))
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

describe('the client id of the iPhone build', () => {
  it('is read as the app reads it', () => {
    expect(iosClientId({})).toBeNull()
    expect(iosClientId(withId('  '))).toBeNull()
    expect(iosClientId(withId(` ${ID}\n`))).toBe(ID)
  })

  it.each([
    '123456-abcdef',
    'x y.apps.googleusercontent.com',
    'com.googleusercontent.apps.123456-abcdef',
    `${ID}"\n[build]\nrustc = "x`,
    'a/b.apps.googleusercontent.com',
  ])('of a wrong form stops the build and is not told: %j', (value) => {
    let message = ''
    try {
      writeCargoConfig(withId(value), join(folder, 'config.toml'))
    } catch (error) {
      message = String(error)
    }
    expect(message).toContain(CLIENT_ID_VARIABLE)
    expect(message).not.toContain(value)
    expect(existsSync(join(folder, 'config.toml'))).toBe(false)
  })

  it('goes into a cargo configuration that is removed again', () => {
    const path = join(folder, 'new/config.toml')
    expect(writeCargoConfig({}, path)).toBe(false)
    expect(existsSync(path)).toBe(false)
    expect(writeCargoConfig(withId(ID), path)).toBe(true)
    expect(readFileSync(path, 'utf8')).toContain(
      `[env]\n${CLIENT_ID_VARIABLE} = { value = "${ID}", force = true }`,
    )
    expect(writeCargoConfig(withId(ID), path)).toBe(true)
    removeCargoConfig(path)
    expect(existsSync(path)).toBe(false)
  })

  it('never replaces or removes a configuration of someone else', () => {
    const path = join(folder, 'config.toml')
    writeFileSync(path, '[build]\njobs = 2\n')
    expect(() => writeCargoConfig(withId(ID), path)).toThrow(/not from this script/)
    removeCargoConfig(path)
    expect(readFileSync(path, 'utf8')).toBe('[build]\njobs = 2\n')
  })

  it('is looked for in the built program', () => {
    const program = join(folder, 'program')
    writeFileSync(program, Buffer.concat([Buffer.from([0, 255, 1]), Buffer.from(ID)]))
    expect(programHasClientId(program, withId(`${ID}\n`))).toBe(true)
    expect(programHasClientId(program, withId(`9${ID}`))).toBe(false)
    expect(programHasClientId(program, {})).toBeNull()
  })
})

describe('the two iPhone builds', () => {
  const github = readFileSync(join(ROOT, '.github/workflows/mobile-ios-testflight.yml'), 'utf8')
  const codemagic = readFileSync(join(ROOT, 'codemagic.yaml'), 'utf8')

  it.each([
    ['GitHub', github],
    ['Codemagic', codemagic],
  ])('%s: written before the build, removed after it, checked in the audit', (_name, file) => {
    const at = (text: string) => {
      const index = file.indexOf(text)
      expect(index, text).toBeGreaterThan(0)
      return index
    }
    const removed = at("trap 'node scripts/ios-google-client.mjs remove' EXIT")
    const written = at('node scripts/ios-google-client.mjs write')
    const built = file.indexOf('ios build', written)
    expect(removed).toBeLessThan(written)
    expect(built).toBeGreaterThan(written)
    expect(at('node scripts/ios-google-client.mjs check "$program"')).toBeGreaterThan(built)
  })

  it('GitHub gives the value to the build and to the audit', () => {
    const line = `${CLIENT_ID_VARIABLE}: \${{ secrets.${CLIENT_ID_VARIABLE} }}`
    expect(github.split(line)).toHaveLength(3)
  })

  it('the file with the value is one git ignores', () => {
    expect(CARGO_CONFIG).toBe(join(ROOT, 'apps/.cargo/config.toml'))
    const ignored = execFileSync('git', ['check-ignore', 'apps/.cargo/config.toml'], { cwd: ROOT })
    expect(ignored.toString().trim()).toBe('apps/.cargo/config.toml')
  })
})
