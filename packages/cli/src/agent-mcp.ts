import { isUtf8 } from 'node:buffer'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  statSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { agentConfigDir, agentLabel, agentPresent, type AgentId } from './agent-skills'
import { overwriteExisting, realizedPath, writeOutput } from './config-write'
import type { McpLaunch } from './mcp-launch'
import { APP_BINARY_NAME, CLI_BUNDLE_FILE, CLI_COMMAND, MCP_SERVER_NAME } from './names'

/**
 * Registering `ieumoffice mcp` (stdio) in each coding agent's MCP config, the
 * MCP twin of agent-skills.ts. One key per file is set or removed; an entry
 * named ieumoffice that starts something other than an ieumoffice launcher is
 * never replaced unless forced. Paths and shapes follow each agent's docs.
 * The upstream app's `genoffice` entry is another program's: never read as
 * ours, never replaced, never removed.
 */

export { MCP_SERVER_NAME }

/**
 * The skill table's tools, plus two that keep MCP servers but no skills folder
 * this app installs to: Claude Desktop and VS Code (its user `mcp.json`).
 */
export type McpAgentId = AgentId | 'claude-desktop' | 'vscode'

export type McpEntryStatus =
  /** no ieumoffice entry in the file */
  | 'absent'
  /** ieumoffice entry starting our launcher as this CLI would; what the person added to it does not count */
  | 'registered'
  /** an ieumoffice launcher, but another path or launch values */
  | 'stale'
  /** an entry named ieumoffice that starts something else */
  | 'occupied'
  /** the file cannot be edited safely (unreadable, unparsable, or a shape we do not know) */
  | 'manual'

export interface McpEntryState {
  status: McpEntryStatus
  /** the program the existing entry starts, when readable */
  command: string | null
}

interface JsonShape {
  kind: 'json'
  /** top-level key holding the server map */
  key: string
  entry: (launch: McpLaunch) => Record<string, unknown>
  /** what an existing entry starts */
  launchOf: (entry: unknown) => { command: string | null; args: string[] }
}

interface TomlShape {
  kind: 'toml'
}

interface McpAgentDef {
  id: McpAgentId
  /** config file, relative to the agent's dotfolder unless the agent keeps it elsewhere */
  file: (configDir: string, home: string, explicit: boolean) => string
  shape: JsonShape | TomlShape
  /** a tool the skill table does not know: its name and its config folder, whose presence means it is installed */
  own?: {
    label: string
    dir: (env: NodeJS.ProcessEnv, home: string, platform: NodeJS.Platform) => string
  }
}

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []

const plainLaunch: JsonShape['launchOf'] = (entry) =>
  isRecord(entry)
    ? {
        command: typeof entry.command === 'string' ? entry.command : null,
        args: strings(entry.args),
      }
    : { command: null, args: [] }

const withEnv = (launch: McpLaunch) => (launch.env ? { env: launch.env } : {})

const stdioEntry: JsonShape = {
  kind: 'json',
  key: 'mcpServers',
  entry: (l) => ({ type: 'stdio', command: l.command, args: l.args, ...withEnv(l) }),
  launchOf: plainLaunch,
}

const bareEntry: JsonShape = {
  kind: 'json',
  key: 'mcpServers',
  entry: (l) => ({ command: l.command, args: l.args, ...withEnv(l) }),
  launchOf: plainLaunch,
}

/**
 * Per-user application data. GENOFFICE_HOME stands in for the whole home, so
 * the Windows APPDATA / LOCALAPPDATA of the real account are not read then.
 */
function roamingDir(env: NodeJS.ProcessEnv, home: string): string {
  const fallback = join(home, 'AppData', 'Roaming')
  return env.GENOFFICE_HOME ? fallback : env.APPDATA || fallback
}

function appSupportDir(env: NodeJS.ProcessEnv, home: string, platform: NodeJS.Platform): string {
  if (platform === 'win32') return roamingDir(env, home)
  if (platform === 'darwin') return join(home, 'Library', 'Application Support')
  return env.XDG_CONFIG_HOME || join(home, '.config')
}

/**
 * Claude Desktop from the Microsoft Store runs in a package whose roaming data
 * Windows redirects to LocalCache, so its config is not where the installer
 * build keeps it. The packaged folder wins when it exists.
 */
function claudeDesktopDir(env: NodeJS.ProcessEnv, home: string, platform: NodeJS.Platform): string {
  if (platform === 'win32') {
    const local = env.GENOFFICE_HOME
      ? join(home, 'AppData', 'Local')
      : env.LOCALAPPDATA || join(home, 'AppData', 'Local')
    const packages = join(local, 'Packages')
    let names: string[] = []
    try {
      names = readdirSync(packages)
    } catch {
      // no Packages folder: not a Store install
    }
    for (const name of names.filter((n) => /^claude_/i.test(n)).sort()) {
      const dir = join(packages, name, 'LocalCache', 'Roaming', 'Claude')
      if (isDir(dir)) return dir
    }
  }
  return join(appSupportDir(env, home, platform), 'Claude')
}

const MCP_AGENTS: readonly McpAgentDef[] = [
  {
    id: 'claude-desktop',
    file: (dir) => join(dir, 'claude_desktop_config.json'),
    shape: bareEntry,
    own: { label: 'Claude Desktop', dir: claudeDesktopDir },
  },
  {
    id: 'claude-code',
    // `claude mcp add --scope user` writes ~/.claude.json, or <CLAUDE_CONFIG_DIR>/.claude.json
    file: (dir, home, explicit) => join(explicit ? dir : home, '.claude.json'),
    shape: stdioEntry,
  },
  { id: 'codex', file: (dir) => join(dir, 'config.toml'), shape: { kind: 'toml' } },
  { id: 'cursor', file: (dir) => join(dir, 'mcp.json'), shape: stdioEntry },
  {
    id: 'vscode',
    // the user-level mcp.json (VS Code 1.102 and later): a `servers` map, `inputs` and the rest kept
    file: (dir) => join(dir, 'mcp.json'),
    shape: {
      kind: 'json',
      key: 'servers',
      entry: (l) => ({ type: 'stdio', command: l.command, args: l.args, ...withEnv(l) }),
      launchOf: plainLaunch,
    },
    own: {
      label: 'VS Code',
      dir: (env, home, platform) => join(appSupportDir(env, home, platform), 'Code', 'User'),
    },
  },
  { id: 'gemini', file: (dir) => join(dir, 'settings.json'), shape: bareEntry },
  {
    id: 'copilot',
    file: (dir) => join(dir, 'mcp-config.json'),
    shape: {
      kind: 'json',
      key: 'mcpServers',
      entry: (l) => ({
        type: 'local',
        command: l.command,
        args: l.args,
        ...withEnv(l),
        tools: ['*'],
      }),
      launchOf: plainLaunch,
    },
  },
  {
    id: 'opencode',
    file: (dir) => join(dir, 'opencode.json'),
    shape: {
      kind: 'json',
      key: 'mcp',
      entry: (l) => ({
        type: 'local',
        command: [l.command, ...l.args],
        enabled: true,
        ...(l.env ? { environment: l.env } : {}),
      }),
      launchOf: (entry) => {
        const words = isRecord(entry) ? strings(entry.command) : []
        return { command: words[0] ?? null, args: words.slice(1) }
      },
    },
  },
  { id: 'windsurf', file: (dir) => join(dir, 'mcp_config.json'), shape: bareEntry },
]

export function mcpAgentIds(): McpAgentId[] {
  return MCP_AGENTS.map((a) => a.id)
}

export interface McpConfigOptions {
  env?: NodeJS.ProcessEnv
  home?: string
  /** use this folder as the agent's dotfolder instead of the probed one */
  dir?: string
  /** whose folder layout to use (Claude Desktop and VS Code differ per system); defaults to this one */
  platform?: NodeJS.Platform
}

/** The product name of any agent `mcp` registers in. */
export function mcpAgentLabel(id: McpAgentId): string {
  const def = MCP_AGENTS.find((a) => a.id === id)
  return def?.own?.label ?? agentLabel(id as AgentId)
}

/** The folder the agent keeps its own config in (env overrides applied); null for an unknown agent. */
function configDirOf(
  def: McpAgentDef,
  env: NodeJS.ProcessEnv,
  home: string,
  platform: NodeJS.Platform,
) {
  return def.own ? def.own.dir(env, home, platform) : agentConfigDir(def.id as AgentId, env, home)
}

/** Whether the agent is on this machine, judged by its config folder (as the skill table does). */
export function mcpAgentPresent(id: McpAgentId, opts: McpConfigOptions = {}): boolean {
  const def = MCP_AGENTS.find((a) => a.id === id)
  if (!def) return false
  const env = opts.env ?? process.env
  const home = opts.home ?? homeOf(env)
  if (!def.own) return agentPresent(id as AgentId, env, home)
  return isDir(def.own.dir(env, home, opts.platform ?? process.platform))
}

/** Where `id` keeps its MCP servers; null for an unknown agent. */
export function mcpConfigFile(id: McpAgentId, opts: McpConfigOptions = {}): string | null {
  const def = MCP_AGENTS.find((a) => a.id === id)
  if (!def) return null
  const env = opts.env ?? process.env
  const home = opts.home ?? homeOf(env)
  const dir = opts.dir ?? configDirOf(def, env, home, opts.platform ?? process.platform)
  if (!dir) return null
  const explicit = opts.dir !== undefined || (id === 'claude-code' && !!env.CLAUDE_CONFIG_DIR)
  return def.file(dir, home, explicit)
}

function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory()
  } catch {
    return false
  }
}

function homeOf(env: NodeJS.ProcessEnv): string {
  return env.GENOFFICE_HOME || env.HOME || env.USERPROFILE || ''
}

/** What a person pastes when the file cannot be edited for them. */
export function mcpSnippet(id: McpAgentId, launch: McpLaunch): string {
  const def = MCP_AGENTS.find((a) => a.id === id)!
  if (def.shape.kind === 'toml') return tomlTable(launch)
  return JSON.stringify(
    { [def.shape.key]: { [MCP_SERVER_NAME]: def.shape.entry(launch) } },
    null,
    2,
  )
}

export function readMcpEntry(id: McpAgentId, file: string, launch: McpLaunch): McpEntryState {
  const def = MCP_AGENTS.find((a) => a.id === id)!
  if (!existsSync(file)) {
    return def.shape.kind === 'json' && existsSync(jsoncTwin(file))
      ? { status: 'manual', command: null }
      : { status: 'absent', command: null }
  }
  const text = readConfig(file)
  if (text === null) return { status: 'manual', command: null }
  if (def.shape.kind === 'toml') return tomlState(text, launch)
  if (!text.trim()) return { status: 'absent', command: null }
  const doc = parseJsonObject(text)
  if (!doc) return { status: 'manual', command: null }
  const map = doc[def.shape.key]
  if (map === undefined) return { status: 'absent', command: null }
  if (!isRecord(map)) return { status: 'manual', command: null }
  const entry = map[MCP_SERVER_NAME]
  if (entry === undefined) return { status: 'absent', command: null }
  const { command, args } = def.shape.launchOf(entry)
  if (startsAs(def.shape, entry, launch)) return { status: 'registered', command }
  return { status: isGenofficeLauncher(command, args) ? 'stale' : 'occupied', command }
}

export interface McpWriteOptions {
  /** rewrite the existing file instead of renaming a temp file over it (see overwriteExisting) */
  inPlace?: boolean
}

/** The one variable this app puts in an entry's environment (mcp-launch.ts); any other is the person's. */
const OUR_ENV = 'ELECTRON_RUN_AS_NODE'

/** `launch` with the arguments a person added behind `mcp` in the entry it replaces (`--compact-schemas`). */
function withOwnArgs(launch: McpLaunch, oldArgs: string[]): McpLaunch {
  const at = oldArgs.indexOf('mcp')
  return at < 0 ? launch : { ...launch, args: [...launch.args, ...oldArgs.slice(at + 1)] }
}

const startsWithAll = (all: string[], first: string[]) => first.every((w, i) => all[i] === w)

const envKeyOf = (shape: JsonShape) => (shape.key === 'mcp' ? 'environment' : 'env')

/** Whether the entry starts the server as `launch` does, whatever else it says. */
function startsAs(shape: JsonShape, entry: unknown, launch: McpLaunch): boolean {
  if (!isRecord(entry)) return false
  const { command, args } = shape.launchOf(entry)
  const env = entry[envKeyOf(shape)]
  const { type } = shape.entry(launch)
  return (
    command === launch.command &&
    startsWithAll(args, launch.args) &&
    (entry.type === undefined || entry.type === type) &&
    Object.entries(launch.env ?? {}).every(([k, v]) => isRecord(env) && env[k] === v)
  )
}

/** Our own older entry with only what starts the server changed: a switch, tool permissions and the like stay. */
function updatedEntry(
  shape: JsonShape,
  old: Record<string, unknown>,
  launch: McpLaunch,
): Record<string, unknown> {
  const envKey = envKeyOf(shape)
  const next = shape.entry(withOwnArgs(launch, shape.launchOf(old).args))
  const { [envKey]: oldEnv, ...rest } = old
  const { [OUR_ENV]: _ours, ...theirs } = isRecord(oldEnv) ? oldEnv : {}
  const env = { ...theirs, ...launch.env }
  return {
    ...next,
    ...rest,
    ...('type' in next ? { type: next.type } : {}),
    command: next.command,
    ...('args' in next ? { args: next.args } : {}),
    ...(Object.keys(env).length ? { [envKey]: env } : {}),
  }
}

/**
 * Set the ieumoffice entry; the caller has already decided that is allowed. An
 * entry of ours keeps what the person added to it, any other is replaced whole.
 */
export function writeMcpEntry(
  id: McpAgentId,
  file: string,
  launch: McpLaunch,
  opts: McpWriteOptions = {},
): void {
  const def = MCP_AGENTS.find((a) => a.id === id)!
  const text = existsSync(file) ? readConfig(file) : ''
  if (text === null) throw new Error(`${file} cannot be read as UTF-8 text`)
  if (def.shape.kind === 'toml') {
    const mine = tomlState(text, launch).status
    if (mine === 'manual') {
      throw new Error(`${file} keeps its MCP servers in a form not edited here`)
    }
    const eol = eolOf(text)
    const extras = mine === 'stale' || mine === 'registered' ? tomlExtras(text, launch) : undefined
    const stripped = removeTomlTable(text)
    const body = stripped.length && !stripped.endsWith('\n') ? `${stripped}${eol}` : stripped
    const table = tomlTable(launch, extras).replaceAll('\n', eol)
    save(file, `${body}${body.trim().length ? eol : ''}${table}`, opts)
    return
  }
  const doc = text.trim() ? parseJsonObject(text) : {}
  if (!doc) throw new Error(`${file} is not a JSON object`)
  const map = doc[def.shape.key]
  if (map !== undefined && !isRecord(map)) {
    throw new Error(`"${def.shape.key}" in ${file} is not an object`)
  }
  const old = map?.[MCP_SERVER_NAME]
  const { command, args } = def.shape.launchOf(old)
  const entry =
    isRecord(old) && isGenofficeLauncher(command, args)
      ? updatedEntry(def.shape, old, launch)
      : def.shape.entry(launch)
  doc[def.shape.key] = { ...map, [MCP_SERVER_NAME]: entry }
  save(file, jsonLike(text, doc), opts)
}

/** Remove the ieumoffice entry; false when there was none. Other keys stay. */
export function removeMcpEntry(id: McpAgentId, file: string, opts: McpWriteOptions = {}): boolean {
  const def = MCP_AGENTS.find((a) => a.id === id)!
  if (!existsSync(file)) return false
  const text = readConfig(file)
  if (text === null) throw new Error(`${file} cannot be read as UTF-8 text`)
  if (def.shape.kind === 'toml') {
    const next = removeTomlTable(text)
    if (next === text) return false
    save(file, next, opts)
    return true
  }
  if (!text.trim()) return false
  const doc = parseJsonObject(text)
  if (!doc) throw new Error(`${file} is not a JSON object`)
  const map = doc[def.shape.key]
  if (!isRecord(map) || !(MCP_SERVER_NAME in map)) return false
  const { [MCP_SERVER_NAME]: _dropped, ...rest } = map
  doc[def.shape.key] = rest
  save(file, jsonLike(text, doc), opts)
  return true
}

const LAUNCHER_NAMES = new Set(
  [CLI_COMMAND, `${CLI_COMMAND}.cmd`, `${APP_BINARY_NAME}.exe`].map((n) => n.toLowerCase()),
)

/** What an upstream entry starts: its launcher scripts, or its app binary run as Node on a bundle of the same file name as ours. */
const UPSTREAM_LAUNCHER_NAMES = new Set(['genoffice', 'genoffice.cmd', 'genoffice.exe'])

/**
 * Any ieumoffice launcher, whatever install it came from (an older app path is
 * ours to update): the launcher scripts, or the app run as Node on the CLI
 * bundle. The bundle keeps the upstream file name, so an entry running it on
 * the upstream binary is the upstream's, not ours.
 */
export function isGenofficeLauncher(command: string | null, args: string[] = []): boolean {
  const program = command ? fileName(command) : ''
  if (LAUNCHER_NAMES.has(program)) return true
  if (UPSTREAM_LAUNCHER_NAMES.has(program)) return false
  return args.some((a) => fileName(a) === CLI_BUNDLE_FILE)
}

/** basename for either path flavour: Windows entries are read on any host */
function fileName(p: string): string {
  return p.slice(Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) + 1).toLowerCase()
}

/** A symlinked config (stow, nix) is written through to its target so the link survives the rename. */
function save(file: string, content: string, opts: McpWriteOptions): void {
  const real = followLinks(file)
  if (opts.inPlace) {
    overwriteExisting(real, content)
    return
  }
  mkdirSync(dirname(real), { recursive: true })
  writeOutput(real, content)
}

/**
 * Like realpath, but a dangling link resolves to where its target would be.
 * Each hop is taken from the real parent directory, so a relative link inside
 * a symlinked folder lands where the filesystem would take it.
 */
function followLinks(file: string): string {
  let cur = join(realizedPath(dirname(file)), basename(file))
  for (let i = 0; i < 32; i++) {
    let target: string
    try {
      if (!lstatSync(cur).isSymbolicLink()) return cur
      target = readlinkSync(cur)
    } catch {
      return cur
    }
    const next = isAbsolute(target) ? target : join(dirname(cur), target)
    cur = join(realizedPath(dirname(next)), basename(next))
  }
  return cur
}

function jsoncTwin(file: string): string {
  return file.replace(/\.json$/, '.jsonc')
}

/** The file as text; null when it cannot be read (another account's, locked) or is not UTF-8, which a rewrite would garble. */
function readConfig(file: string): string | null {
  try {
    const bytes = readFileSync(file)
    return isUtf8(bytes) ? bytes.toString('utf-8') : null
  } catch {
    return null
  }
}

const eolOf = (text: string) => (text.includes('\r\n') ? '\r\n' : '\n')

/** `doc` laid out as `text` was: its indent, line ends and final newline. A one-line file is spread out. */
function jsonLike(text: string, doc: Record<string, unknown>): string {
  const indent = /^\s*\{\r?\n([ \t]+)"/.exec(text)?.[1] ?? '  '
  const out = JSON.stringify(doc, null, indent).replaceAll('\n', eolOf(text))
  return text.includes('\n') && !text.endsWith('\n') ? out : `${out}${eolOf(text)}`
}

/** An integer JavaScript cannot hold would come back changed from a rewrite. */
function hasUnsafeInteger(text: string): boolean {
  const bare = text.replace(/"[^"\\]*(?:\\.[^"\\]*)*"/g, '""')
  return (bare.match(/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g) ?? []).some(
    (n) => /^-?\d+$/.test(n) && !Number.isSafeInteger(Number(n)),
  )
}

function parseJsonObject(text: string): Record<string, unknown> | null {
  if (hasUnsafeInteger(text)) return null
  try {
    const raw: unknown = JSON.parse(text)
    return isRecord(raw) ? raw : null
  } catch {
    return null
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

const TOML_HEADER =
  /^\s*\[\s*mcp_servers\s*\.\s*(?:"ieumoffice"|'ieumoffice'|ieumoffice)\s*(\.[^\]]*)?\]/

/** `env` becomes the `[mcp_servers.ieumoffice.env]` sub-table Codex reads its `env` map from. */
function tomlTable(launch: McpLaunch, extras?: TomlExtras): string {
  const args = [...launch.args, ...(extras?.args ?? [])]
  const own = [
    `command = ${JSON.stringify(launch.command)}`,
    `args = ${JSON.stringify(args)}`,
    ...(extras?.own ?? []),
  ]
  const env = [
    ...(extras?.envInOwn ? [] : Object.entries(launch.env ?? {})).map(
      ([k, v]) => `${k} = ${JSON.stringify(v)}`,
    ),
    ...(extras?.env ?? []),
  ]
  const tables = [
    [`[mcp_servers.${MCP_SERVER_NAME}]`, ...own],
    ...(env.length ? [[`[mcp_servers.${MCP_SERVER_NAME}.env]`, ...env]] : []),
    ...(extras?.tables ?? []),
  ]
  return tables.map((lines) => `${lines.join('\n')}\n`).join('\n')
}

/** What a person added to our Codex table, as the lines they wrote. */
interface TomlExtras {
  /** arguments behind `mcp` */
  args: string[]
  own: string[]
  env: string[]
  /** the environment is an inline table or dotted keys in the server's own table */
  envInOwn: boolean
  /** sub-tables other than `env`, header included */
  tables: string[][]
}

const TOML_ENV_IN_OWN = /^\s*env\s*[.=]/

/** The line after the value that starts on line `at`: an array may run over several. */
function tomlValueEnd(lines: string[], at: number): number {
  let depth = 0
  for (let i = at; i < lines.length; i++) {
    const bare = lines[i]!.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, '').replace(/#.*/, '')
    depth += (bare.match(/[[{]/g)?.length ?? 0) - (bare.match(/[\]}]/g)?.length ?? 0)
    if (depth <= 0) return i + 1
  }
  return lines.length
}

/** `block` without the values of `keys`, blank lines at the end dropped. */
function tomlWithout(block: string[], keys: string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < block.length;) {
    const end = tomlValueEnd(block, i)
    const key = /^\s*["']?([\w-]+)["']?\s*=/.exec(block[i]!)?.[1]
    if (!key || !keys.includes(key)) out.push(...block.slice(i, end))
    i = end
  }
  while (out.length && !out[out.length - 1]!.trim()) out.pop()
  return out
}

/** Our table and its sub-tables: the part of the header behind the name, and the lines below it. */
function tomlOurs(text: string): Array<{ sub: string; header: string; body: string[] }> {
  const lines = text.split('\n').map((l) => l.replace(/\r$/, ''))
  return tomlTableLines(lines).map(([start, end]) => ({
    sub: (TOML_HEADER.exec(lines[start]!)?.[1] ?? '').replace(/[\s"'.]/g, ''),
    header: lines[start]!,
    body: lines.slice(start + 1, end),
  }))
}

function tomlExtras(text: string, launch: McpLaunch): TomlExtras {
  const ours = tomlOurs(text)
  const own = ours.find((t) => !t.sub)?.body ?? []
  return {
    args: withOwnArgs(launch, tomlStrings(own, 'args')).args.slice(launch.args.length),
    own: tomlWithout(own, ['command', 'args']),
    env: ours.filter((t) => t.sub === 'env').flatMap((t) => tomlWithout(t.body, [OUR_ENV])),
    envInOwn: own.some((l) => TOML_ENV_IN_OWN.test(l)),
    tables: ours
      .filter((t) => t.sub && t.sub !== 'env')
      .map((t) => [t.header, ...tomlWithout(t.body, [])]),
  }
}

/** The `[mcp_servers.ieumoffice]` table and its sub-tables (`[mcp_servers.ieumoffice.env]`), as line ranges. */
function tomlTableLines(lines: string[]): Array<[number, number]> {
  const out: Array<[number, number]> = []
  for (let i = 0; i < lines.length; i++) {
    if (!TOML_HEADER.test(lines[i]!)) continue
    let end = i + 1
    while (end < lines.length && !/^\s*\[/.test(lines[end]!)) end++
    const next = end
    // comments after the last key introduce what follows (or are the person's own): not ours to drop
    let last = end
    while (last > i + 1 && /^\s*(#|$)/.test(lines[last - 1]!)) last--
    const comment = lines.slice(last, end).findIndex((l) => l.trim().startsWith('#'))
    if (comment >= 0) end = last + comment
    out.push([i, end])
    i = next - 1
  }
  return out
}

const TOML_SERVERS = `(?:"mcp_servers"|'mcp_servers'|mcp_servers)`
const TOML_OURS = `(?:"ieumoffice"|'ieumoffice'|ieumoffice)`
/** `mcp_servers = { … }`, or a dotted `mcp_servers.ieumoffice… =` key */
const TOML_INLINE = new RegExp(`^\\s*${TOML_SERVERS}\\s*(?:=|\\.\\s*${TOML_OURS}\\s*[.=])`)
const TOML_SERVERS_HEADER = new RegExp(`^\\s*\\[\\s*${TOML_SERVERS}\\s*\\]`)
const TOML_OUR_KEY = new RegExp(`^\\s*${TOML_OURS}\\s*[.=]`)
const TOML_QUOTED_HEADER = new RegExp(
  `^\\s*\\[\\s*(?:"mcp_servers"|'mcp_servers')\\s*\\.\\s*${TOML_OURS}\\s*[.\\]]`,
)

/**
 * The servers are kept in a form where adding `[mcp_servers.ieumoffice]` would
 * define the same key twice, and Codex then refuses the whole file.
 */
function tomlUneditable(text: string): boolean {
  let table: 'root' | 'servers' | 'other' = 'root'
  for (const line of text.split('\n')) {
    if (TOML_QUOTED_HEADER.test(line)) return true
    if (/^\s*\[/.test(line)) table = TOML_SERVERS_HEADER.test(line) ? 'servers' : 'other'
    else if (table === 'root' && TOML_INLINE.test(line)) return true
    else if (table === 'servers' && TOML_OUR_KEY.test(line)) return true
  }
  return false
}

function tomlState(text: string, launch: McpLaunch): McpEntryState {
  if (tomlUneditable(text)) return { status: 'manual', command: null }
  const ours = tomlOurs(text)
  if (!ours.length) return { status: 'absent', command: null }
  const own = ours.find((t) => !t.sub)?.body ?? []
  const command = tomlString(own, 'command')
  const args = tomlStrings(own, 'args')
  const inOwn = own.filter((l) => TOML_ENV_IN_OWN.test(l)).join('\n')
  const envTable = ours.filter((t) => t.sub === 'env').flatMap((t) => t.body)
  const env = Object.entries(launch.env ?? {})
  const envSet = env.every(([k, v]) =>
    inOwn
      ? new RegExp(`\\b${k}["']?\\s*=\\s*["']${v}["']`).test(inOwn)
      : tomlString(envTable, k) === v,
  )
  if (command === launch.command && startsWithAll(args, launch.args) && envSet) {
    return { status: 'registered', command }
  }
  if (!isGenofficeLauncher(command, args)) return { status: 'occupied', command }
  // an environment written inside the table cannot get our value from a second `env`
  return inOwn && !envSet ? { status: 'manual', command } : { status: 'stale', command }
}

function tomlValue(block: string[], key: string): string | null {
  const line = block.find((l) => new RegExp(`^\\s*${key}\\s*=`).test(l))
  return line ? line.replace(new RegExp(`^\\s*${key}\\s*=\\s*`), '').trim() : null
}

function tomlString(block: string[], key: string): string | null {
  const m = /^("(?:[^"\\]|\\.)*"|'[^']*')\s*(?:#.*)?$/.exec(tomlValue(block, key) ?? '')
  if (!m) return null
  const lit = m[1]!
  if (lit.startsWith("'")) return lit.slice(1, -1)
  try {
    return JSON.parse(lit) as string
  } catch {
    return null
  }
}

function tomlStrings(block: string[], key: string): string[] {
  const at = block.findIndex((l) => new RegExp(`^\\s*${key}\\s*=\\s*\\[`).test(l))
  if (at < 0) return []
  const value = block.slice(at, tomlValueEnd(block, at)).join('\n')
  // strings and comments in the order they stand, so a # inside a string is no comment
  return [...value.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'|#.*/g)].flatMap((m) => {
    if (m[2] !== undefined) return [m[2]]
    if (m[1] === undefined) return []
    try {
      return [JSON.parse(`"${m[1]}"`) as string]
    } catch {
      return []
    }
  })
}

function removeTomlTable(text: string): string {
  const lines = text.split('\n')
  const ranges = tomlTableLines(lines)
  if (!ranges.length) return text
  const keep: string[] = []
  let i = 0
  for (const [start, end] of ranges) {
    keep.push(...lines.slice(i, start))
    i = end
  }
  keep.push(...lines.slice(i))
  // a CRLF file whose last table was ours: the separator's lone CR goes with it
  return keep.join('\n').replace(/(^|\n)\r$/, '$1')
}
