import { existsSync } from 'node:fs'
import { isAbsolute, join as joinHost, posix, relative, win32 } from 'node:path'
import {
  mcpAgentIds,
  mcpAgentLabel,
  mcpAgentPresent,
  mcpConfigFile,
  mcpSnippet,
  readMcpEntry,
  removeMcpEntry,
  writeMcpEntry,
  type McpAgentId,
  type McpEntryState,
} from '@genoffice/cli/agent-mcp'
import {
  agentTarget,
  installSkill,
  legacySkillCopies,
  readInstallState,
  SHARED_AGENT_ID,
  type AgentId,
  type BundledSkill,
  type SkillLedger,
} from '@genoffice/cli/agent-skills'
import { launcherFileName } from '@genoffice/cli/install'
import { mcpLaunchFromLauncher, type McpLaunch } from '@genoffice/cli/mcp-launch'
import type { ProgramRow, ProgramState } from '../shared/integrations-api'

/**
 * Settings → Integrations, "use GenOffice from other AI apps": one row per AI
 * app, whose [Connect] registers the stdio MCP server in that app's config and,
 * when the app reads skills, installs the bundled skill where it looks. The MCP
 * entry is what makes the tools appear, so it alone decides the row's state.
 * Nothing is written without a click; disconnecting removes only the MCP entry
 * (the skill stays, and is managed under "set up by hand").
 */

/** The skills row each app reads from; Claude Desktop and VS Code have none this app installs to. */
const SKILL_ROW: Partial<Record<McpAgentId, AgentId>> = {
  'claude-code': 'claude-code',
  windsurf: 'windsurf',
  codex: SHARED_AGENT_ID,
  cursor: SHARED_AGENT_ID,
  gemini: SHARED_AGENT_ID,
  copilot: SHARED_AGENT_ID,
  opencode: SHARED_AGENT_ID,
}

export interface ProgramEnv {
  /** directory holding the ieumoffice launcher */
  cliDir: string
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  home?: string
  /**
   * the Microsoft Store build: what it creates under AppData only it can see,
   * and its own folder (so the registered launcher path) changes with every update
   */
  store?: boolean
  /** whether a program of `platform` is on disk; a test of another system's paths brings its own */
  exists?: (path: string) => boolean
}

/**
 * The absolute launcher, as `ieumoffice mcp install` writes it: an app started
 * from the Dock or Start menu does not see the PATH a terminal has, so the
 * bare command name is never written.
 */
export function programLaunch(e: ProgramEnv): McpLaunch {
  const platform = e.platform ?? process.platform
  const join = platform === 'win32' ? win32.join : posix.join
  return mcpLaunchFromLauncher(join(e.cliDir, launcherFileName(platform)), {
    platform,
    exists: e.exists ?? existsSync,
  })
}

const configOpts = (e: ProgramEnv) => ({
  ...(e.env ? { env: e.env } : {}),
  ...(e.home ? { home: e.home } : {}),
  ...(e.platform ? { platform: e.platform } : {}),
})

/** Whether `file` lies in the AppData folders Windows keeps a Store app's new files of to itself. */
function underAppData(file: string, e: ProgramEnv): boolean {
  const env = e.env ?? process.env
  const home = env.GENOFFICE_HOME || e.home || env.USERPROFILE || ''
  const roots = [
    ...(home ? [joinHost(home, 'AppData')] : []),
    ...(!env.GENOFFICE_HOME && env.APPDATA ? [env.APPDATA] : []),
    ...(!env.GENOFFICE_HOME && env.LOCALAPPDATA ? [env.LOCALAPPDATA] : []),
  ]
  return roots.some((root) => {
    const rel = relative(root, file)
    return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
  })
}

/** An existing AppData config is rewritten in place by a Store build; see overwriteExisting. */
const writeOpts = (config: string, e: ProgramEnv) => ({
  inPlace: e.store === true && underAppData(config, e),
})

/** The entry, or `manual` where [Connect] would have to create a file the AI app could never see. */
function entryOf(id: McpAgentId, config: string, launch: McpLaunch, e: ProgramEnv): McpEntryState {
  const entry = readMcpEntry(id, config, launch)
  return entry.status === 'absent' && writeOpts(config, e).inPlace && !existsSync(config)
    ? { status: 'manual', command: null }
    : entry
}

/** Our own entry whose program is gone, as after a Store update: the AI app cannot start it any more. */
function startsNothing(entry: McpEntryState, e: ProgramEnv): boolean {
  const path = (e.platform ?? process.platform) === 'win32' ? win32 : posix
  return (
    entry.status === 'stale' &&
    entry.command !== null &&
    path.isAbsolute(entry.command) &&
    !(e.exists ?? existsSync)(entry.command)
  )
}

/** Some app's entry starts a program that is no longer there (reads the config files, writes nothing). */
export function anyProgramBroken(e: ProgramEnv): boolean {
  const launch = programLaunch(e)
  return mcpAgentIds().some((id) => {
    const config = mcpConfigFile(id, configOpts(e))
    return config !== null && startsNothing(readMcpEntry(id, config, launch), e)
  })
}

function rowOf(
  id: McpAgentId,
  e: ProgramEnv,
  launch: McpLaunch,
  skill: BundledSkill,
  ledger: SkillLedger,
): ProgramRow {
  const config = mcpConfigFile(id, configOpts(e))!
  const entry = entryOf(id, config, launch, e)
  const skillRow = SKILL_ROW[id]
  const skillDir = skillRow ? agentTarget(skillRow, e.env, e.home)?.skillsDir : undefined
  const skillState = skillDir ? readInstallState(skillDir, skill, ledger).status : undefined
  const state: ProgramState =
    entry.status === 'registered'
      ? skillState === 'outdated'
        ? 'update'
        : 'connected'
      : entry.status === 'stale'
        ? 'update'
        : entry.status === 'absent'
          ? 'notConnected'
          : entry.status
  return {
    id,
    label: mcpAgentLabel(id),
    state,
    config,
    ...(skillDir ? { skillsDir: skillDir } : {}),
    ...(startsNothing(entry, e) ? { broken: true } : {}),
    ...(entry.status === 'occupied' && entry.command ? { occupiedBy: entry.command } : {}),
    ...(state === 'manual' ? { snippet: mcpSnippet(id, launch) } : {}),
  }
}

/** The apps found on this machine, plus any that already hold an ieumoffice entry, in table order. */
export function programRows(e: ProgramEnv, skill: BundledSkill, ledger: SkillLedger): ProgramRow[] {
  const launch = programLaunch(e)
  const out: ProgramRow[] = []
  for (const id of mcpAgentIds()) {
    const config = mcpConfigFile(id, configOpts(e))!
    if (
      mcpAgentPresent(id, configOpts(e)) ||
      readMcpEntry(id, config, launch).status !== 'absent'
    ) {
      out.push(rowOf(id, e, launch, skill, ledger))
    }
  }
  return out
}

function known(id: string): id is McpAgentId {
  return (mcpAgentIds() as string[]).includes(id)
}

/**
 * Register the server (replacing our own older entry; another program's entry
 * only with `replace`), then bring the skill this app reads up to date. A skill
 * edited by hand, a newer one or someone else's folder is left alone.
 */
export function connectProgram(
  id: string,
  opts: { replace?: boolean },
  e: ProgramEnv,
  skill: BundledSkill,
  ledger: SkillLedger,
): ProgramRow {
  if (!known(id)) throw new Error('unknown program')
  const launch = programLaunch(e)
  const config = mcpConfigFile(id, configOpts(e))!
  const before = entryOf(id, config, launch, e)
  if (before.status === 'manual') return rowOf(id, e, launch, skill, ledger)
  if (before.status === 'occupied' && !opts.replace) throw new Error('entry occupied')
  if (before.status !== 'registered') {
    writeMcpEntry(id, config, launch, writeOpts(config, e))
  }
  const skillRow = SKILL_ROW[id]
  const target = skillRow ? agentTarget(skillRow, e.env, e.home) : null
  if (target) {
    const status = readInstallState(target.skillsDir, skill, ledger).status
    if (status === 'missing' || status === 'outdated') installSkill(target.skillsDir, skill, ledger)
    // as the shared row's own button does: older copies this app wrote come along
    if (skillRow === SHARED_AGENT_ID) {
      for (const copy of legacySkillCopies(ledger, e.env, e.home, SHARED_AGENT_ID)) {
        if (readInstallState(copy.skillsDir, skill, ledger).status === 'outdated') {
          installSkill(copy.skillsDir, skill, ledger)
        }
      }
    }
  }
  return rowOf(id, e, launch, skill, ledger)
}

/** Remove our MCP entry; an entry that starts another program is not ours to remove. */
export function disconnectProgram(
  id: string,
  e: ProgramEnv,
  skill: BundledSkill,
  ledger: SkillLedger,
): ProgramRow {
  if (!known(id)) throw new Error('unknown program')
  const launch = programLaunch(e)
  const config = mcpConfigFile(id, configOpts(e))!
  const before = readMcpEntry(id, config, launch)
  if (before.status === 'registered' || before.status === 'stale') {
    removeMcpEntry(id, config, writeOpts(config, e))
  }
  return rowOf(id, e, launch, skill, ledger)
}
