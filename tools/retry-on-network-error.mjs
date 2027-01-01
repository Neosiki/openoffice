// Runs a command, and runs it again when it failed because the connection
// dropped:
//
//   node tools/retry-on-network-error.mjs npm ci
//
// For the Mac build, where "npm ci" on a hosted runner now and then ends with
// "read ETIMEDOUT" halfway; npm retries a request that fails, not a download
// that breaks off. The packaging of every platform prepares the bundled Python
// through it too (electron-builder.cjs). Any other failure (a lockfile that
// does not match, a broken install script) ends at once with the command's own
// exit code.
//
// Only built-in modules: this runs before anything is installed.
import { spawn } from 'node:child_process'

const NETWORK_ERRORS = [
  // Node and npm
  /\b(ETIMEDOUT|ECONNRESET|ECONNREFUSED|ECONNABORTED|ENOTFOUND|EAI_AGAIN|ENETDOWN|ENETUNREACH|EHOSTUNREACH|EPIPE|ERR_SOCKET_TIMEOUT|EIDLETIMEOUT|UND_ERR_\w*(TIMEOUT|SOCKET)|E50[0234]|E429)\b|socket hang up|network timeout/,
  // tools/prepare-bundled-python.mjs: a busy or broken server
  /download failed \((429|5\d\d)\)/,
  // pip, and the Python libraries under it
  /\b(ReadTimeoutError|ConnectTimeoutError|NewConnectionError|NameResolutionError|ProtocolError|IncompleteRead|ConnectionResetError)\b|Max retries exceeded|Read timed out|Connection (aborted|broken|reset by peer)|HTTP error (429|5\d\d)|\b(429 Client|5\d\d Server) Error\b/,
]

const args = process.argv.slice(2)
// seconds between the tries; tests set 0
let delays = [15, 60]
if (args[0] === '--delays') delays = args.splice(0, 2)[1].split(',').map(Number)
const [command, ...rest] = args
if (!command) {
  console.error('usage: node tools/retry-on-network-error.mjs [--delays 15,60] <command> [args]')
  process.exit(2)
}

/** Passes the output through and keeps its end, where a failing command says why. */
function run() {
  return new Promise((resolve) => {
    let tail = ''
    const child = spawn(command, rest, { stdio: ['inherit', 'pipe', 'pipe'] })
    for (const [from, to] of [
      [child.stdout, process.stdout],
      [child.stderr, process.stderr],
    ]) {
      from.setEncoding('utf8')
      from.on('data', (text) => {
        to.write(text)
        tail = (tail + text).slice(-20_000)
      })
    }
    child.on('error', (error) => resolve({ code: 127, tail: `${error.message}\n` }))
    child.on('close', (code) => resolve({ code: code ?? 1, tail }))
  })
}

for (let tries = 0; ; tries++) {
  const { code, tail } = await run()
  if (code === 0) break
  const reason = NETWORK_ERRORS.map((pattern) => pattern.exec(tail)?.[0]).find(Boolean)
  if (!reason || tries === delays.length) {
    console.error(`${command} failed with exit code ${code} (try ${tries + 1})`)
    process.exitCode = code
    break
  }
  console.log(`::warning::${command} lost the connection (${reason}); again in ${delays[tries]} s`)
  await new Promise((resolve) => setTimeout(resolve, delays[tries] * 1000))
}
