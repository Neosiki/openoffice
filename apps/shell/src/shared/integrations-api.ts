import type {
  AgentId,
  AgentTarget,
  SkillInstallState,
  SkillInstallStatus,
} from '@genoffice/cli/agent-skills'
import type { InstallOutcome } from '@genoffice/cli/install'
import type { McpAgentId } from '@genoffice/cli/agent-mcp'

export type { AgentId, AgentTarget, McpAgentId, SkillInstallState, SkillInstallStatus }

/**
 * An AI app's row under "use GenOffice from other AI apps", judged by its MCP entry:
 * - `connected`: our entry, as this install would write it
 * - `update`: our entry from another install path, or the skill it reads is older than the bundled one
 * - `notConnected`: no ieumoffice entry
 * - `occupied`: an entry named ieumoffice starts another program
 * - `manual`: the config cannot be edited safely (comments, a shape we do not know), or it does not
 *   exist yet and Windows would hide the one a Store build creates
 */
export type ProgramState = 'connected' | 'update' | 'notConnected' | 'occupied' | 'manual'

export interface ProgramRow {
  id: McpAgentId
  /** product name, shown as is */
  label: string
  state: ProgramState
  /** the config file [Connect] writes */
  config: string
  /** the skills folder [Connect] also installs to, when the app reads one */
  skillsDir?: string
  /** our entry starts a program that is no longer there: the AI app has no tools until it is updated */
  broken?: boolean
  /** what the occupying entry starts */
  occupiedBy?: string
  /** `manual`: what to paste into the config by hand */
  snippet?: string
}

export type McpCheckResult =
  | { ok: true; tools: number }
  | { ok: false; error: 'timeout' | 'start' | 'exited' | 'protocol' | 'ephemeral'; detail?: string }

/**
 * The shared `~/.agents` row (`SHARED_AGENT_ID` of @genoffice/cli/agent-skills, which the
 * renderer cannot import: it reads the disk). Codex, Cursor, Gemini CLI, Copilot and
 * OpenCode read that folder; a row with `legacy` set is an older copy in one of their own.
 */
export const SHARED_AGENT_ID = 'agents' satisfies AgentId

export interface CliStatus extends InstallOutcome {
  /** directory holding the genoffice launcher (what `~/.genoffice/launcher` points at) */
  launcherDir: string
  /** app runs from a dmg / AppImage mount: the launcher path will not survive a restart */
  ephemeral: boolean
  /** version of the bundled command line */
  version: string
}

export interface IntegrationsStatus {
  cli: CliStatus
  /** version of the bundled skill (skills/genoffice/SKILL.md front matter) */
  skillVersion: string
  /** lowest CLI version that skill describes */
  skillNeedsCli: string
  /** install rows present on this machine, then the legacy copies (`legacy: true`), in pane order */
  agents: Array<AgentTarget & { state: SkillInstallState }>
  /** AI apps found here (or already holding our entry), in pane order */
  programs: ProgramRow[]
}

export interface IntegrationsApi {
  /** probe the CLI link and every detected agent's skills directory (no writes) */
  status(): Promise<IntegrationsStatus>
  /** lightweight check for whether any detected assistant holds an older skill (skips CLI PATH probe) */
  skillUpdateDue?(): Promise<boolean>
  /**
   * write the bundled skill into one row's skills directory (or a picked folder); the shared
   * row also rewrites the legacy copies that are outdated, and a legacy row only takes a write
   * when this app wrote a copy there before
   */
  installSkill(target: { agentId: AgentId } | { dir: string }): Promise<SkillInstallState>
  /** remove a skill this app wrote */
  uninstallSkill(agentId: AgentId): Promise<SkillInstallState>
  /** folder picker for "install elsewhere"; null when cancelled */
  pickSkillDir(title: string): Promise<string | null>
  /** save dialog + write of genoffice-skill-<version>.zip; the saved path, null when cancelled */
  saveSkillZip(title: string): Promise<string | null>
  /** put text on the clipboard (paths, the manual PATH command) */
  copyText(text: string): Promise<void>
  /** register the MCP server in one AI app (and its skill); `replace` overwrites another program's ieumoffice entry */
  connectProgram(id: McpAgentId, opts?: { replace?: boolean }): Promise<ProgramRow>
  /** remove our MCP entry from one AI app */
  disconnectProgram(id: McpAgentId): Promise<ProgramRow>
  /** start the registered server once and list its tools */
  checkMcp(): Promise<McpCheckResult>
  /** open the website's guide for using GenOffice from other AI apps, at one app's section */
  openAgentsHelp(id?: McpAgentId): Promise<void>
}

/** The website's section for each app; the site keeps these anchors (apps without one share "other"). */
export const AGENTS_HELP_SECTIONS: Record<McpAgentId, string> = {
  'claude-desktop': 'claude-desktop',
  'claude-code': 'claude-code',
  codex: 'codex',
  cursor: 'cursor',
  vscode: 'vscode',
  gemini: 'gemini',
  copilot: 'other',
  opencode: 'other',
  windsurf: 'other',
  agents: 'other',
}

export const INTEGRATIONS_CHANNELS = {
  status: 'integrations:status',
  skillUpdateDue: 'integrations:skill-update-due',
  installSkill: 'integrations:install-skill',
  uninstallSkill: 'integrations:uninstall-skill',
  pickSkillDir: 'integrations:pick-skill-dir',
  saveSkillZip: 'integrations:save-skill-zip',
  copyText: 'integrations:copy-text',
  connectProgram: 'integrations:connect-program',
  disconnectProgram: 'integrations:disconnect-program',
  checkMcp: 'integrations:check-mcp',
  openAgentsHelp: 'integrations:open-agents-help',
} as const
