import { homedir } from 'node:os'
import { basename } from 'node:path'
import { sanitizeAgentPayload } from '@genoffice/agent-core'

const HIDDEN = '[hidden]'
/** More than is ever shown; a program's whole diagnostic output is not searched */
const READ_LIMIT = 4_000
const SHOWN_LIMIT = 300

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** `home` in either kind of slash, doubled ones too: a path inside JSON has those */
function homePattern(home: string): RegExp | undefined {
  const parts = home.split(/[\\/]+/).filter(Boolean)
  if (parts.length < 2) return undefined
  const root = /^[A-Za-z]:/.test(home) ? '' : '[\\\\/]+'
  return new RegExp(`${root}${parts.map(escaped).join('[\\\\/]+')}(?![\\w-])`, 'gi')
}

/**
 * The path of a program with the home folder as `~`, for a screen people take
 * pictures of. `homes` are its names: a home can be reached through a link.
 */
export function shownProgramPath(path: string, homes: readonly string[]): string {
  const windows = /^(?:[A-Za-z]:|\\\\)/.test(path)
  const same = (value: string): string =>
    windows ? value.replace(/\//g, '\\').toLowerCase() : value
  for (const name of homes) {
    const home = name.replace(/[\\/]+$/, '')
    // a drive or the root is nobody's folder
    if (!home || /^[A-Za-z]:$/.test(home)) continue
    const rest = path.slice(home.length)
    if (same(path.slice(0, home.length)) === same(home) && /^(?:$|\/|\\)/.test(rest)) {
      return `~${rest}`
    }
  }
  return path
}

/**
 * What a program said about a failure, fit for a screen: one short line without
 * logins, keys, e-mail addresses, or the name of the person in a path. For the
 * screen alone: keep it out of messages that reach a console or a log.
 */
export function shownProgramText(text: string, home: string = homedir()): string {
  let line = sanitizeAgentPayload(text.slice(0, READ_LIMIT))
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ')
    .replace(/\bBearer\s+[^\s"',;]+/gi, HIDDEN)
    .replace(
      /((?:authorization|cookie)(?:\\*["'])?\s*[:=]\s*(?:\\*["'])?)[^"'\\}]+/gi,
      `$1${HIDDEN}`,
    )
    .replace(
      /((?:token|secret|passw(?:or)?d|api[_-]?key|credential)[\w-]{0,40}(?:\\*["'])?\s*[:=]\s*)(?:\\*["'][^"'\\]*\\*["']|[^\s,;}"']+)/gi,
      `$1${HIDDEN}`,
    )
    .replace(/([?&][\w-]{1,60}=)[^&\s"']+/g, `$1${HIDDEN}`)
    .replace(/\beyJ[\w-]+(?:\.[\w-]+)*/g, HIDDEN)
    .replace(/\bsk-[\w-]+/g, HIDDEN)
    .replace(/\b(?:org|user|acct|proj|sess)[-_][A-Za-z0-9]{8,}/g, HIDDEN)
    .replace(/[\w.%+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63})+/g, HIDDEN)
  const ownHome = homePattern(home)
  if (ownHome) line = line.replace(ownHome, '~')
  line = line.replace(/(?:\b[A-Za-z]:)?[\\/]+(?:Users|home)[\\/]+[^\\/\s"'`:,;)]+/gi, '~')
  const user = basename(home.replace(/\\/g, '/'))
  if (user.length > 1) {
    line = line.replace(new RegExp(`([\\\\/])${escaped(user)}(?![\\w-])`, 'gi'), `$1${HIDDEN}`)
  }
  // an unnamed long run of letters and digits: a key, a session, an account
  line = line
    .replace(/[\w+=-]{32,}/g, (run) => (/\d/.test(run) && /[A-Za-z]/.test(run) ? HIDDEN : run))
    .trim()
  return line.length <= SHOWN_LIMIT ? line : `${line.slice(0, SHOWN_LIMIT - 3)}...`
}
