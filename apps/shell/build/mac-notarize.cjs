// Notarizes and staples one app or dmg, and lives through a dropped
// connection (docs/tracking/decisions/0196-mac-developer-id.md).
//
// electron-builder's own notarization (@electron/notarize) runs
// "notarytool submit --wait": one broken request during the minutes of
// waiting fails a build of two hours, although Apple still has the
// submission. Here the file is submitted once, its id is asked about until
// Apple answers, and only the step that broke is tried again.
//
// What is not tried again: a refusal by Apple (Invalid, Rejected) and refused
// credentials at the submission. Both would only fail the same way later.
const { execFile } = require('node:child_process')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { basename, dirname, join } = require('node:path')

const SECOND = 1000
const MINUTE = 60 * SECOND

/** Waits between the tries of a submission or of stapling: five tries each. */
const RETRY_DELAYS = [15 * SECOND, 30 * SECOND, MINUTE, 2 * MINUTE]
const POLL_INTERVAL = 15 * SECOND
/** How long Apple may stay unreachable before the build gives up. */
const MAX_SILENCE = 15 * MINUTE
/** How long one submission may stay "In Progress". */
const MAX_WAIT = 60 * MINUTE

/**
 * notarytool's arguments for the credentials in the environment, or null:
 *   1. APPLE_API_KEY (path to the .p8) + APPLE_API_KEY_ID + APPLE_API_ISSUER
 *      — release CI (decision 0196)
 *   2. APPLE_KEYCHAIN_PROFILE — local builds (dist:mac)
 *   3. APPLE_ID + APPLE_APP_SPECIFIC_PASSWORD + APPLE_TEAM_ID
 */
function credentialArgs(env) {
  if (env.APPLE_API_KEY && env.APPLE_API_KEY_ID && env.APPLE_API_ISSUER) {
    return [
      '--key',
      env.APPLE_API_KEY,
      '--key-id',
      env.APPLE_API_KEY_ID,
      '--issuer',
      env.APPLE_API_ISSUER,
    ]
  }
  if (env.APPLE_KEYCHAIN_PROFILE) return ['--keychain-profile', env.APPLE_KEYCHAIN_PROFILE]
  if (env.APPLE_ID && env.APPLE_APP_SPECIFIC_PASSWORD && env.APPLE_TEAM_ID) {
    return [
      '--apple-id',
      env.APPLE_ID,
      '--password',
      env.APPLE_APP_SPECIFIC_PASSWORD,
      '--team-id',
      env.APPLE_TEAM_ID,
    ]
  }
  return null
}

/** Runs a program to its end; never rejects. A hung one is ended at `timeout`. */
function runProgram(command, args, { timeout, cwd } = {}) {
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      { cwd, timeout, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' },
      (error, stdout, stderr) => {
        // error.message would repeat the arguments, credentials among them
        const ended =
          error && typeof error.code !== 'number'
            ? `${command} ended early (${error.code ?? error.signal})\n`
            : ''
        resolve({ ok: !error, stdout, output: `${ended}${stdout}${stderr}`.trim() })
      },
    )
  })
}

function parseJson(text) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** Apple answered, and the answer is that these credentials are no good. */
const refusesCredentials = (output) => /status ?code:? *(optional\()?40[13]\b/i.test(output)

/**
 * @param file the .app or .dmg; it must be signed already
 * @param options `env` holds the credentials; the rest is replaced by tests
 */
async function notarize(file, options = {}) {
  const {
    env = process.env,
    run = runProgram,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now = Date.now,
    log = (line) => console.log(`[notarize] ${line}`),
  } = options
  const credentials = credentialArgs(env)
  if (!credentials) {
    // a Developer ID build that is not notarized would still warn on first open
    throw new Error('[notarize] GENOFFICE_MAC_SIGN=1 but no Apple notarization credentials')
  }
  const name = basename(file)
  const notarytool = (args, timeout) =>
    run('xcrun', ['notarytool', ...args, ...credentials, '--output-format', 'json'], { timeout })

  /** Runs `step` until it returns a value; it throws for what no retry can mend. */
  const retry = async (what, step) => {
    for (let tries = 0; ; tries++) {
      const { value, output } = await step()
      if (value) return value
      if (tries === RETRY_DELAYS.length) {
        throw new Error(`[notarize] ${what} failed ${tries + 1} times:\n${output}`)
      }
      log(`${what} failed, trying again in ${RETRY_DELAYS[tries] / SECOND} s:\n${output}`)
      await sleep(RETRY_DELAYS[tries])
    }
  }

  const submit = (upload) =>
    retry(`submitting ${name}`, async () => {
      const result = await notarytool(['submit', upload], 30 * MINUTE)
      const id = result.ok && parseJson(result.stdout)?.id
      if (!id && refusesCredentials(result.output)) {
        throw new Error(`[notarize] Apple refused the credentials:\n${result.output}`)
      }
      return { value: id, output: result.output }
    })

  const waitForApple = async (id) => {
    const started = now()
    let answered = started
    for (;;) {
      await sleep(POLL_INTERVAL)
      const result = await notarytool(['info', id], 2 * MINUTE)
      const status = result.ok ? parseJson(result.stdout)?.status : undefined
      if (status) {
        answered = now()
        if (status === 'Accepted') return
        if (status !== 'In Progress') {
          const report = await notarytool(['log', id], 2 * MINUTE)
          throw new Error(`[notarize] Apple answered "${status}" for ${name}:\n${report.output}`)
        }
      } else {
        // whatever the reason: Apple took the submission with these credentials
        log(`could not ask about ${name}, asking again:\n${result.output}`)
        if (now() - answered > MAX_SILENCE) {
          throw new Error(
            `[notarize] no answer about ${name} (${id}) for ${MAX_SILENCE / MINUTE} minutes:\n${result.output}`,
          )
        }
      }
      if (now() - started > MAX_WAIT) {
        throw new Error(
          `[notarize] ${name} (${id}) is still not done after ${MAX_WAIT / MINUTE} minutes`,
        )
      }
    }
  }

  let id
  if (file.endsWith('.app')) {
    const signature = await run('codesign', ['--verify', '--deep', '--strict', '-vv', file])
    if (!signature.ok) throw new Error(`[notarize] ${name} is not signed:\n${signature.output}`)
    // notarytool takes an archive, not a folder
    const temp = mkdtempSync(join(tmpdir(), 'notarize-'))
    try {
      const zip = join(temp, `${name}.zip`)
      const zipped = await run('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', name, zip], {
        cwd: dirname(file),
      })
      if (!zipped.ok) throw new Error(`[notarize] could not zip ${name}:\n${zipped.output}`)
      id = await submit(zip)
    } finally {
      rmSync(temp, { recursive: true, force: true })
    }
  } else {
    id = await submit(file)
  }
  log(`${name} submitted (${id}), waiting for Apple`)
  await waitForApple(id)
  await retry(`stapling ${name}`, async () => {
    const result = await run('xcrun', ['stapler', 'staple', file], { timeout: 5 * MINUTE })
    return { value: result.ok, output: result.output }
  })
  log(`${name} is notarized and stapled`)
}

module.exports = { notarize, credentialArgs, RETRY_DELAYS, MAX_SILENCE, MAX_WAIT }
