import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { afterEach, describe, expect, it } from 'vitest'

/**
 * The Mac build lives through a dropped connection: build/mac-notarize.cjs
 * against a stand-in for xcrun, tools/retry-on-network-error.mjs around a
 * command that fails, and the packaging hook when the bundled Python cannot be
 * prepared. The real notarization is proved by the macOS build.
 */

interface Ran {
  ok: boolean
  stdout: string
  output: string
}
type Run = (command: string, args: string[], options?: object) => Promise<Ran>

const require = createRequire(import.meta.url)
const SHELL = join(dirname(fileURLToPath(import.meta.url)), '..')
const { notarize, credentialArgs, RETRY_DELAYS, MAX_SILENCE, MAX_WAIT } = require(
  join(SHELL, 'build/mac-notarize.cjs'),
) as {
  notarize: (file: string, options: object) => Promise<void>
  credentialArgs: (env: Record<string, string>) => string[] | null
  RETRY_DELAYS: number[]
  MAX_SILENCE: number
  MAX_WAIT: number
}

const env = { APPLE_API_KEY: '/k.p8', APPLE_API_KEY_ID: 'KEY', APPLE_API_ISSUER: 'ISSUER' }
const ok = (stdout: string): Ran => ({ ok: true, stdout, output: stdout })
const failed = (output: string): Ran => ({ ok: false, stdout: '', output })
const submitted = ok('{"id":"abc","message":"Successfully uploaded file"}')
const status = (value: string) => ok(JSON.stringify({ id: 'abc', status: value }))
// what the runner of 2027-01-01 said after ten minutes of waiting
const offline = failed(
  'Error: HTTPError(statusCode: nil, error: Error Domain=NSURLErrorDomain Code=-1009 "The Internet connection appears to be offline.")',
)

/** Answers each kind of call from its own list; the last answer repeats. */
function apple(answers: Record<string, Ran[]>) {
  const calls: string[] = []
  const archives: string[] = []
  let clock = 0
  const run: Run = async (command, args) => {
    const kind = command === 'xcrun' ? args[1]! : command
    calls.push(kind)
    if (kind === 'submit') archives.push(args[2]!)
    const list = answers[kind] ?? [ok('')]
    return list.length > 1 ? list.shift()! : list[0]!
  }
  const options = {
    env,
    run,
    sleep: async (ms: number) => void (clock += ms),
    now: () => clock,
    log: () => {},
  }
  const count = (kind: string) => calls.filter((call) => call === kind).length
  return { options, calls, archives, count, elapsed: () => clock }
}

describe('notarizing on a runner that loses its connection', () => {
  it('submits once, waits for Apple and staples', async () => {
    const mac = apple({ submit: [submitted], info: [status('In Progress'), status('Accepted')] })
    await notarize('release/IeumOffice.dmg', mac.options)
    expect(mac.calls).toEqual(['submit', 'info', 'info', 'staple'])
    expect(mac.archives).toEqual(['release/IeumOffice.dmg'])
  })

  it('keeps the submission when the connection drops while waiting', async () => {
    const mac = apple({
      submit: [submitted],
      info: [status('In Progress'), offline, offline, status('In Progress'), status('Accepted')],
    })
    await notarize('IeumOffice.dmg', mac.options)
    expect(mac.count('submit')).toBe(1)
    expect(mac.count('staple')).toBe(1)
  })

  it('submits and staples again when those steps lose the connection', async () => {
    const mac = apple({
      submit: [offline, submitted],
      info: [status('Accepted')],
      staple: [offline, ok('The staple and validate action worked!')],
    })
    await notarize('IeumOffice.dmg', mac.options)
    expect(mac.calls).toEqual(['submit', 'submit', 'info', 'staple', 'staple'])
  })

  it('gives up with what was said last when the connection stays away', async () => {
    const never = apple({ submit: [offline] })
    await expect(notarize('IeumOffice.dmg', never.options)).rejects.toThrow(/5 times.*offline/s)
    expect(never.count('submit')).toBe(RETRY_DELAYS.length + 1)

    const lost = apple({ submit: [submitted], info: [status('In Progress'), offline] })
    await expect(notarize('IeumOffice.dmg', lost.options)).rejects.toThrow(/no answer.*offline/s)
    expect(lost.elapsed()).toBeLessThan(MAX_SILENCE + 60_000)

    const stuck = apple({ submit: [submitted], info: [status('In Progress')] })
    await expect(notarize('IeumOffice.dmg', stuck.options)).rejects.toThrow(/still not done/)
    expect(stuck.elapsed()).toBeLessThan(MAX_WAIT + 60_000)
  })

  it("does not retry Apple's refusal, and shows its report", async () => {
    const mac = apple({
      submit: [submitted],
      info: [status('Invalid')],
      log: [ok('{"issues":[{"message":"The signature is invalid."}]}')],
    })
    await expect(notarize('IeumOffice.dmg', mac.options)).rejects.toThrow(
      /"Invalid".*The signature is invalid/s,
    )
    expect(mac.calls).toEqual(['submit', 'info', 'log'])
  })

  it('does not retry refused credentials', async () => {
    const mac = apple({ submit: [failed('Error: HTTP status code: 401. Invalid credentials.')] })
    await expect(notarize('IeumOffice.dmg', mac.options)).rejects.toThrow(/refused the credentials/)
    expect(mac.calls).toEqual(['submit'])
    await expect(notarize('IeumOffice.dmg', { ...mac.options, env: {} })).rejects.toThrow(
      /no Apple notarization credentials/,
    )
  })

  it('sends an app as a zip, staples the app itself and removes the zip', async () => {
    const mac = apple({ submit: [submitted], info: [status('Accepted')] })
    await notarize('release/mac/IeumOffice.app', mac.options)
    expect(mac.calls).toEqual(['codesign', 'ditto', 'submit', 'info', 'staple'])
    expect(mac.archives[0]).toMatch(/IeumOffice\.app\.zip$/)
    expect(existsSync(dirname(mac.archives[0]!))).toBe(false)

    const unsigned = apple({ codesign: [failed('code object is not signed at all')] })
    await expect(notarize('IeumOffice.app', unsigned.options)).rejects.toThrow(/not signed/)
    expect(unsigned.calls).toEqual(['codesign'])
  })

  it('takes the App Store Connect key first, then a keychain profile, then an Apple ID', () => {
    const appleId = { APPLE_ID: 'a', APPLE_APP_SPECIFIC_PASSWORD: 'b', APPLE_TEAM_ID: 'c' }
    const profile = { ...appleId, APPLE_KEYCHAIN_PROFILE: 'p' }
    expect(credentialArgs({ ...profile, ...env })?.[0]).toBe('--key')
    expect(credentialArgs(profile)).toEqual(['--keychain-profile', 'p'])
    expect(credentialArgs(appleId)?.[0]).toBe('--apple-id')
    expect(credentialArgs({ APPLE_ID: 'a' })).toBeNull()
  })
})

describe('tools/retry-on-network-error.mjs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'retry-'))
  const tries = join(dir, 'tries')
  afterEach(() => rmSync(tries, { force: true }))

  /** A command that fails with `message` until its `succeedsAt`-th try. */
  const attempt = (message: string, succeedsAt: number, args = ['--delays', '0,0']) => {
    const command = join(dir, 'command.cjs')
    writeFileSync(
      command,
      `const fs = require('node:fs')
       fs.appendFileSync(${JSON.stringify(tries)}, 'x')
       if (fs.readFileSync(${JSON.stringify(tries)}, 'utf8').length < ${succeedsAt}) {
         console.error(${JSON.stringify(message)})
         process.exitCode = 196
       }`,
    )
    const script = join(SHELL, '../../tools/retry-on-network-error.mjs')
    const ran = spawnSync(process.execPath, [script, ...args, process.execPath, command], {
      encoding: 'utf8',
    })
    return { code: ran.status, tries: readFileSync(tries, 'utf8').length, stderr: ran.stderr }
  }

  it('runs the command again after a dropped connection', () => {
    expect(attempt('npm error code ETIMEDOUT\nnpm error syscall read', 2)).toMatchObject({
      code: 0,
      tries: 2,
    })
  })

  it('ends with the exit code of the command when the connection stays away', () => {
    const ran = attempt('npm error code ECONNRESET', 99)
    expect(ran).toMatchObject({ code: 196, tries: 3 })
    expect(ran.stderr).toContain('npm error code ECONNRESET')
  })

  it.each([
    '[bundled-python] fetch failed (ENOTFOUND)',
    '[bundled-python] terminated (UND_ERR_SOCKET)',
    '[bundled-python] download failed (503): https://github.com/x.tar.gz',
    "pip._vendor.urllib3.exceptions.ReadTimeoutError: HTTPSConnectionPool(host='files.pythonhosted.org', port=443): Read timed out.",
    'ERROR: HTTP error 502 while getting https://files.pythonhosted.org/x.whl',
  ])('knows a dropped connection while the bundled Python is prepared: %s', (message) => {
    expect(attempt(message, 2)).toMatchObject({ code: 0, tries: 2 })
  })

  it.each([
    'npm error code EUSAGE',
    '[bundled-python] no pinned Python runtime for darwin-x64',
    '[bundled-python] download failed (404): https://github.com/x.tar.gz',
    '[bundled-python] SHA-256 mismatch for https://github.com/x.tar.gz: expected 503a, got 502b',
  ])('does not run it again for any other failure: %s', (message) => {
    expect(attempt(message, 2)).toMatchObject({ code: 196, tries: 1 })
  })
})

describe('packaging when the bundled Python cannot be prepared', () => {
  /** Runs the real beforePack hook with a prepare script that fails. */
  async function pack(electronPlatformName: string, packEnv: Record<string, string> = {}) {
    const commands: string[][] = []
    const removed: string[] = []
    const warnings: string[] = []
    const configModule = { exports: {} as { beforePack: (context: object) => Promise<void> } }
    runInNewContext(readFileSync(join(SHELL, 'electron-builder.cjs'), 'utf8'), {
      module: configModule,
      __dirname: SHELL,
      process: { platform: electronPlatformName, arch: 'x64', env: packEnv, execPath: 'node' },
      console: { log: () => {}, warn: (text: string) => warnings.push(text) },
      require: (id: string) => {
        if (id === 'node:fs') {
          return { ...require(id), rmSync: (path: string) => removed.push(path) }
        }
        if (id !== 'node:child_process') return require(id)
        return {
          execFileSync: (_file: string, args: string[]) => {
            commands.push(args)
            throw new Error('the command failed')
          },
        }
      },
    })
    // the hook goes on to checks that need a built app, so a pack that gets
    // past Python still ends with an error here, only another one
    const error = await configModule.exports.beforePack({ electronPlatformName, arch: 1 }).then(
      () => '',
      (reason: Error) => reason.message,
    )
    const python = commands.find((args) => args.some((arg) => /prepare-bundled-python/.test(arg)))
    return { error, warnings: warnings.join(''), removed, python: python!.join(' ') }
  }

  it.each(['darwin', 'win32'])('stops a %s pack after the retries', async (platform) => {
    const ran = await pack(platform)
    expect(ran.python).toMatch(
      /retry-on-network-error\.mjs --delays [\d,]+ node .*prepare-bundled-python\.mjs --platform \w+ --arch x64$/,
    )
    expect(ran.error).toContain(`the bundled Python runtime for ${platform}-x64 could not be`)
    expect(ran.removed[0]).toContain(`${platform}-x64`)
  })

  it('lets a Linux pack go on without it', async () => {
    const ran = await pack('linux')
    expect(ran.python).toContain('retry-on-network-error.mjs')
    expect(ran.error).not.toContain('bundled Python')
    expect(ran.warnings).toContain('ships WITHOUT Python')
  })

  it('goes on at once when the builder allows a pack without it', async () => {
    const ran = await pack('darwin', { IEUM_ALLOW_NO_PYTHON: '1' })
    expect(ran.python).not.toContain('retry-on-network-error.mjs')
    expect(ran.error).not.toContain('bundled Python')
    expect(ran.warnings).toContain('ships WITHOUT Python')
  })
})
