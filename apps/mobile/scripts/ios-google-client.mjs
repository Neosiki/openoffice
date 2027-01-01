#!/usr/bin/env node
/**
 * Brings the iPhone app's Google client id to the compiler, and checks that it arrived.
 *
 * `src-tauri/src/drive/auth.rs` reads IEUM_MOBILE_GOOGLE_IOS_CLIENT_ID with `option_env!`. The Tauri
 * CLI starts xcodebuild with an environment of its own and passes only names it knows (TAURI*, WRY*,
 * CARGO_*, RUST_*, PATH, …), so the variable of the build step never reached rustc and the app was
 * built without Google Drive, without a word. Cargo gives what the `[env]` table of its
 * configuration says to rustc whoever started it, and reads the configuration of every folder above
 * the one it runs in.
 *
 *   node scripts/ios-google-client.mjs write            before `tauri ios build`
 *   node scripts/ios-google-client.mjs remove           after it, also when it failed
 *   node scripts/ios-google-client.mjs check <program>  the value is in the built program
 *
 * No value set: `write` warns and `check` passes, the app ships without Drive. A value of the wrong
 * form fails both, because the app would drop it. The value itself is never printed.
 */
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const CLIENT_ID_VARIABLE = 'IEUM_MOBILE_GOOGLE_IOS_CLIENT_ID'

/** Above apps/mobile, so the tracked apps/mobile/.cargo/config.toml stays as it is. Git ignores it. */
export const CARGO_CONFIG = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../.cargo/config.toml',
)

/** The id as the app reads it, or null when none is set. Throws on one the app would drop. */
export function iosClientId(env = process.env) {
  const id = (env[CLIENT_ID_VARIABLE] ?? '').trim()
  if (id === '') return null
  // the form `reversed_client_id` in auth.rs accepts
  if (!/^[A-Za-z0-9-]+\.apps\.googleusercontent\.com$/.test(id)) {
    throw new Error(
      `${CLIENT_ID_VARIABLE} is not an iOS client id (<number>-<letters>.apps.googleusercontent.com)`,
    )
  }
  return id
}

/** Writes the cargo configuration; false when there is no value to write. */
export function writeCargoConfig(env = process.env, path = CARGO_CONFIG) {
  const id = iosClientId(env)
  if (id === null) return false
  // only a file this script wrote may be replaced
  if (existsSync(path) && !readFileSync(path, 'utf8').startsWith(MARK)) {
    throw new Error(`${path} exists and is not from this script`)
  }
  mkdirSync(dirname(path), { recursive: true })
  // force: an empty variable on the way must not win over it
  writeFileSync(
    path,
    `${MARK}\n[env]\n${CLIENT_ID_VARIABLE} = { value = "${id}", force = true }\n`,
    { mode: 0o600 },
  )
  return true
}

const MARK = '# Written for one build by apps/mobile/scripts/ios-google-client.mjs. Do not commit.'

export function removeCargoConfig(path = CARGO_CONFIG) {
  if (existsSync(path) && readFileSync(path, 'utf8').startsWith(MARK)) rmSync(path)
}

/** Whether the built program holds the id that is set; null when none is set. */
export function programHasClientId(program, env = process.env) {
  const id = iosClientId(env)
  return id === null ? null : readFileSync(program).includes(Buffer.from(id, 'latin1'))
}

function main([command, program]) {
  if (command === 'write') {
    if (writeCargoConfig()) console.log('Google Drive: the client id is set for this build.')
    else
      console.log(
        `::warning::${CLIENT_ID_VARIABLE} is not set; this build ships without Google Drive`,
      )
  } else if (command === 'remove') {
    removeCargoConfig()
  } else if (command === 'check' && program) {
    const found = programHasClientId(program)
    if (found === false) {
      throw new Error(`${CLIENT_ID_VARIABLE} is set, but the program was built without it`)
    }
    console.log(
      found ? 'Google Drive: the client id is in the program.' : 'Google Drive: not in this build.',
    )
  } else {
    throw new Error('usage: ios-google-client.mjs write | remove | check <program>')
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2))
  } catch (error) {
    console.error(`::error::${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}
