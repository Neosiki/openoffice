import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
} from 'react'
import { createIpcTransport, type AgentTransport } from '@genoffice/agent-core'
import { localContextLimit, type AiSettings } from '@genoffice/ai-provider/browser'
import type { Lang, Params } from '@genoffice/i18n'
import type {
  ProjectChatListItem,
  ProjectDetail,
  ProjectFileEntry,
  ProjectId,
  ProjectListItem,
} from '@genoffice/project-store'
import {
  aiContextConfirmText,
  aiRunErrorText,
  aiSendGate,
  consolidateProjectMemory,
  projectAddProblem,
  projectConsolidatedText,
  projectEditorLabel,
  projectFullTime,
  projectPanelText,
  ProjectProblemLine,
  projectRelativeTime,
  undoProjectMemoryConsolidation,
  type ConsolidateProjectMemoryOptions,
  type ConsolidateProjectMemoryResult,
  type ProjectPanelStringKey,
  type ProjectProblem,
} from '@genoffice/ui'
import { settingsWith } from '../../../shared/project-ai-pick'
import { projectTabShown, projectTabsShown, useAiFeaturesOn } from '../ai-features'
import { useProjectTabText } from '../i18n/project-tab'
import { projectsText, type ProjectsStringKey } from '../i18n/strings-projects'
import { useI18n } from '../locale'
import { diskPath } from './document-path'
import { NoteLine, type Note } from './note-line'
import { useProjectAi } from './project-ai'
import { ViewHead } from './ViewHead'
import { keepDrafts, readDrafts } from './settings-drafts'
import type { ProjectSettingsSection, ShowView } from './views'
import { canDraftInstructions } from './work/may-draft'
import type { Work } from './work/use-work'
import { pickOf } from './work/project-pick'
import { WorkSettingsSection } from './work/WorkSettings'
import { usePanelText } from './work/work-text'
import './project-settings.css'

const SECTIONS: readonly ProjectSettingsSection[] = [
  'general',
  'work',
  'instructions',
  'memory',
  'files',
  'chats',
]

const SECTION_KEY: Record<
  Exclude<ProjectSettingsSection, 'general' | 'work'>,
  ProjectsStringKey
> = {
  instructions: 'tabInstructions',
  memory: 'tabMemory',
  files: 'tabFiles',
  chats: 'tabChats',
}

/** Files read per page of the file list ("more" reads the next page) */
const FILES_PAGE = 200

const IS_MAC = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)

function formatSize(bytes: number): string {
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/** The default transport: this page's AI stream, the same path the AI panel uses */
function defaultTransport(getSettings: () => AiSettings, lang: () => Lang): AgentTransport {
  return createIpcTransport<AiSettings>({
    onStream: (listener) => window.aiOffice.onAiStream(listener),
    start: (request) => window.aiOffice.aiStream(request),
    cancel: (requestId) => void window.aiOffice.aiStreamCancel(requestId),
    getSettings,
    unknownErrorText: () => projectsText(lang(), 'consolidateFailed'),
    errorText: (cause) => aiRunErrorText(lang(), cause),
    contextLimit: (settings) => localContextLimit(settings),
    confirmContext: (warning) => window.confirm(aiContextConfirmText(lang(), warning)),
  })
}

export interface ProjectSettingsProps {
  /** also shown while its folder is gone (`missing`) */
  project: ProjectListItem
  /** the documents handed to its AI, and how the person wants that done */
  work: Work
  /** the section to show; the person's own choice of one goes through `onShow` too */
  section: ProjectSettingsSection
  /** false while another view is in its place: it stays, with what was typed */
  active?: boolean
  /** what asked for that section: a new request reads the folder again */
  request?: object
  /** so many sentences were just taken into the instructions */
  added?: number | undefined
  onBack: () => void
  onShow: ShowView
  /** the settings a consolidation runs with, read fresh at the click; tests inject one */
  readSettings?: () => Promise<AiSettings>
  /** the transport a consolidation runs on; tests inject one */
  createTransport?: (getSettings: () => AiSettings, lang: () => Lang) => AgentTransport
  /** the consolidation itself; tests may inject one */
  consolidate?: (
    options: ConsolidateProjectMemoryOptions,
  ) => Promise<ConsolidateProjectMemoryResult>
}

/** Escape in a text leaves the text alone; it goes back to the documents from everywhere else */
function keepTyping(event: ReactKeyboardEvent): void {
  if (event.key !== 'Escape' || !(event.target instanceof HTMLElement)) return
  if (event.target.matches('textarea, input:not([type="checkbox"])')) event.preventDefault()
}

/** What the last consolidation showed under the memory list */
type ConsolidationView =
  | { kind: 'running' }
  | { kind: 'done'; before: number; after: number; backupName: string }
  | { kind: 'note'; note: Note; settings?: boolean; detail?: string }

/**
 * The project's own settings (decision 0088, spec 5.12): its name and folder,
 * instructions, memory, files and chats. Every action goes through the project
 * folder bridge; main decides where folders are written and asks the trust
 * question itself.
 */
export function ProjectSettings({
  project: listed,
  work,
  section: asked,
  active = true,
  request,
  added = 0,
  onBack,
  onShow,
  readSettings = () => window.aiOffice.aiGetSettings(),
  createTransport = defaultTransport,
  consolidate: runConsolidation = consolidateProjectMemory,
}: ProjectSettingsProps): ReactElement | null {
  const { lang } = useI18n()
  const tx = useProjectTabText('settings')
  const ai = useProjectAi()
  const aiOn = useAiFeaturesOn()
  const [bridge] = useState(() => window.projectFolderApi)
  const projectId = listed.id
  const px = usePanelText()
  const s = (key: ProjectsStringKey, params?: Params) => projectsText(lang, key, params)
  const p = (key: ProjectPanelStringKey, params?: Params) => projectPanelText(lang, key, params)
  const langRef = useRef(lang)
  langRef.current = lang
  const goTo = (section: ProjectSettingsSection): void => onShow({ kind: 'settings', section })

  const [detail, setDetail] = useState<ProjectDetail | null>(null)
  const [draftsRead, setDraftsRead] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  // no chats while AI is off: a request for them shows the first section
  const sections = projectTabsShown(SECTIONS, aiOn)
  const section = projectTabShown(asked, SECTIONS, aiOn)
  const [headNote, setHeadNote] = useState<Note | null>(null)
  /** a folder picked for a missing one that did not fit, and why (spec 5.1) */
  const [problem, setProblem] = useState<ProjectProblem | null>(null)
  const [nameDraft, setNameDraft] = useState('')
  const [instructionsDraft, setInstructionsDraft] = useState('')
  const [instructionsNote, setInstructionsNote] = useState<Note | null>(null)
  const [memoryEditing, setMemoryEditing] = useState<string | null>(null)
  const [memoryNote, setMemoryNote] = useState<Note | null>(null)
  /** a save found the file changed since its text was loaded: ask before writing over it */
  const [conflict, setConflict] = useState<'instructions' | 'memory' | null>(null)
  // What each draft was loaded from. A draft still equal to it follows the
  // file when the screen reads again; an edited one is kept, and its save
  // compares the file with this first (never writes over a change unasked).
  const nameDraftRef = useRef('')
  nameDraftRef.current = nameDraft
  const nameBaseRef = useRef('')
  const instructionsDraftRef = useRef('')
  instructionsDraftRef.current = instructionsDraft
  const instructionsBaseRef = useRef('')
  const memoryBaseRef = useRef('')
  const sectionRef = useRef(section)
  sectionRef.current = section
  const activeRef = useRef(active)
  activeRef.current = active
  const [consolidation, setConsolidation] = useState<ConsolidationView | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const [files, setFiles] = useState<{ list: ProjectFileEntry[]; total: number } | null>(null)
  const [filesFailed, setFilesFailed] = useState(false)
  const [ignored, setIgnored] = useState<ProjectFileEntry[] | null>(null)
  const [chats, setChats] = useState<ProjectChatListItem[] | null>(null)
  const [renaming, setRenaming] = useState<{ id: ProjectId; title: string } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<ProjectChatListItem | null>(null)
  const [listNote, setListNote] = useState<Note | null>(null)
  const tabRefs = useRef<Partial<Record<ProjectSettingsSection, HTMLButtonElement | null>>>({})

  /**
   * Reads the project again. A draft nobody edited follows the file; an
   * edited draft stays as typed. `fresh` takes the file's text for both.
   */
  const reload = async (fresh = false): Promise<ProjectDetail | null> => {
    if (!bridge) return null
    try {
      const next = await bridge.getProjectDetail({ projectId })
      setDetail(next)
      setLoadFailed(false)
      if (fresh || nameDraftRef.current === nameBaseRef.current) {
        nameBaseRef.current = next.project.name
        nameDraftRef.current = next.project.name
        setNameDraft(next.project.name)
      }
      if (fresh || instructionsDraftRef.current === instructionsBaseRef.current) {
        instructionsBaseRef.current = next.instructions
        instructionsDraftRef.current = next.instructions
        setInstructionsDraft(next.instructions)
      }
      return next
    } catch {
      setLoadFailed(true)
      return null
    }
  }
  const reloadRef = useRef(reload)
  reloadRef.current = reload

  useEffect(() => {
    void reload(true).then((next) => {
      if (!next) return
      const { instructions, memory } = readDrafts(projectId)
      if (instructions && instructions.text !== next.instructions) {
        instructionsBaseRef.current = instructions.base
        setInstructionsDraft(instructions.text)
      }
      if (memory && memory.text !== next.memory) {
        memoryBaseRef.current = memory.base
        setMemoryEditing(memory.text)
      }
      setDraftsRead(true)
    })
    return () => abortRef.current?.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one project per mount (keyed)
  }, [])

  // after every save and every reading too: both move what a draft is compared with
  useEffect(() => {
    if (!draftsRead) return
    const [instructions, memory] = [instructionsBaseRef.current, memoryBaseRef.current]
    keepDrafts(projectId, {
      ...(instructionsDraft !== instructions && {
        instructions: { base: instructions, text: instructionsDraft },
      }),
      ...(memoryEditing !== null &&
        memoryEditing !== memory && { memory: { base: memory, text: memoryEditing } }),
    })
  }, [draftsRead, projectId, instructionsDraft, memoryEditing, detail])

  // what was said about the last action is over when another view took the place
  useEffect(() => {
    if (active) return
    for (const setNote of [setHeadNote, setInstructionsNote, setMemoryNote, setListNote]) {
      setNote(null)
    }
    setProblem(null)
    setRenaming(null)
    setConfirmDelete(null)
  }, [active])

  // a new request (an AI panel's [View]) reads the folder again: what changed outside shows
  const mounted = useRef(request)
  useEffect(() => {
    // the first read is the mount's own
    if (request !== mounted.current) {
      setInstructionsNote(null)
      void reloadRef.current()
    }
    mounted.current = request
  }, [request])

  // the screen reads the folder again whenever it is shown: the window or this
  // tab comes back, or any window of the app wrote part of this project
  useEffect(() => {
    const again = () => {
      // hidden, it is read when it is asked for again
      if (activeRef.current) void reloadRef.current()
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') again()
    }
    window.addEventListener('focus', again)
    document.addEventListener('visibilitychange', onVisible)
    const offChanges = bridge?.onProjectChanged?.((event) => {
      if (event.projectId !== projectId) return
      again()
      if (event.part === 'chats' && sectionRef.current === 'chats') void loadChatsRef.current()
    })
    return () => {
      window.removeEventListener('focus', again)
      document.removeEventListener('visibilitychange', onVisible)
      offChanges?.()
    }
  }, [bridge, projectId])

  const loadFiles = async (offset: number): Promise<void> => {
    if (!bridge) return
    try {
      const scope = await bridge.openScope({ projectId })
      try {
        const page = await bridge.listFiles({ scope, offset, limit: FILES_PAGE })
        setFiles((prev) => ({
          list: offset === 0 || !prev ? page.files : [...prev.list, ...page.files],
          total: page.total,
        }))
        setFilesFailed(false)
      } finally {
        void bridge.closeScope({ scope }).catch(() => undefined)
      }
    } catch {
      setFilesFailed(true)
    }
    try {
      if (offset === 0) setIgnored(await bridge.listIgnoredFiles({ projectId }))
    } catch {
      setIgnored([])
    }
  }

  const loadChats = async (): Promise<void> => {
    if (!bridge) return
    try {
      setChats((await bridge.listChats({ projectId })).chats)
    } catch {
      setChats([])
      setListNote({ from: 'screen', key: 'loadFailed', tone: 'warning' })
    }
  }
  const loadChatsRef = useRef(loadChats)
  loadChatsRef.current = loadChats

  useEffect(() => {
    if (section === 'files') void loadFiles(0)
    if (section === 'chats') void loadChats()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read when the section is asked for
  }, [section, request])

  const line = (note: Note) => <NoteLine className="project-notice" lang={lang} note={note} />

  if (!bridge) return null
  // made anew each time the settings are shown, which gives the title the focus
  const head = <ViewHead key={String(active)} title={tx('title')} onBack={onBack} quiet={!active} />
  if (!detail) {
    return (
      <div className="project-view" hidden={!active}>
        {head}
        {loadFailed && line({ from: 'screen', key: 'loadFailed', tone: 'warning' })}
      </div>
    )
  }

  const project = detail.project
  const written = (result: { status: 'ok' } | { status: 'unwritable' }, saved?: Note) =>
    result.status === 'ok'
      ? (saved ?? null)
      : ({ from: 'screen', key: 'saveUnwritable', tone: 'warning' } as Note)

  const saveName = async () => {
    const name = nameDraft.normalize('NFC').trim()
    if (!name || name === project.name) return
    try {
      const result = await bridge.renameProject({ projectId, name })
      if (result.status === 'ok') nameBaseRef.current = nameDraftRef.current
      setHeadNote(written(result))
      await reload()
    } catch {
      setHeadNote({ from: 'screen', key: 'actionFailed', tone: 'warning' })
    }
  }

  const chooseUseTrust = async () => {
    try {
      await bridge.decideTrust({ projectId, decision: 'use' })
    } catch {
      setHeadNote({ from: 'screen', key: 'actionFailed', tone: 'warning' })
    }
    await reload()
  }

  const relocate = async () => {
    setProblem(null)
    try {
      setProblem(projectAddProblem(await bridge.relocateProject({ projectId })))
    } catch {
      setHeadNote({ from: 'screen', key: 'actionFailed', tone: 'warning' })
    }
    await reload()
  }

  const removeFromList = async () => {
    try {
      // the tab then says that its project is not in the list any more
      await bridge.removeFromList({ projectId })
    } catch {
      setHeadNote({ from: 'screen', key: 'actionFailed', tone: 'warning' })
    }
  }

  const retry = async () => {
    try {
      const result = await bridge.retryUnwritable({ projectId })
      setHeadNote(written(result))
    } catch {
      setHeadNote({ from: 'screen', key: 'actionFailed', tone: 'warning' })
    }
    await reload()
  }

  const setSwitch = async (patch: { memoryEnabled?: boolean; readAgentsFiles?: boolean }) => {
    try {
      const settings = await bridge.setSettings({ projectId, settings: patch })
      setDetail((prev) => (prev ? { ...prev, settings } : prev))
    } catch {
      setHeadNote({ from: 'screen', key: 'actionFailed', tone: 'warning' })
    }
  }

  /**
   * Reads the project again before a save: true when the file is still what
   * the draft was loaded from. Otherwise the screen asks first ([Reload] /
   * [Save anyway]) and the save waits.
   */
  const unchangedSince = async (
    part: 'instructions' | 'memory',
    base: string,
  ): Promise<boolean> => {
    const now = await bridge.getProjectDetail({ projectId })
    setDetail(now)
    if ((part === 'instructions' ? now.instructions : now.memory) === base) return true
    setConflict(part)
    return false
  }

  const saveInstructions = async (overwrite = false) => {
    const text = instructionsDraft
    try {
      if (!overwrite && !(await unchangedSince('instructions', instructionsBaseRef.current))) {
        return
      }
      setConflict(null)
      const result = await bridge.saveInstructions({ projectId, text })
      setInstructionsNote(written(result, { from: 'screen', key: 'saved' }))
      if (result.status === 'ok') {
        instructionsBaseRef.current = text
        await reload()
      }
    } catch {
      setInstructionsNote({ from: 'screen', key: 'actionFailed', tone: 'warning' })
    }
  }

  /** [Reload] after a conflict: the file's text replaces the draft */
  const reloadConflict = async () => {
    const part = conflict
    setConflict(null)
    const next = await reload(part === 'instructions')
    if (next && part === 'memory') {
      memoryBaseRef.current = next.memory
      setMemoryEditing(next.memory)
    }
  }

  const removeMemory = async (entry: string) => {
    try {
      const result = await bridge.editMemory({ projectId, change: { op: 'remove', text: entry } })
      setMemoryNote(
        result.status === 'refused' && result.reason === 'unwritable'
          ? { from: 'screen', key: 'saveUnwritable', tone: 'warning' }
          : null,
      )
    } catch {
      setMemoryNote({ from: 'screen', key: 'actionFailed', tone: 'warning' })
    }
    await reload()
  }

  const saveMemory = async (overwrite = false) => {
    if (memoryEditing === null) return
    try {
      if (!overwrite && !(await unchangedSince('memory', memoryBaseRef.current))) return
      setConflict(null)
      const result = await bridge.saveMemory({ projectId, text: memoryEditing })
      setMemoryNote(written(result, { from: 'screen', key: 'saved' }))
      if (result.status === 'ok') setMemoryEditing(null)
    } catch {
      setMemoryNote({ from: 'screen', key: 'actionFailed', tone: 'warning' })
    }
    await reload()
  }

  /** the line a save shows instead of writing over a file changed elsewhere */
  const conflictLine = (part: 'instructions' | 'memory') =>
    conflict === part && (
      <NoteLine
        className="project-notice"
        lang={lang}
        note={{ from: 'screen', key: 'changedOutside', tone: 'warning' }}
      >
        <button type="button" className="project-button" onClick={() => void reloadConflict()}>
          {s('reloadFile')}
        </button>
        <button
          type="button"
          className="project-button"
          onClick={() => void (part === 'instructions' ? saveInstructions(true) : saveMemory(true))}
        >
          {s('saveAnyway')}
        </button>
      </NoteLine>
    )

  // "[Tidy up]": one request, only on this click, through the same send gate as a chat
  const consolidate = async () => {
    if (consolidation?.kind === 'running') return
    setMemoryNote(null)
    if (ai.noticeDue) {
      ai.askNotice()
      setConsolidation({ kind: 'note', note: { from: 'screen', key: 'consolidateNotice' } })
      return
    }
    const controller = new AbortController()
    abortRef.current = controller
    setConsolidation({ kind: 'running' })
    let settings = ai.settings
    try {
      settings = await readSettings()
    } catch {
      // the settings as last read
    }
    // with the AI of this project; while nobody knows which one that is, nothing is sent
    const picked = pickOf(work)
    settings = settings && picked !== undefined ? settingsWith(settings, picked) : null
    const transport = createTransport(
      () => settings as AiSettings,
      () => langRef.current,
    )
    let result: ConsolidateProjectMemoryResult
    try {
      result = await runConsolidation({
        bridge,
        projectId,
        transport,
        gate: () => aiSendGate(settings, ai.connection.statuses),
        signal: controller.signal,
      })
    } catch (err) {
      result = { status: 'failed', error: err instanceof Error ? err.message : String(err) }
    }
    if (abortRef.current === controller) abortRef.current = null
    setConsolidation(consolidationView(result, ai.askNotice))
    await reload()
  }

  const undoConsolidation = async (backupName: string) => {
    try {
      const result = await undoProjectMemoryConsolidation(bridge, projectId, backupName)
      setConsolidation({
        kind: 'note',
        note:
          result.status === 'ok'
            ? { from: 'screen', key: 'consolidateUndone' }
            : result.status === 'unwritable'
              ? { from: 'screen', key: 'saveUnwritable', tone: 'warning' }
              : { from: 'screen', key: 'undoFailed', tone: 'warning' },
      })
    } catch {
      setConsolidation({
        kind: 'note',
        note: { from: 'screen', key: 'undoFailed', tone: 'warning' },
      })
    }
    await reload()
  }

  const hideFromAi = async (relPath: string) => {
    try {
      const result = await bridge.addIgnore({ projectId, relPath })
      setListNote(written(result))
    } catch {
      setListNote({ from: 'screen', key: 'actionFailed', tone: 'warning' })
    }
    await loadFiles(0)
  }

  const restoreToAi = async (relPath: string) => {
    try {
      const result = await bridge.removeIgnore({ projectId, relPath })
      setListNote(written(result))
    } catch {
      setListNote({ from: 'screen', key: 'actionFailed', tone: 'warning' })
    }
    await loadFiles(0)
  }

  /** Main opens it in its latest document's editor, or hands it to the AI panel of this tab */
  const openChat = async (chat: ProjectChatListItem) => {
    try {
      await bridge.openDocumentChat({ projectId, chatId: chat.id })
    } catch {
      setListNote({ from: 'screen', key: 'actionFailed', tone: 'warning' })
    }
  }

  const renameChat = async () => {
    if (!renaming) return
    const title = renaming.title.trim()
    setRenaming(null)
    if (!title) return
    try {
      const result = await bridge.renameChat({ projectId, chatId: renaming.id, title })
      setListNote(written(result))
    } catch {
      setListNote({ from: 'screen', key: 'actionFailed', tone: 'warning' })
    }
    await loadChats()
  }

  const deleteChat = async (chat: ProjectChatListItem) => {
    setConfirmDelete(null)
    try {
      const result = await bridge.deleteChat({ projectId, chatId: chat.id })
      setListNote(written(result))
    } catch {
      setListNote({ from: 'screen', key: 'actionFailed', tone: 'warning' })
    }
    await loadChats()
  }

  const onTabKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (step === 0) return
    event.preventDefault()
    const dir = document.documentElement.dir === 'rtl' ? -step : step
    const at = sections.indexOf(section) + dir + sections.length
    const next = sections[at % sections.length]!
    goTo(next)
    tabRefs.current[next]?.focus()
  }

  const trust = detail.trust
  const mayDraft = aiOn && instructionsDraft.trim() === '' && canDraftInstructions(detail)
  /** above every section while the instructions are not sent, else among the general ones */
  const trustLine = (
    <div className="settings-trust" data-trust={trust}>
      <span role="status">
        {s('trustStatus', {
          state:
            trust === 'use'
              ? s('trustUse')
              : trust === 'without'
                ? s('trustWithout')
                : s('trustUnconfirmed'),
        })}
      </span>
      {trust !== 'use' && (
        <button type="button" className="project-button" onClick={() => void chooseUseTrust()}>
          {s('trustUseButton')}
        </button>
      )}
      {trust === 'without' && <p className="settings-hint">{s('trustWithoutDesc')}</p>}
    </div>
  )
  const now = Date.now()
  const chatTitle = (chat: ProjectChatListItem) => chat.title.trim() || p('untitledChat')

  return (
    <div className="project-view" hidden={!active} onKeyDown={keepTyping}>
      {head}
      {project.missing && (
        <NoteLine
          className="project-notice"
          lang={lang}
          note={{ from: 'screen', key: 'missingNote', tone: 'warning' }}
        >
          <button type="button" className="project-button" onClick={() => void relocate()}>
            {s('relocate')}
          </button>
        </NoteLine>
      )}
      {problem && (
        <ProjectProblemLine lang={lang} problem={problem} onDismiss={() => setProblem(null)} />
      )}
      {project.unwritable && (
        <NoteLine
          className="project-notice"
          lang={lang}
          note={{ from: 'panel', key: 'unwritable', tone: 'warning' }}
        >
          <button type="button" className="project-button" onClick={() => void retry()}>
            {s('retry')}
          </button>
        </NoteLine>
      )}
      {trust !== 'use' && trustLine}
      {headNote && line(headNote)}

      <div
        className="settings-tabs"
        role="tablist"
        aria-label={s('tabsLabel')}
        onKeyDown={onTabKey}
      >
        {sections.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`settings-tab-${id}`}
            aria-selected={section === id}
            aria-controls={`settings-pane-${id}`}
            tabIndex={section === id ? 0 : -1}
            ref={(el) => {
              tabRefs.current[id] = el
            }}
            className="settings-tab"
            onClick={() => goTo(id)}
          >
            {id === 'general' ? tx('general') : id === 'work' ? px('title') : s(SECTION_KEY[id])}
          </button>
        ))}
      </div>

      <section
        className="settings-pane"
        role="tabpanel"
        id={`settings-pane-${section}`}
        aria-labelledby={`settings-tab-${section}`}
        data-section={section}
      >
        {section === 'general' && (
          <>
            <div className="settings-part">
              <label className="settings-field">
                <span>{s('projectNameLabel')}</span>
                <input
                  value={nameDraft}
                  maxLength={128}
                  onChange={(event) => setNameDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      void saveName()
                    } else if (event.key === 'Escape') {
                      setNameDraft(project.name)
                    }
                  }}
                />
              </label>
              <button
                type="button"
                className="project-button"
                disabled={!nameDraft.trim() || nameDraft.trim() === project.name}
                onClick={() => void saveName()}
              >
                {s('saveName')}
              </button>
              <p className="settings-hint">{s('renameHint')}</p>
            </div>
            <div className="settings-part">
              <h3>{tx('folder')}</h3>
              <span className="settings-path" dir="ltr">
                {project.path}
              </span>
              {!project.missing && (
                <button
                  type="button"
                  className="project-button"
                  onClick={() =>
                    void bridge.openInFileManager({ projectId }).catch(() => undefined)
                  }
                >
                  {IS_MAC ? s('openInFinder') : s('openInExplorer')}
                </button>
              )}
              {project.syncFolder && <p className="settings-hint">{p('syncFolder')}</p>}
            </div>
            <div className="settings-part">
              <h3>{tx('switches')}</h3>
              {trust === 'use' && trustLine}
              <label className="settings-switch">
                <input
                  type="checkbox"
                  checked={detail.settings.memoryEnabled}
                  onChange={(event) => void setSwitch({ memoryEnabled: event.target.checked })}
                />
                <span>{s('memoryEnabled')}</span>
              </label>
              <p className="settings-hint">{s('memoryEnabledDesc')}</p>
              {(detail.agents !== null || detail.claude !== null) && (
                <label className="settings-switch">
                  <input
                    type="checkbox"
                    checked={detail.settings.readAgentsFiles}
                    onChange={(event) => void setSwitch({ readAgentsFiles: event.target.checked })}
                  />
                  <span>{s('readAgentsFiles')}</span>
                </label>
              )}
            </div>
            <div className="settings-part">
              <h3>{tx('list')}</h3>
              <button
                type="button"
                className="project-button"
                onClick={() => void removeFromList()}
              >
                {p('removeFromList')}
              </button>
              <p className="settings-hint">{p('removeFromListTitle')}</p>
            </div>
          </>
        )}

        {section === 'work' && <WorkSettingsSection work={work} />}

        {section === 'instructions' && (
          <>
            {added > 0 && !instructionsNote && (
              <p className="project-notice" role="status">
                {px('rulesAdded', { count: added })}
              </p>
            )}
            <p className="settings-lead">{s('instructionsDesc')}</p>
            {trust === 'without' && <p className="settings-hint">{s('withoutNotSent')}</p>}
            <textarea
              className="settings-text"
              aria-label={s('tabInstructions')}
              value={instructionsDraft}
              placeholder={s('instructionsPlaceholder')}
              onChange={(event) => {
                setInstructionsDraft(event.target.value)
                setInstructionsNote(null)
              }}
            />
            {conflictLine('instructions')}
            <div className="settings-buttons">
              <button
                type="button"
                className="project-button is-primary"
                disabled={instructionsDraft === detail.instructions}
                onClick={() => void saveInstructions()}
              >
                {s('save')}
              </button>
              {instructionsDraft !== detail.instructions && (
                <button
                  type="button"
                  className="project-button"
                  onClick={() => {
                    setConflict(null)
                    setInstructionsNote(null)
                    instructionsBaseRef.current = detail.instructions
                    setInstructionsDraft(detail.instructions)
                  }}
                >
                  {s('cancel')}
                </button>
              )}
              {mayDraft && (
                <button
                  type="button"
                  className="project-button"
                  onClick={() => onShow({ kind: 'draft' })}
                >
                  {px('draftOffer')}
                </button>
              )}
            </div>
            {instructionsNote && (
              <NoteLine className="project-notice" lang={lang} note={instructionsNote} />
            )}
            {detail.settings.readAgentsFiles &&
              (detail.agents !== null || detail.claude !== null) && (
                <div className="settings-also">
                  <h3>{s('alsoRead')}</h3>
                  {detail.agents !== null && (
                    <figure className="settings-file-text">
                      <figcaption>AGENTS.md</figcaption>
                      <pre>{detail.agents}</pre>
                    </figure>
                  )}
                  {detail.claude !== null && (
                    <figure className="settings-file-text">
                      <figcaption>CLAUDE.md</figcaption>
                      <pre>{detail.claude}</pre>
                    </figure>
                  )}
                </div>
              )}
          </>
        )}

        {section === 'memory' && (
          <>
            <p className="settings-lead">{s('memoryDesc')}</p>
            {trust === 'without' && <p className="settings-hint">{s('withoutNotSent')}</p>}
            <p className="settings-length">
              {s('memoryLength', {
                count: detail.memoryEntries.length,
                chars: detail.memoryChars,
              })}
            </p>
            {detail.memoryConflictCopies.length > 0 && (
              <NoteLine
                className="project-notice"
                lang={lang}
                note={{
                  from: 'screen',
                  key: 'memoryConflict',
                  params: { names: detail.memoryConflictCopies.join(', ') },
                  tone: 'warning',
                }}
              />
            )}
            {memoryEditing === null ? (
              <>
                {detail.memoryEntries.length === 0 ? (
                  <p className="settings-lead">{s('memoryEmpty')}</p>
                ) : (
                  <ul className="settings-list settings-memory-list">
                    {detail.memoryEntries.map((entry, index) => (
                      <li key={`${index}:${entry}`} className="settings-row">
                        <span className="settings-memory-text">{entry}</span>
                        <div className="settings-row-actions">
                          <button
                            type="button"
                            className="project-button"
                            aria-label={s('removeMemoryAria', { text: entry })}
                            onClick={() => void removeMemory(entry)}
                          >
                            {p('removeMemory')}
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="settings-buttons">
                  <button
                    type="button"
                    className="project-button"
                    onClick={() => {
                      setMemoryNote(null)
                      setConflict(null)
                      memoryBaseRef.current = detail.memory
                      setMemoryEditing(detail.memory)
                    }}
                  >
                    {s('memoryEditAll')}
                  </button>
                  {aiOn && (
                    <button
                      type="button"
                      className="project-button"
                      disabled={
                        consolidation?.kind === 'running' || detail.memoryEntries.length === 0
                      }
                      onClick={() => void consolidate()}
                    >
                      {p('consolidate')}
                    </button>
                  )}
                </div>
              </>
            ) : (
              <>
                <textarea
                  className="settings-text"
                  aria-label={s('memoryEditLabel')}
                  autoFocus
                  value={memoryEditing}
                  onChange={(event) => setMemoryEditing(event.target.value)}
                />
                {conflictLine('memory')}
                <div className="settings-buttons">
                  <button
                    type="button"
                    className="project-button is-primary"
                    onClick={() => void saveMemory()}
                  >
                    {s('save')}
                  </button>
                  <button
                    type="button"
                    className="project-button"
                    onClick={() => {
                      setConflict(null)
                      setMemoryEditing(null)
                    }}
                  >
                    {s('cancel')}
                  </button>
                </div>
              </>
            )}
            {memoryNote && <NoteLine className="project-notice" lang={lang} note={memoryNote} />}
            {consolidation?.kind === 'running' && (
              <p className="project-notice" role="status">
                <span>{s('consolidating')}</span>
                <button
                  type="button"
                  className="project-button"
                  onClick={() => abortRef.current?.abort()}
                >
                  {s('stop')}
                </button>
              </p>
            )}
            {consolidation?.kind === 'done' && (
              <p className="project-notice" role="status">
                <span>
                  {projectConsolidatedText(lang, consolidation.before, consolidation.after)}
                </span>
                <button
                  type="button"
                  className="project-button"
                  onClick={() => void undoConsolidation(consolidation.backupName)}
                >
                  {p('undo')}
                </button>
              </p>
            )}
            {consolidation?.kind === 'note' && (
              <NoteLine className="project-notice" lang={lang} note={consolidation.note}>
                {consolidation.detail && (
                  <span className="project-faint">{consolidation.detail}</span>
                )}
                {consolidation.settings && (
                  <button type="button" className="project-button" onClick={ai.openSettings}>
                    {s('openAiSettings')}
                  </button>
                )}
              </NoteLine>
            )}
          </>
        )}

        {section === 'files' && (
          <>
            <p className="settings-lead">{s('filesDesc')}</p>
            {listNote && <NoteLine className="project-notice" lang={lang} note={listNote} />}
            {filesFailed && (
              <NoteLine
                className="project-notice"
                lang={lang}
                note={{ from: 'screen', key: 'filesLoadFailed', tone: 'warning' }}
              />
            )}
            {files && <p className="settings-length">{s('filesCount', { count: files.total })}</p>}
            {files && files.list.length === 0 && !filesFailed && (
              <p className="settings-lead">{s('filesEmpty')}</p>
            )}
            {files && files.list.length > 0 && (
              <ul className="settings-list settings-file-list">
                {files.list.map((file) => (
                  <li key={file.relPath} className="settings-row" data-rel-path={file.relPath}>
                    <button
                      type="button"
                      className="settings-file-name settings-file-open"
                      title={file.relPath}
                      aria-label={s('openFileAria', { name: file.relPath })}
                      onClick={() =>
                        void window.aiOffice.openPath(diskPath(project.path, file.relPath))
                      }
                    >
                      {file.relPath}
                    </button>
                    <span className="settings-file-meta">
                      {file.ext ? file.ext.toUpperCase() : s('noExt')}
                    </span>
                    <span className="settings-file-meta">{formatSize(file.sizeBytes)}</span>
                    {file.cloudOnly && (
                      <span className="settings-mark" title={s('notOnPcTitle')}>
                        {s('notOnPc')}
                      </span>
                    )}
                    <div className="settings-row-actions">
                      <button
                        type="button"
                        className="project-button"
                        aria-label={s('hideFromAiAria', { name: file.relPath })}
                        onClick={() => void hideFromAi(file.relPath)}
                      >
                        {s('hideFromAi')}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {files && files.list.length < files.total && (
              <div className="settings-buttons">
                <button
                  type="button"
                  className="project-button"
                  onClick={() => void loadFiles(files.list.length)}
                >
                  {s('loadMore')}
                </button>
              </div>
            )}
            <h3>{s('ignoredTitle')}</h3>
            <p className="settings-hint">{s('ignoredDesc')}</p>
            {ignored && ignored.length === 0 && (
              <p className="settings-lead">{s('ignoredEmpty')}</p>
            )}
            {ignored && ignored.length > 0 && (
              <ul className="settings-list settings-ignored-list">
                {ignored.map((file) => (
                  <li key={file.relPath} className="settings-row" data-rel-path={file.relPath}>
                    <span className="settings-file-name" title={file.relPath}>
                      {file.relPath}
                    </span>
                    <span className="settings-file-meta">
                      {file.ext ? file.ext.toUpperCase() : s('noExt')}
                    </span>
                    <span className="settings-file-meta">{formatSize(file.sizeBytes)}</span>
                    {file.cloudOnly && (
                      <span className="settings-mark" title={s('notOnPcTitle')}>
                        {s('notOnPc')}
                      </span>
                    )}
                    <div className="settings-row-actions">
                      <button
                        type="button"
                        className="project-button"
                        aria-label={s('restoreAria', { name: file.relPath })}
                        onClick={() => void restoreToAi(file.relPath)}
                      >
                        {p('undo')}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {section === 'chats' && (
          <>
            <p className="settings-lead">{s('chatsDesc')}</p>
            {listNote && <NoteLine className="project-notice" lang={lang} note={listNote} />}
            {chats && chats.length === 0 && <p className="settings-lead">{p('noChats')}</p>}
            {chats && chats.length > 0 && (
              <ul className="settings-list settings-chat-list">
                {chats.map((chat) => (
                  <li key={chat.id} className="settings-row" data-chat-id={chat.id}>
                    {renaming?.id === chat.id ? (
                      <input
                        className="settings-inline-input"
                        aria-label={p('renameInputAria')}
                        autoFocus
                        value={renaming.title}
                        onChange={(event) =>
                          setRenaming({ id: chat.id, title: event.target.value })
                        }
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault()
                            void renameChat()
                          } else if (event.key === 'Escape') {
                            event.preventDefault()
                            setRenaming(null)
                          }
                        }}
                        onBlur={() => void renameChat()}
                      />
                    ) : (
                      <button
                        type="button"
                        className="settings-row-main"
                        onClick={() => void openChat(chat)}
                      >
                        <span className="settings-row-name">{chatTitle(chat)}</span>
                        <span
                          className="settings-file-meta"
                          title={projectFullTime(chat.updatedAt, lang)}
                        >
                          {projectRelativeTime(chat.updatedAt, now, lang)}
                        </span>
                        <span
                          className="settings-file-meta"
                          title={p('lastEditorTitle', {
                            editor: projectEditorLabel(lang, chat.lastEditor),
                          })}
                        >
                          {projectEditorLabel(lang, chat.lastEditor)}
                        </span>
                        {chat.foreign && (
                          <span className="settings-mark" title={p('otherPcTitle')}>
                            {p('otherPc')}
                          </span>
                        )}
                      </button>
                    )}
                    <div className="settings-row-actions">
                      <button
                        type="button"
                        className="project-button"
                        aria-label={`${p('renameChat')}: ${chatTitle(chat)}`}
                        onClick={() => setRenaming({ id: chat.id, title: chat.title })}
                      >
                        {p('renameChat')}
                      </button>
                      <button
                        type="button"
                        className="project-button"
                        title={p('deleteChatTitle')}
                        aria-label={`${p('deleteChat')}: ${chatTitle(chat)}`}
                        onClick={() => setConfirmDelete(chat)}
                      >
                        {p('deleteChat')}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      {confirmDelete && (
        <div className="modal-overlay" onClick={() => setConfirmDelete(null)}>
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label={p('deleteChat')}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return
              // the dialog goes, not the settings below it
              event.preventDefault()
              setConfirmDelete(null)
            }}
          >
            <p>{p('deleteConfirm', { title: chatTitle(confirmDelete) })}</p>
            <div className="modal-buttons">
              <button
                type="button"
                className="btn btn-secondary"
                autoFocus
                onClick={() => setConfirmDelete(null)}
              >
                {s('cancel')}
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => void deleteChat(confirmDelete)}
              >
                {p('deleteChat')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/** What a consolidation result shows under the memory list */
function consolidationView(
  result: ConsolidateProjectMemoryResult,
  onNoticeNeeded: () => void,
): ConsolidationView {
  const note = (key: ProjectsStringKey, tone?: 'warning'): Note =>
    tone ? { from: 'screen', key, tone } : { from: 'screen', key }
  switch (result.status) {
    case 'ok':
      return {
        kind: 'done',
        before: result.before,
        after: result.after,
        backupName: result.backupName,
      }
    case 'not-ready':
      if (result.gate.kind === 'connect') {
        return { kind: 'note', note: note('consolidateConnect', 'warning'), settings: true }
      }
      if (result.gate.kind === 'notice') {
        onNoticeNeeded()
        return { kind: 'note', note: note('consolidateNotice') }
      }
      return { kind: 'note', note: note('consolidateChecking') }
    case 'nothing':
      return { kind: 'note', note: note('consolidateNothing') }
    case 'without':
      return { kind: 'note', note: note('consolidateWithout') }
    case 'stopped':
      return { kind: 'note', note: note('consolidateStopped') }
    case 'unwritable':
      return { kind: 'note', note: { from: 'panel', key: 'unwritable', tone: 'warning' } }
    case 'unavailable':
    case 'failed':
      return {
        kind: 'note',
        note: note('consolidateFailed', 'warning'),
        ...(result.status === 'failed' && result.error ? { detail: result.error } : {}),
      }
  }
}
