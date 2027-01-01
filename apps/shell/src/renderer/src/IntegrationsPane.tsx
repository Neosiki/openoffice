import { MCP_SERVER_NAME, mcpLaunch, SKILL_NAME, type McpLaunch } from '@genoffice/cli/mcp-launch'
import { PRODUCT_REPO_SLUG } from '@genoffice/i18n'
import { useCallback, useEffect, useState } from 'react'
import { useI18n, type TFunc } from './locale'
import { buildCodingAgentGuide } from './agent-guide-text'
import { diagnosticsUiText } from './i18n/strings-diagnostics'
import { McpServerSection } from './McpServerSection'
import { DriveSettingsCard } from './DriveSettingsCard'
import { WebDavSettingsCard } from './WebDavSettingsCard'
import { McpServersCard } from './mcp/McpServersCard'
import { agentConnectText, type AgentConnectStringKey } from './i18n/strings-agent-connect'
import {
  SHARED_AGENT_ID,
  type AgentId,
  type AgentTarget,
  type IntegrationsStatus,
  type McpCheckResult,
  type ProgramRow,
  type SkillInstallState,
} from '../../shared/integrations-api'

// ── Settings → Integrations ─────────────────────────────────
// Two blocks that point opposite ways: the services GenOffice's AI uses (Drive,
// MCP servers), then other AI apps using GenOffice. The second lists each AI
// app found here with one [Connect], which registers the MCP server (and the
// skill the app reads); everything typed or pasted by hand sits in one fold.
// Every write starts with a click and shows the absolute path first, because
// the app does not see the shell's CODEX_HOME-style overrides and the user has
// to be able to spot a wrong target.

type AgentRow = AgentTarget & { state: SkillInstallState }

/** what the confirm block under a row is about */
interface Pending {
  kind: 'install' | 'uninstall'
  path: string
  /** extra warning line (overwriting edits, replacing a foreign SKILL.md) */
  note?: string
  target: { agentId: AgentId } | { dir: string }
  /** row the block renders under; the custom-folder install has none */
  agentId?: AgentId
}

/** an AI app row's confirm block: what [Connect] / [Disconnect] / [Replace] is about to write */
interface ProgramPending {
  kind: 'connect' | 'disconnect' | 'replace'
  row: ProgramRow
}

/** apps that read their MCP servers only when they start; the rest pick them up in a new chat or window */
const RESTART_TO_SEE = new Set<string>(['claude-desktop'])

export const NPX_INSTALL_COMMAND = `npx skills add ${PRODUCT_REPO_SLUG}`

export { skillUpdateDue } from './integrations-helpers'

const EXAMPLE_KEYS = ['intgExample1', 'intgExample2', 'intgExample3'] as const

export { mcpLaunch, type McpLaunch }

const shellWord = (w: string) => (/\s/.test(w) ? `"${w}"` : w)

/** `-e` is variadic in `claude mcp add`, so it goes before `--transport`, never right before the name. */
export function mcpClaudeCommand(launch: McpLaunch): string {
  const env = Object.entries(launch.env ?? {}).map(([k, v]) => `-e ${k}=${v} `)
  const words = [launch.command, ...launch.args].map(shellWord).join(' ')
  return `claude mcp add ${env.join('')}--transport stdio ${MCP_SERVER_NAME} -- ${words}`
}

export function mcpConfigJson(launch: McpLaunch): string {
  const json = JSON.stringify({ mcpServers: { [MCP_SERVER_NAME]: launch } }, null, 2)
  return json.replace(/"args": \[[^\]]*\]/, `"args": ${JSON.stringify(launch.args)}`)
}

const api = () => window.aiOfficeIntegrations

export function IntegrationsPane({
  t,
  onStatus,
  mcpServers = true,
}: {
  t: TFunc
  onStatus?: (s: IntegrationsStatus) => void
  /** the person's own MCP servers (an AI feature): left out while AI is off */
  mcpServers?: boolean
}) {
  const { lang } = useI18n()
  const [status, setStatus] = useState<IntegrationsStatus | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [busy, setBusy] = useState(false)
  /** one-line outcome shown until the next action: installed hint, saved zip path, copied */
  const [notice, setNotice] = useState<{ agentId?: AgentId; text: string } | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [programPending, setProgramPending] = useState<ProgramPending | null>(null)
  const [programNotice, setProgramNotice] = useState<{ id: string; text: string } | null>(null)
  const [check, setCheck] = useState<McpCheckResult | 'running' | null>(null)
  const c = (key: AgentConnectStringKey, params?: Record<string, string | number>) =>
    agentConnectText(lang, key, params)

  const refresh = useCallback(async () => {
    const s = await api()?.status()
    if (!s) return
    setStatus(s)
    onStatus?.(s)
  }, [onStatus])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const copy = (text: string, key: string) => {
    void api()?.copyText(text)
    setCopied(key)
    window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500)
  }

  const run = async () => {
    if (!pending || busy) return
    setBusy(true)
    try {
      if (pending.kind === 'install') await api()!.installSkill(pending.target)
      else if ('agentId' in pending.target) await api()!.uninstallSkill(pending.target.agentId)
      setNotice(
        pending.kind === 'install' && !pending.agentId ? { text: t('intgInstalledHint') } : null,
      )
      setPending(null)
      await refresh()
    } finally {
      setBusy(false)
    }
  }

  const runProgram = async () => {
    if (!programPending || busy) return
    const { kind, row } = programPending
    setBusy(true)
    try {
      const after =
        kind === 'disconnect'
          ? await api()!.disconnectProgram(row.id)
          : await api()!.connectProgram(row.id, { replace: kind === 'replace' })
      setProgramPending(null)
      setProgramNotice({
        id: row.id,
        text:
          kind === 'disconnect'
            ? c('doneRemoved', { app: row.label })
            : after.state === 'manual'
              ? c('stateManual')
              : c(RESTART_TO_SEE.has(row.id) ? 'doneRestart' : 'doneNewChat', { app: row.label }),
      })
      await refresh()
      if (kind !== 'disconnect' && after.state !== 'manual') void runCheck()
    } catch (err) {
      setProgramPending(null)
      setProgramNotice({
        id: row.id,
        text: c('failed', { error: err instanceof Error ? err.message : String(err) }),
      })
    } finally {
      setBusy(false)
    }
  }

  const runCheck = async () => {
    setCheck('running')
    try {
      setCheck((await api()?.checkMcp()) ?? null)
    } catch (err) {
      setCheck({
        ok: false,
        error: 'start',
        detail: err instanceof Error ? err.message : String(err),
      })
    }
  }

  const askInstall = (row: AgentRow, note?: string) => {
    setNotice(null)
    // installing the shared row also rewrites the older copies that are plainly outdated (see the IPC)
    const also =
      row.id === SHARED_AGENT_ID
        ? (status?.agents ?? [])
            .filter((a) => a.legacy && a.state.status === 'outdated')
            .map((a) => a.state.path)
        : []
    const notes = [note, also.length ? t('intgConfirmAlsoUpdate', { paths: also.join(', ') }) : '']
    setPending({
      kind: 'install',
      path: row.state.path,
      note: notes.filter(Boolean).join(' ') || undefined,
      target: { agentId: row.id },
      agentId: row.id,
    })
  }

  const askUninstall = (row: AgentRow) => {
    setNotice(null)
    setPending({
      kind: 'uninstall',
      path: row.state.path,
      target: { agentId: row.id },
      agentId: row.id,
    })
  }

  const installElsewhere = async () => {
    const dir = await api()?.pickSkillDir(t('intgPickDirTitle'))
    if (!dir) return
    setNotice(null)
    const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/'
    setPending({
      kind: 'install',
      path: `${dir}${sep}${SKILL_NAME}${sep}SKILL.md`,
      target: { dir },
    })
  }

  const downloadZip = async () => {
    const path = await api()?.saveSkillZip(t('intgSaveZipTitle'))
    if (path) setNotice({ text: t('intgSavedTo', { path }) })
  }

  const confirmBlock = (p: Pending) => (
    <div className="set-intg-confirm" role="group">
      <div className="set-field-desc">
        {p.kind === 'install'
          ? t('intgConfirmWrite', { path: p.path })
          : t('intgConfirmRemove', { path: p.path })}
        {p.note ? ` ${p.note}` : ''}
      </div>
      <div className="set-intg-actions">
        <button className="set-btn" disabled={busy} onClick={() => setPending(null)}>
          {t('cancel')}
        </button>
        <button className="set-btn primary" disabled={busy} onClick={() => void run()}>
          {t('intgConfirm')}
        </button>
      </div>
    </div>
  )

  if (!status) {
    return (
      <>
        <h3 className="set-pane-title">{t('setSecIntegrations')}</h3>
        <div className="set-field-desc">{t('intgLoading')}</div>
      </>
    )
  }

  const bundled = status.skillVersion
  const cliTooOld =
    status.skillNeedsCli &&
    status.cli.version &&
    compare(status.cli.version, status.skillNeedsCli) < 0
  const anyInstalled = status.agents.some((a) => a.state.status !== 'missing')
  const launch = mcpLaunch(status.cli)
  // a link in ~/.local/bin that the shell does not search is not "ready": show the PATH line instead of the sudo command
  const cliOnPath = status.cli.status === 'present' && !status.cli.pathHint
  const cliFix = status.cli.pathHint ?? status.cli.manual

  const examples = (
    <div className="set-intg-examples">
      {EXAMPLE_KEYS.map((key) => (
        <div key={key} className="set-intg-example">
          <span className="set-intg-example-text">“{t(key)}”</span>
          <button className="set-btn" onClick={() => copy(t(key), key)}>
            {copied === key ? t('intgCopied') : t('intgCopy')}
          </button>
        </div>
      ))}
    </div>
  )

  const programs = status.programs ?? []
  const ephemeral = status.cli.ephemeral

  const programState = (row: ProgramRow): string => {
    switch (row.state) {
      case 'connected':
        return c('stateConnected')
      case 'update':
        return c('stateUpdate')
      case 'notConnected':
        return c('stateNotConnected')
      case 'occupied':
        return c('stateOccupied')
      case 'manual':
        return c('stateManual')
    }
  }

  const programActions = (row: ProgramRow) => {
    if (ephemeral) return null
    const ask = (kind: ProgramPending['kind']) => {
      setProgramNotice(null)
      setProgramPending({ kind, row })
    }
    switch (row.state) {
      case 'notConnected':
        return (
          <button className="set-btn" onClick={() => ask('connect')}>
            {c('connect')}
          </button>
        )
      case 'update':
        return (
          <>
            <button className="set-btn" onClick={() => ask('disconnect')}>
              {c('disconnect')}
            </button>
            <button className="set-btn" onClick={() => ask('connect')}>
              {c('update')}
            </button>
          </>
        )
      case 'connected':
        return (
          <button className="set-btn" onClick={() => ask('disconnect')}>
            {c('disconnect')}
          </button>
        )
      case 'occupied':
        return (
          <button className="set-btn" onClick={() => ask('replace')}>
            {c('replace')}
          </button>
        )
      case 'manual':
        return (
          <button className="set-btn" onClick={() => copy(row.snippet ?? '', `snippet-${row.id}`)}>
            {copied === `snippet-${row.id}` ? t('intgCopied') : c('copySnippet')}
          </button>
        )
    }
  }

  const programConfirm = (p: ProgramPending) => {
    const text =
      p.kind === 'disconnect'
        ? c('confirmDisconnect', { path: p.row.config })
        : [
            p.row.skillsDir
              ? c('confirmConnectSkill', { path: p.row.config, skills: p.row.skillsDir })
              : c('confirmConnect', { path: p.row.config }),
            p.kind === 'replace' ? c('confirmReplace', { command: p.row.occupiedBy ?? '' }) : '',
          ]
            .filter(Boolean)
            .join(' ')
    return (
      <div className="set-intg-confirm" role="group">
        <div className="set-field-desc">{text}</div>
        <div className="set-intg-actions">
          <button className="set-btn" disabled={busy} onClick={() => setProgramPending(null)}>
            {t('cancel')}
          </button>
          <button className="set-btn primary" disabled={busy} onClick={() => void runProgram()}>
            {t('intgConfirm')}
          </button>
        </div>
      </div>
    )
  }

  const checkLine = (() => {
    if (!check) return null
    if (check === 'running') return c('checkRunning')
    if (check.ok) return c('checkOk', { n: check.tools })
    if (check.error === 'ephemeral') return t('intgCliEphemeral')
    if (check.error === 'timeout') return c('checkTimeout')
    return c('checkFailed', { detail: check.detail || check.error })
  })()

  return (
    <>
      <h3 className="set-pane-title">{t('setSecIntegrations')}</h3>

      <DriveSettingsCard aiOn={mcpServers} />

      <WebDavSettingsCard />

      {mcpServers && <McpServersCard />}

      <section className="set-intg-part" data-testid="intg-programs">
        <h4 className="set-pane-subtitle">{c('title')}</h4>
        <div className="set-field-desc set-intg-who" data-testid="intg-mcp-who">
          {c('who')}
        </div>
        <div className="set-field-desc set-intg-lead">{c('desc')}</div>
        {ephemeral && <div className="set-field-desc set-intg-warn">{t('intgCliEphemeral')}</div>}
        {cliTooOld && (
          <div className="set-field-desc set-intg-warn">
            {t('intgCliNeedsUpdate', { v: status.skillNeedsCli })}
          </div>
        )}

        {programs.length === 0 ? (
          <div className="set-field-desc set-intg-empty" data-testid="intg-programs-empty">
            {c('empty')}
          </div>
        ) : (
          <ul className="set-intg-programs">
            {programs.map((row) => (
              <li
                key={row.id}
                className="set-intg-program"
                data-program={row.id}
                data-state={row.state}
              >
                <div className="set-intg-program-line">
                  <div className="set-field-stack">
                    <div className="set-field-label">{row.label}</div>
                    <div className="set-field-desc set-intg-state" data-tip={row.config}>
                      {programState(row)}
                    </div>
                  </div>
                  <div className="set-intg-actions">{programActions(row)}</div>
                </div>
                {programPending?.row.id === row.id && programConfirm(programPending)}
                {programNotice?.id === row.id && (
                  <div className="set-field-desc set-intg-notice" role="status">
                    {programNotice.text}
                  </div>
                )}
                {row.state === 'manual' && row.snippet && (
                  <div className="set-intg-code set-intg-code-block">
                    <code>{row.snippet}</code>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        <div className="set-intg-check">
          <div className="set-field-stack">
            <div className="set-field-label">{c('checkTitle')}</div>
            <div className="set-field-desc" role="status" data-testid="intg-check-result">
              {checkLine ?? c('checkDesc')}
            </div>
          </div>
          <div className="set-intg-actions">
            <button
              className="set-btn"
              disabled={check === 'running' || ephemeral}
              onClick={() => void runCheck()}
            >
              {c('checkRun')}
            </button>
          </div>
        </div>

        <h5 className="set-intg-sub">{c('tryTitle')}</h5>
        <div className="set-field-desc set-intg-lead">{c('tryDesc')}</div>
        {examples}
        <button
          type="button"
          className="set-link set-intg-guide-link"
          onClick={() => void api()?.openAgentsHelp()}
        >
          {c('guideLink')}
        </button>

        <details className="set-intg-details set-intg-manual" data-testid="intg-manual">
          <summary>{c('manualToggle')}</summary>
          <div className="set-field-desc set-intg-lead">{c('manualDesc')}</div>

          <h5 className="set-intg-sub">
            {c('manualSkillTitle')}
            <span className="set-intg-version">{t('intgSkillVersion', { v: bundled })}</span>
          </h5>
          <div className="set-field-desc set-intg-lead">{t('intgCliPartDesc')}</div>
          {status.agents.map((row) => {
            const { state } = row
            return (
              <div
                key={row.id}
                className={row.legacy ? 'set-intg-row set-intg-row-legacy' : 'set-intg-row'}
                data-agent={row.id}
                data-state={state.status}
              >
                <div className="set-field">
                  <div className="set-field-text">
                    <div className="set-field-stack">
                      <div className="set-field-label">{rowLabel(t, row)}</div>
                      <div className="set-field-desc set-intg-state" data-tip={state.path}>
                        {stateText(t, state, bundled)}
                      </div>
                      {row.legacy && (
                        <div className="set-field-desc set-intg-legacy">
                          {t('intgLegacyHint', { tool: row.label })}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="set-intg-actions">
                    {state.status === 'missing' && !row.legacy && (
                      <button className="set-btn" onClick={() => askInstall(row)}>
                        {t('intgInstall')}
                      </button>
                    )}
                    {(state.status === 'outdated' ||
                      (state.status === 'foreign' && state.older)) && (
                      <button className="set-btn" onClick={() => askInstall(row)}>
                        {t('intgUpdate')}
                      </button>
                    )}
                    {state.status === 'modified' && (
                      <button
                        className="set-btn"
                        onClick={() => askInstall(row, t('intgConfirmOverwriteModified'))}
                      >
                        {t('intgUpdate')}
                      </button>
                    )}
                    {state.status === 'newer' && (
                      <button className="set-btn" onClick={() => askInstall(row)}>
                        {t('intgReinstall', { v: bundled })}
                      </button>
                    )}
                    {state.status === 'occupied' && (
                      <button
                        className="set-btn"
                        onClick={() => askInstall(row, t('intgConfirmOverwriteOccupied'))}
                      >
                        {t('intgOverwrite')}
                      </button>
                    )}
                    {(state.status === 'installed' ||
                      state.status === 'outdated' ||
                      state.status === 'modified') && (
                      <button className="set-btn" onClick={() => askUninstall(row)}>
                        {t('intgUninstall')}
                      </button>
                    )}
                  </div>
                </div>
                {pending?.agentId === row.id && confirmBlock(pending)}
                {notice?.agentId === row.id && (
                  <div className="set-field-desc set-intg-notice">{notice.text}</div>
                )}
              </div>
            )
          })}

          <div className="set-field-desc set-intg-lead">{t('intgOtherDesc')}</div>
          <div className="set-intg-option">
            <span className="set-intg-option-letter">A</span>
            <div className="set-field-stack">
              <div className="set-field-label">{t('intgOtherFolderTitle')}</div>
              <div className="set-field-desc">{t('intgOtherFolderDesc')}</div>
            </div>
            <button className="set-btn" onClick={() => void installElsewhere()}>
              {t('intgInstallElsewhere')}
            </button>
          </div>
          <div className="set-intg-option">
            <span className="set-intg-option-letter">B</span>
            <div className="set-field-stack">
              <div className="set-field-label">{t('intgOtherZipTitle')}</div>
              <div className="set-field-desc">{t('intgOtherZipDesc')}</div>
            </div>
            <button className="set-btn" onClick={() => void downloadZip()}>
              {t('intgDownloadZip')}
            </button>
          </div>
          <div className="set-intg-option">
            <span className="set-intg-option-letter">C</span>
            <div className="set-field-stack">
              <div className="set-field-label">{t('intgOtherNpxTitle')}</div>
              <div className="set-field-desc">{t('intgOtherNpxDesc')}</div>
              <div className="set-intg-code">
                <code>{NPX_INSTALL_COMMAND}</code>
                <button className="set-btn" onClick={() => copy(NPX_INSTALL_COMMAND, 'npx')}>
                  {copied === 'npx' ? t('intgCopied') : t('intgCopy')}
                </button>
              </div>
            </div>
          </div>
          {pending && !pending.agentId && confirmBlock(pending)}
          {notice && !notice.agentId && (
            <div className="set-field-desc set-intg-notice">{notice.text}</div>
          )}
          <div className="set-field-desc set-intg-lead">
            {anyInstalled ? t('intgStep2Note') : t('intgStep1Desc')}
          </div>

          <h5 className="set-intg-sub">{c('manualMcpTitle')}</h5>
          <div className="set-intg-mcp">
            {ephemeral ? (
              <div className="set-field-desc set-intg-lead">{t('intgCliEphemeral')}</div>
            ) : (
              <>
                <div className="set-intg-option">
                  <div className="set-field-stack">
                    <div className="set-field-label">{t('intgMcpClaudeTitle')}</div>
                    <div className="set-field-desc">{t('intgMcpClaudeDesc')}</div>
                    <div className="set-intg-code">
                      <code>{mcpClaudeCommand(launch)}</code>
                      <button
                        className="set-btn"
                        onClick={() => copy(mcpClaudeCommand(launch), 'mcp-claude')}
                      >
                        {copied === 'mcp-claude' ? t('intgCopied') : t('intgCopy')}
                      </button>
                    </div>
                  </div>
                </div>
                <div className="set-intg-option">
                  <div className="set-field-stack">
                    <div className="set-field-label">{t('intgMcpOtherTitle')}</div>
                    <div className="set-field-desc">{t('intgMcpOtherDesc')}</div>
                    <div className="set-intg-code set-intg-code-block">
                      <code>{mcpConfigJson(launch)}</code>
                      <button
                        className="set-btn"
                        onClick={() => copy(mcpConfigJson(launch), 'mcp-json')}
                      >
                        {copied === 'mcp-json' ? t('intgCopied') : t('intgCopy')}
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>

          <h5 className="set-intg-sub">{t('intgMcpHttpTitle')}</h5>
          <div className="set-field-desc set-intg-lead">{t('intgMcpHttpDesc')}</div>
          <McpServerSection t={t} />

          <h5 className="set-intg-sub">{t('intgCliTitle')}</h5>
          <div className="set-field-desc set-intg-lead">
            {ephemeral
              ? t('intgCliEphemeral')
              : cliOnPath
                ? t('intgCliReady', { v: status.cli.version, path: status.cli.location ?? '' })
                : t('intgCliNotOnPath', { v: status.cli.version })}
          </div>
          {!cliOnPath && cliFix && !ephemeral && (
            <div className="set-intg-code set-intg-cli-fix">
              <code>{cliFix}</code>
              <button className="set-btn" onClick={() => copy(cliFix, 'manual')}>
                {copied === 'manual' ? t('intgCopied') : t('intgCopy')}
              </button>
            </div>
          )}
          <div className="set-field">
            <div className="set-field-text">
              <div className="set-field-stack">
                <div className="set-field-desc">{t('intgCliLauncher')}</div>
                <div className="set-field-value set-intg-path" data-tip={status.cli.launcherDir}>
                  {status.cli.launcherDir}
                </div>
              </div>
            </div>
            <div className="set-intg-actions">
              <button className="set-btn" onClick={() => copy(status.cli.launcherDir, 'path')}>
                {copied === 'path' ? t('intgCopied') : t('intgCopyPath')}
              </button>
            </div>
          </div>
          <div className="set-field" data-testid="copy-agent-guide-row">
            <div className="set-field-text">
              <div className="set-field-label">{diagnosticsUiText(lang, 'copyAgentGuide')}</div>
            </div>
            <button
              type="button"
              className="set-btn"
              onClick={() => copy(buildCodingAgentGuide(lang), 'agent-guide')}
            >
              {copied === 'agent-guide'
                ? diagnosticsUiText(lang, 'copiedAgentGuide')
                : diagnosticsUiText(lang, 'copyAgentGuide')}
            </button>
          </div>
        </details>
      </section>
    </>
  )
}

/** Product names are shown as they are; the shared row's label is a description, so it is translated. */
function rowLabel(t: TFunc, row: AgentRow): string {
  return row.id === SHARED_AGENT_ID ? t('intgSharedAgentsLabel') : row.label
}

function stateText(t: TFunc, state: SkillInstallState, bundled: string): string {
  const v = state.installedVersion ?? ''
  switch (state.status) {
    case 'missing':
      return t('intgStateMissing')
    case 'installed':
      return t('intgStateInstalled', { v })
    case 'outdated':
      return t('intgStateOutdated', { v, next: bundled })
    case 'modified':
      return t('intgStateModified', { v })
    case 'foreign':
      return t('intgStateForeign', { v })
    case 'newer':
      return t('intgStateNewer', { v })
    case 'occupied':
      return t('intgStateOccupied')
  }
}

function compare(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return d
  }
  return 0
}
