import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  AgentLoop,
  USE_SKILL_TOOL,
  USER_SKILL_TOOL_NAMES,
  composeWithGuards,
  createDocumentSkill,
  createIpcTransport,
  createKnowledgeBaseSkill,
  type AgentToolCall,
  type AgentTransport,
  type CreateDocumentFormat,
  type KbFileInfo,
  type ToolExecution,
  windowMcpState,
  windowMcpUsableServers,
  answerMark,
} from '@genoffice/agent-core'
import {
  AiAssistantBody,
  AiBlockedNotice,
  AiComposer,
  AiConnectPrompt,
  AiFirstConnectionNotice,
  AiNextSteps,
  AiPanelHeader,
  AiQuestionCard,
  AiQuestionReceipt,
  isQuestionToolActivity,
  AiToolsUnsupportedNotice,
  AiReplyProgress,
  AiUsageChip,
  useAiInlineQuestions,
  addTokenUsage,
  aiContextConfirmText,
  aiRunErrorText,
  aiSendGate,
  aiSubscriptionText,
  consolidateProjectMemory,
  createFileNav,
  McpPermissionCard,
  McpServerButton,
  useMcpWindow,
  NO_SKILL_USE,
  ProjectChatMenu,
  ProjectMemoryConsolidatedLine,
  ProjectMemoryEventLine,
  memoryLineGone,
  memoryRemoveOutcome,
  type ProjectMemoryRemoveOutcome,
  ProjectNoticeLine,
  ProjectNoticeList,
  ProjectToolSummaryLine,
  SentSkillChips,
  panelProjectSkill,
  panelUserSkills,
  undoProjectMemoryConsolidation,
  useComposerSkills,
  useProjectChat,
  useSkillProposals,
  useSkillTemplates,
  type AiTokenUsageView,
  type ProjectChatEntry,
  type ProjectChatOpened,
  type ProjectMemoryLine,
  type SkillChipRef,
  type SkillUse,
} from '@genoffice/ui'
import type {
  ProjectEditor,
  ProjectId,
  ProjectListItem,
  ProjectNotice,
  ProjectScreenSection,
  ToolActivity,
} from '@genoffice/project-store'
import type { WorkAi } from '@genoffice/project-store/work-api'
import type { AiSettings } from '@genoffice/ai-provider'
import {
  AI_SUBSCRIPTION_PROVIDERS,
  isSubscriptionProvider,
  localContextLimit,
  localModelCapabilities,
  selectAiProvider,
  type AiProviderId,
} from '@genoffice/ai-provider/browser'
import {
  askBlockedRunOf,
  askHeldStep,
  askSendGate,
  withContinuedProvider,
  type AskBlockedRun,
} from './kb-ask-connection'
import {
  appLineOf,
  askScopeFailure,
  isProjectTool,
  lastSaid,
  openAskScope,
  projectToolNote,
  startedToolNote,
  storedProposals,
  storedRules,
  storedToolNotes,
  toolRecordOf,
  withRemote,
  type AppLine,
  type AskToolLabels,
  type ToolNote,
} from './kb-ask-project'
import { kbAskProjectText } from './kb-ask-project-strings'
import { projectTabText } from './i18n/project-tab'
import type { ProjectAi } from './project/project-ai'
import { SharedProposalCard } from './project/SharedProposalCard'
import type { ShowView } from './project/views'
import { lineText } from './project/work/line-text'
import { continueProjectWith, workToolsOf } from './project/work/panel-run'
import { DraftOffer, OwnAiLine } from './project/work/PanelParts'
import { ProposedRule } from './project/work/RuleCard'
import type { Work } from './project/work/use-work'
import { WorkLine } from './project/work/WorkLine'
import { settingsWith } from '../../shared/project-ai-pick'
import { useI18n } from './locale'
import { CODEX_MAY_KEEP_HISTORY, changeAiSettings } from './settings-ai'
import type { SubscriptionConnection } from './subscription-client'
import { aiConnectHint } from './subscription-status'
import sendEnterOn from './assets/send-enter-on.png'
import sendEnterOff from './assets/send-enter-off.png'
import sendStop from './assets/send-stop.png'

/**
 * The question panel of the shell, in two places.
 *
 * On home it asks the reader's starred files, all or one group, without opening
 * a document. The conversation lives in memory only; it does not survive a
 * restart. An empty corpus gets an onboarding hero instead of a bare hint: the
 * only useful move there is going to Recents and starring files, so the panel
 * says so and offers the jump as a button.
 *
 * In a project's own tab (`project`) it belongs to that project: the chats are
 * kept in its folder through the shared project chat hook, the head has the
 * [chat ▾] menu, and a run reads the project folder plus the starred scope
 * chosen under the head (spec 5.5).
 *
 * The loop, streaming and rendering reuse what every editor's AI panel uses
 * (AgentLoop + createIpcTransport + Markdown with a filenav nav), so answers
 * cite the folder and file they came from and clicking a citation opens that
 * file in the app that owns it.
 */

/** the editor id a project's tab records its chats under: older versions of the app know it */
const HOME_EDITOR: ProjectEditor = 'home'

interface AskMessage {
  role: 'user' | 'assistant'
  text: string
  toolNotes: ToolNote[]
  streaming?: boolean
  isError?: boolean
  /** tokens the provider billed for this answer, summed across its turns (absent when unreported) */
  usage?: AiTokenUsageView
  /** the "save as" buttons' outcome for this answer */
  saved?: { path: string; name: string } | { error: string } | 'saving'
  /** the run stopped because its connection cannot go on: shown as the blocked notice */
  blocked?: AskBlockedRun
  /** the reason as the transport worded it, for a kind the notice has no text of its own for */
  blockedReason?: string
  /** skill chips a question carried */
  skills?: SkillChipRef[]
  /** skill cards the model proposed in this answer (keys of useSkillProposals) */
  skillProposals?: string[]
  /** "remembered / changed / removed" lines of a project chat (spec 5.6) */
  memory?: ProjectMemoryLine[]
  /** the numbers of the shared content changes the model proposed: a card each */
  proposals?: string[]
  /** rules for the instructions the model proposed: a card each */
  rules?: string[]
  /** the app wrote this about documents handed over: a quiet line and no answer */
  line?: AppLine
  /** tools another editor ran for this message: one summary line, never expanded (spec 5.3.2) */
  otherTools?: { editor: ProjectEditor; fileRef?: string; count: number }
  /** read back from a saved chat: its question cards are read-only */
  restored?: boolean
  /** the question card calls of a saved answer, drawn as read-only cards */
  questions?: ToolActivity[]
}

/** a question card call keeps its input and output up to the store's own cut (question card spec 5.1) */
const QUESTION_TOOL_FIELD_MAX_CHARS = 16_000

/** a tool call's input as the chat keeps it (undefined when it cannot be written out) */
function toolInputText(input: unknown): string | undefined {
  if (input === undefined || input === null) return undefined
  try {
    const text = typeof input === 'string' ? input : JSON.stringify(input)
    return text ? text.slice(0, QUESTION_TOOL_FIELD_MAX_CHARS) : undefined
  } catch {
    return undefined
  }
}

/**
 * One tool record of a run as the project chat keeps it: a question card call
 * also keeps its input and output, so the chat opened again draws its card;
 * every other tool is kept as `toolRecordOf` says.
 */
function askToolRecordOf(call: AgentToolCall, execution: ToolExecution): ToolActivity {
  const record = toolRecordOf(call, execution)
  if (!isQuestionToolActivity(call)) return record
  const input = toolInputText(call.input)
  return {
    ...record,
    ...(input !== undefined ? { input } : {}),
    ...(execution.output
      ? { output: execution.output.slice(0, QUESTION_TOOL_FIELD_MAX_CHARS) }
      : {}),
  }
}

/** a person-triggered memory consolidation that went through ("N → M [undo]") */
interface ConsolidatedMemory {
  projectId: ProjectId
  before: number
  after: number
  backupName: string
}

/** The project a panel in a project's own tab belongs to */
export interface AskedProject {
  item: ProjectListItem
  /** "[View]" on a notice: a section of the settings, or the documents without one */
  onView: (section?: ProjectScreenSection) => void
  /** the first-connection notice was read; here it stands in the panel, as in the editors */
  onNoticeAcknowledge: () => void
  /** proposed values were taken over: these shared items had another one before */
  onTaken: (shared: string[]) => void
  /** the documents handed to its AI, and the settings of that */
  work: Work
  /** the app's own AI settings; `aiSettings` of the panel has the AI of the project in them */
  appSettings: AiSettings | null
  /** the AI the project has for its conversation; null: the app's choice */
  talkAi: WorkAi | null
  /** the settings the documents are written with, when the project has another AI for that */
  writeSettings: AiSettings | null
  /** something in the middle of the tab waits for an AI to be connected */
  connectAsked: ProjectAi['connectAsked']
  onShow: ShowView
  /** the project has no instructions, and a draft of them can be made */
  offersDraft: boolean
  /** the buttons at the end of the head */
  headActions: ReactNode
}

export function KbAskPanel({
  onOpenPath,
  onGoToRecents,
  connection,
  aiSettings,
  noticeDue,
  onOpenAiSettings,
  project = null,
}: {
  onOpenPath: (path: string) => void
  onGoToRecents?: () => void
  /** the live subscription connection: the connect prompt shows it and acts on it */
  connection: SubscriptionConnection
  /** the AI settings as last read; null until they are */
  aiSettings: AiSettings | null
  /** the first-connection notice is up over this panel and not acknowledged yet */
  noticeDue: boolean
  /** open Settings on its AI section, where a connection is made */
  onOpenAiSettings: () => void
  /** in a project's own tab: its project; home has none */
  project?: AskedProject | null
}): React.JSX.Element {
  const { t, lang } = useI18n()
  const [messages, setMessages] = useState<AskMessage[]>([])
  const [draft, setDraft] = useState('')
  const inlineQuestions = useAiInlineQuestions()
  const [busy, setBusy] = useState(false)
  const [corpusCount, setCorpusCount] = useState<number | null>(null)
  const corpusRef = useRef<KbFileInfo[]>([])
  /** the app's settings, as every request reads them */
  const settingsRef = useRef<AiSettings | null>(null)
  /** the AI the running request goes to; another one picked meanwhile is for the next question */
  const runPickRef = useRef<WorkAi | null>(null)
  const runSettings = (): AiSettings | null =>
    settingsRef.current && settingsWith(settingsRef.current, runPickRef.current)
  /** the question the run answers, in the person's own words */
  const runSaidRef = useRef('')
  /** what the app itself was set to then */
  const runAppProviderRef = useRef<AiSettings['provider'] | undefined>(undefined)
  const loopRef = useRef<AgentLoop<unknown> | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  /** bumped by Stop: an ask still refreshing the corpus must not start its run */
  const askSeqRef = useRef(0)
  /** tokens billed so far in the in-flight answer (summed across turns) */
  const runUsageRef = useRef<AiTokenUsageView | undefined>(undefined)
  /** tokens billed across the panel's session (the composer chip) */
  const [sessionUsage, setSessionUsage] = useState<AiTokenUsageView | undefined>(undefined)
  /** a send was refused for want of a connection: the connect prompt stays until one can run */
  const [connectFor, setConnectFor] = useState<'talk' | 'write' | null>(null)
  /** a question sent while the connection was still being checked: it waits for the answer */
  const heldRef = useRef<string | null>(null)
  /** this window's MCP servers (user MCP spec 7.5); the chips name the ones not usable now */
  const mcpWindow = useMcpWindow()
  /** the skills called with `/` or `$` in the composer, and the text a question gets for them */
  const skills = useComposerSkills({
    lang,
    usableMcpServers: mcpWindow.state?.usableServers(),
    // a chip whose skill has a template opens its copy in a new tab (spec 9.7)
    onTemplateSkill: (request) => skillTemplatesRef.current.onTemplateSkill(request),
  })
  /** the skill cards `propose_skill` shows; nothing is written before their Save. The
   *  home panel has no document, so a card never offers a template here */
  const skillCards = useSkillProposals({ lang })
  const skillCardsRef = useRef(skillCards)
  skillCardsRef.current = skillCards
  /**
   * The template flow without a document (spec 5.7, 9.7): a template skill
   * runs in a new tab of its editor, and one the model used offers its new
   * document. Nothing is ever handed to this panel.
   */
  const skillTemplates = useSkillTemplates({ lang, editor: null, setComposer: setDraft })
  const skillTemplatesRef = useRef(skillTemplates)
  skillTemplatesRef.current = skillTemplates
  /** the skills of the held question, and of the last question asked (continue with ...) */
  const heldSkillUseRef = useRef<SkillUse>(NO_SKILL_USE)
  const lastSkillUseRef = useRef<SkillUse>(NO_SKILL_USE)
  /** structured cause of the failure the loop is about to report through onError */
  const streamErrorRef = useRef<AskBlockedRun | null>(null)
  const langRef = useRef(lang)
  langRef.current = lang
  const connectionRef = useRef(connection)
  connectionRef.current = connection
  /** starred groups that have files, as last read: the "All / <group>" choice */
  const [groups, setGroups] = useState<string[]>([])
  /** the group asks are narrowed to (null = All). Starts at All whenever the
   *  panel opens and is stored nowhere: the choice is not remembered (spec 8.8) */
  const [scopeGroup, setScopeGroup] = useState<string | null>(null)
  /** starred files in the chosen group, for the headbar (null until known) */
  const [scopeCount, setScopeCount] = useState<number | null>(null)
  /** the scope main minted for the latest narrowed run: the knowledge tools carry it on
   *  every call, and main keeps it to its group. It stays set (closed in main, so
   *  refused) after the run, so a late call of that run is never read as unscoped */
  const runScopeRef = useRef<string | undefined>(undefined)
  /** that scope while main still holds it open */
  const openScopeRef = useRef<string | undefined>(undefined)
  const aiSettingsRef = useRef(aiSettings)
  aiSettingsRef.current = aiSettings
  /** the chat transport, for the person-triggered memory consolidation */
  const transportRef = useRef<AgentTransport | null>(null)
  /** a run's question and answer are the last two messages and the answer is on its way */
  const runActiveRef = useRef(false)
  /** the answer text and tool records of the run in flight, for the project chat */
  const runTextRef = useRef('')
  const runToolsRef = useRef<ToolActivity[]>([])
  const projectRef = useRef(project)
  projectRef.current = project
  const projectId: ProjectId | null = project?.item.id ?? null
  /** what the last send of the project brought up (changed, long, cut, sync folder) */
  const [projectNotices, setProjectNotices] = useState<ProjectNotice[]>([])
  /** a write into the project failed outside the chat records (consolidation, a send's context) */
  const [unwritableNotice, setUnwritableNotice] = useState(false)
  const [consolidated, setConsolidated] = useState<ConsolidatedMemory | null>(null)
  const [consolidating, setConsolidating] = useState(false)
  const [actFailed, setActFailed] = useState(false)
  const toolLabels = (): AskToolLabels => ({
    search: t('askToolSearch'),
    read: t('askToolRead'),
    create: t('askToolCreate'),
  })

  const askMessageOf = (entry: ProjectChatEntry): AskMessage => {
    const line = appLineOf(entry)
    return line ? { role: 'assistant', text: '', toolNotes: [], line } : saidMessageOf(entry)
  }
  const saidMessageOf = (entry: ProjectChatEntry): AskMessage => ({
    role: entry.role,
    text: entry.text,
    toolNotes:
      entry.role === 'assistant'
        ? storedToolNotes(
            entry.tools?.filter((tool) => !isQuestionToolActivity(tool)),
            toolLabels(),
          )
        : [],
    restored: true,
    ...(entry.role === 'assistant' && entry.tools?.some(isQuestionToolActivity)
      ? { questions: entry.tools.filter(isQuestionToolActivity) }
      : {}),
    ...(entry.skills && entry.skills.length > 0 ? { skills: entry.skills } : {}),
    ...(entry.memory.length > 0 ? { memory: entry.memory } : {}),
    proposals: storedProposals(entry.tools),
    rules: storedRules(entry.tools),
    ...(entry.otherEditorTools ? { otherTools: entry.otherEditorTools } : {}),
  })

  /** what was read before is in no request from here on: main may forget it was from Drive */
  const beginConversation = (): void => {
    if (typeof window.aiOffice?.kbNewConversation !== 'function') return
    void window.aiOffice.kbNewConversation().catch(() => undefined)
  }

  /** a run in flight belongs to the chat on screen: leaving that chat stops it */
  const abandonRun = (): void => {
    if (!busy && !runActiveRef.current) return
    runActiveRef.current = false
    askSeqRef.current++
    loopRef.current?.cancel()
    endRunScope()
    void projectChatRef.current.finishSend()
    setBusy(false)
  }

  /** the project chat hook opened a chat of the project (home never has one) */
  const showOpenedChat = (opened: ProjectChatOpened): void => {
    if (opened.kind === 'document') return
    const loop = loopRef.current
    setProjectNotices([])
    setUnwritableNotice(false)
    setConsolidated(null)
    setActFailed(false)
    abandonRun()
    // question cards belong to their chat: an open one answers skip, the shown chat's go
    inlineQuestions.resetConversation()
    setNewLine(null)
    setMessages(opened.entries.map(askMessageOf))
    loop?.reset()
    // another chat shows: no MCP choices of the one before (user MCP spec 7.6)
    windowMcpState()?.newConversation()
    loop?.restore(opened.model)
    if (opened.kind === 'project' && opened.isNew) beginConversation()
  }

  /** the newest line of the app that came while the chat was open, for a screen reader */
  const [newLine, setNewLine] = useState<AppLine | null>(null)
  /** another window, or the app, recorded a message in the open chat: shown now */
  const showRemoteMessage = (entry: ProjectChatEntry): void => {
    const message = askMessageOf(entry)
    setMessages((prev) => withRemote(prev, message, runActiveRef.current))
    if (message.line) setNewLine(message.line)
  }

  const projectChat = useProjectChat({
    editor: HOME_EDITOR,
    loop: () => loopRef.current,
    onOpen: showOpenedChat,
    onRemoteMessage: showRemoteMessage,
  })
  const projectChatRef = useRef(projectChat)
  projectChatRef.current = projectChat
  /** until the project's chat is open a question would go out without it: it waits */
  const chatReady = project === null || projectChat.ready
  /** the provider a question would run on right now (null until the settings are read) */
  const providerChoice = aiSettings ? selectAiProvider(aiSettings, connection.statuses) : null
  const aiConnected = providerChoice?.connected === true
  // documents may be written with another AI, and then that one is offered for connecting
  const writeChoice = project?.writeSettings
    ? selectAiProvider(project.writeSettings, connection.statuses)
    : providerChoice
  const promptChoice = connectFor === 'write' ? writeChoice : connectFor && providerChoice
  const connectPromptOpen = !!promptChoice && !promptChoice.connected
  // why the selected AI cannot run right now; null when it can
  const connectHint = aiConnectHint(aiSettings, connection.statuses)
  // once a provider can run again the connect prompt has done its job
  useEffect(() => {
    if (aiConnected) setConnectFor((asked) => (asked === 'talk' ? null : asked))
  }, [aiConnected])
  const writeConnected = writeChoice?.connected === true
  useEffect(() => {
    if (writeConnected) setConnectFor((asked) => (asked === 'write' ? null : asked))
  }, [writeConnected])
  const asked = project?.connectAsked
  useEffect(() => {
    if (asked && asked.count > 0) setConnectFor(asked.ai)
  }, [asked])

  const refreshSettings = (): void => {
    void window.aiOffice
      .aiGetSettings()
      .then((settings) => {
        settingsRef.current = settings
      })
      .catch(() => undefined)
  }

  const refreshGroups = (): void => {
    if (typeof window.aiOffice?.starredGroups !== 'function') return
    void window.aiOffice
      .starredGroups()
      .then(setGroups)
      .catch(() => undefined)
  }

  /** the narrowed run is over: main drops its scope */
  const endRunScope = (): void => {
    const scope = openScopeRef.current
    openScopeRef.current = undefined
    if (scope !== undefined) void window.aiOffice.kbCloseScope(scope).catch(() => undefined)
  }

  const chooseScope = (group: string | null): void => {
    if (busy) return
    setScopeGroup(group)
    setScopeCount(null)
    if (group === null || typeof window.aiOffice?.starred !== 'function') return
    void window.aiOffice
      .starred({ group, limit: 0 })
      .then((page) => setScopeCount(page.totalAll))
      .catch(() => undefined)
  }

  useEffect(() => {
    // home's conversation lives as long as this panel
    if (!projectRef.current) beginConversation()
    refreshGroups()
    // one corpus snapshot per mount; sends refresh it again (see ask()).
    // A bridge without the kb channel (defensive: the shell always exposes
    // it) leaves the corpus empty, which keeps the panel on its guidance.
    if (typeof window.aiOffice?.kbList !== 'function') {
      setCorpusCount(0)
      return
    }
    void window.aiOffice
      .kbList()
      .then((files) => {
        corpusRef.current = files
        setCorpusCount(files.length)
      })
      .catch(() => setCorpusCount(0))
    refreshSettings()
    const docSkill = createDocumentSkill({
      create: (request) => window.aiOffice.kbCreateDocument(request),
    })
    const transport = createIpcTransport<AiSettings>({
      onStream: (listener) => window.aiOffice.onAiStream(listener),
      start: (request) => window.aiOffice.aiStream(request),
      cancel: (requestId) => void window.aiOffice.aiStreamCancel(requestId),
      getSettings: () => runSettings() as AiSettings,
      unknownErrorText: () => t('askUnknownError'),
      // the subscription causes are worded once for every AI surface of the suite
      errorText: (cause) => aiRunErrorText(langRef.current, cause),
      // a local model's window: the transport warns at 80% and asks once per run
      contextLimit: (settings) => localContextLimit(settings),
      confirmContext: (warning) => window.confirm(aiContextConfirmText(langRef.current, warning)),
      onStreamError: (error) => {
        streamErrorRef.current = askBlockedRunOf(error)
      },
    })
    transportRef.current = transport
    loopRef.current = new AgentLoop({
      tracksAnswers: true,
      transport,
      // a local model that reported no tool support answers in text only
      toolsAllowed: () => {
        const settings = runSettings()
        return settings ? localModelCapabilities(settings).tools !== false : true
      },
      // the outbound guards and the person's MCP servers as in the editors, without Drive
      // (user MCP spec 7.2)
      skill: composeWithGuards('kb+skills', '', () => loopRef.current?.messages ?? [], [
        createKnowledgeBaseSkill({
          listFiles: () => corpusRef.current,
          // a narrowed run's calls carry its scope; main keeps them to the group
          search: (query, limit) =>
            window.aiOffice.kbSearch({ q: query, limit }, runScopeRef.current),
          read: (path, offset) => window.aiOffice.kbRead(path, offset, runScopeRef.current),
          alsoCitable: () => docSkill.createdPaths(),
        }),
        // the person's skills: use_skill, read_skill_file, propose_skill (app-run tools)
        ...panelUserSkills({
          lang: () => langRef.current,
          messages: () => loopRef.current?.messages ?? [],
          // a template skill the model used offers its new document (spec 5.7)
          onUsed: (skill) => skillTemplatesRef.current.onUsed(skill),
          // use_skill names the MCP servers it expects that are not usable now (spec 8)
          mcpServerUsable: (name) => windowMcpUsableServers().has(name),
          onProposal: (proposal) => {
            skillCardsRef.current.add(proposal)
            patchLast((last) => ({
              skillProposals: [...(last.skillProposals ?? []), proposal.key],
            }))
          },
        }),
        // the chosen project folder (spec 5.4, 5.5): adds nothing unless the send's
        // prepareSend found a project; the run's knowledge scope covers the folder too
        ...panelProjectSkill({
          run: projectChatRef.current.run,
          lang: () => langRef.current,
          onMemoryEdit: (line) => patchLast((last) => ({ memory: [...(last.memory ?? []), line] })),
          // the cards belong to a project's own tab
          ...(projectRef.current && window.projectBundleApi
            ? {
                proposals: {
                  propose: (args) => window.projectBundleApi!.propose(args),
                  onProposed: (id) =>
                    patchLast((last) => ({ proposals: [...(last.proposals ?? []), id] })),
                },
                ...workToolsOf({
                  chat: () => projectChatRef.current.chat,
                  said: () => runSaidRef.current,
                  onProposal: (id) =>
                    patchLast((last) => ({ proposals: [...(last.proposals ?? []), id] })),
                  onRule: (id) => patchLast((last) => ({ rules: [...(last.rules ?? []), id] })),
                }),
              }
            : {}),
        }),
        // a project hands its documents over instead (project_make_documents)
        ...(projectRef.current ? [] : [docSkill]),
        inlineQuestions.askQuestionsSkill,
      ]),
      events: {
        onText: (text) => {
          runTextRef.current = text
          patchLast({ text })
        },
        onToolStart: (call) => {
          // the skill and project tools show their own line once they ran
          if (USER_SKILL_TOOL_NAMES.has(call.name) || isProjectTool(call.name)) return
          patchLast((last) => ({
            toolNotes: [...last.toolNotes, startedToolNote(call.name, toolLabels())],
          }))
        },
        onToolExecuted: ({ call, execution }) => {
          if (runActiveRef.current) runToolsRef.current.push(askToolRecordOf(call, execution))
          if (isProjectTool(call.name)) {
            const note = projectToolNote(call.name, execution.summary, execution.isError)
            if (note) patchLast((last) => ({ toolNotes: [...last.toolNotes, note] }))
            return
          }
          if (call.name !== USE_SKILL_TOOL || execution.isError) return
          patchLast((last) => ({
            toolNotes: [...last.toolNotes, { label: execution.summary, kind: 'skill' as const }],
          }))
        },
        onDone: () => {
          endRunScope()
          // the answer joins the project chat (a stopped run keeps what came so far)
          if (runActiveRef.current) {
            runActiveRef.current = false
            const text = runTextRef.current
            const tools = runToolsRef.current
            if (text || tools.length > 0) {
              projectChatRef.current.persist({
                role: 'assistant',
                text,
                ...answerMark(loopRef.current),
                ...(tools.length > 0 ? { tools } : {}),
              })
            }
          }
          void projectChatRef.current.finishSend()
          finishLast()
        },
        onUsage: (usage) => {
          runUsageRef.current = addTokenUsage(runUsageRef.current, usage)
          setSessionUsage((prev) => addTokenUsage(prev, usage))
          patchLast({ usage: runUsageRef.current })
        },
        onError: (error) => {
          endRunScope()
          // a failed run records no answer; the question stays unanswered in the chat
          runActiveRef.current = false
          void projectChatRef.current.finishSend()
          const blocked = streamErrorRef.current
          streamErrorRef.current = null
          if (blocked) {
            // the shown status may be stale (a login that expired mid-run): look again,
            // and offer the connect cards if the provider turns out to be unusable
            if (blocked.provider && isSubscriptionProvider(blocked.provider)) {
              connectionRef.current.recheck(blocked.provider)
            }
            setConnectFor('talk')
          }
          patchLast((last) => ({
            // a blocked run keeps what was answered so far; the notice under it says why it stopped
            text: blocked ? last.text : last.text || error,
            streaming: false,
            isError: !blocked && !last.text,
            ...(blocked ? { blocked, blockedReason: error } : {}),
          }))
          // onError is the loop's last word on a run: the composer takes questions again
          setBusy(false)
        },
      },
    })
    return () => {
      // a question still being prepared must not start without its panel
      // eslint-disable-next-line react-hooks/exhaustive-deps -- a counter: its latest value is meant
      askSeqRef.current++
      loopRef.current?.cancel()
      endRunScope()
      if (!projectRef.current) beginConversation()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only; the loop reads live refs
  }, [])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight })
  }, [messages, connectPromptOpen, noticeDue])

  const patchLast = (
    patch: Partial<AskMessage> | ((last: AskMessage) => Partial<AskMessage>),
  ): void => {
    setMessages((prev) => {
      const at = lastSaid(prev)
      const last = prev[at]
      if (last?.role !== 'assistant') return prev
      const delta = typeof patch === 'function' ? patch(last) : patch
      return prev.map((message, i) => (i === at ? { ...last, ...delta } : message))
    })
  }

  const finishLast = (): void => {
    setMessages((prev) => {
      const at = lastSaid(prev)
      return prev.map((message, i) => (i === at ? { ...message, streaming: false } : message))
    })
    setBusy(false)
  }

  /** `again`: a question asked before, sent once more; `known`: the AI just chosen for it, ahead of
      the props (the settings with it, and the project's own pick among them);
      `skillUse`: the chosen skills (their text goes to the model, their chips onto the question) */
  const ask = async (
    again?: string,
    known?: { settings: AiSettings; talkAi: WorkAi | null },
    skillUse: SkillUse = NO_SKILL_USE,
  ): Promise<void> => {
    const instruction = (again ?? draft).trim()
    if (!instruction || busy) return
    const gate = chatReady
      ? askSendGate(known?.settings ?? aiSettings, connection.statuses, noticeDue)
      : 'checking'
    heldRef.current = gate === 'checking' ? instruction : null
    heldSkillUseRef.current = gate === 'checking' ? skillUse : NO_SKILL_USE
    if (gate !== 'run') {
      // nothing is sent: the question stays in the composer while the panel shows what
      // is missing (a connection) or the home screen shows what must be read first
      // (the first-connection notice). Asked while the connection was still being
      // checked, it is held and starts by itself when the check says it can run.
      if (again !== undefined) setDraft(instruction)
      if (gate === 'connect') setConnectFor('talk')
      return
    }
    streamErrorRef.current = null
    runPickRef.current = known ? known.talkAi : (project?.talkAi ?? null)
    runSaidRef.current = instruction
    runAppProviderRef.current = project?.appSettings?.provider
    // a new question closes a card still waiting and allows one card in this run
    inlineQuestions.supersedeOpen()
    // a held question was left in the composer while it waited: it is sent now
    if (again === undefined || draft.trim() === instruction) setDraft('')
    skills.consume(skillUse)
    lastSkillUseRef.current = skillUse
    skillTemplatesRef.current.noteRequest(instruction)
    const asked: AskMessage = {
      role: 'user',
      text: instruction,
      toolNotes: [],
      ...(skillUse.chips.length > 0 ? { skills: skillUse.chips } : {}),
    }
    setBusy(true)
    refreshSettings()
    const seq = ++askSeqRef.current
    runUsageRef.current = undefined
    /** nothing is sent: the question shows with why */
    const stopWith = (text: string, isError = true): void => {
      setMessages((prev) => [
        ...prev,
        asked,
        { role: 'assistant', text, toolNotes: [], ...(isError ? { isError: true } : {}) },
      ])
      setBusy(false)
    }
    // a narrowed ask: main mints this run's scope for the chosen group and keeps
    // every call of the run inside it. A group that has no files any more runs
    // nothing; it never widens to every starred file. In a project's tab the
    // scope also covers its folder (spec 5.5): the group choice still applies
    // to the starred part.
    const group = scopeGroup
    const runProject = projectId
    refreshGroups()
    let scope: string | undefined
    try {
      scope = await openAskScope(window.aiOffice, group, runProject)
    } catch (error) {
      if (askSeqRef.current !== seq) return
      stopWith(
        askScopeFailure(error, runProject) === 'group-gone'
          ? t('askScopeGone')
          : projectTabText(langRef.current, 'ai', 'folderGone'),
      )
      return
    }
    runScopeRef.current = scope
    openScopeRef.current = scope
    if (askSeqRef.current !== seq) {
      endRunScope()
      return
    }
    // freshly starred files are answerable this very turn
    let listed = true
    try {
      const files =
        scope === undefined ? await window.aiOffice.kbList() : await window.aiOffice.kbList(scope)
      corpusRef.current = files
      if (group === null) setCorpusCount(files.length)
      else setScopeCount(files.length)
    } catch {
      // keep the mount snapshot; a narrowed run never falls back to the full list
      listed = false
      if (scope !== undefined) corpusRef.current = []
    }
    if (askSeqRef.current !== seq) {
      endRunScope()
      return
    }
    // with a project the folder is there to read even when nothing is starred
    if (corpusRef.current.length === 0 && (runProject === null || !listed)) {
      endRunScope()
      if (runProject !== null) stopWith(t('askUnknownError'))
      else if (scope === undefined) stopWith(t('askEmptyCorpus'), false)
      else stopWith(t('askScopeGone'))
      return
    }
    // the project's context for this request, read now and fixed for the run
    const prepared = await projectChatRef.current.prepareSend()
    // whoever stopped it ended the run and its scope; doing it here could end the next one's
    if (askSeqRef.current !== seq) return
    // in a project's tab "none" means that the project is not there any more
    if (prepared.status !== 'ok' && (prepared.status !== 'none' || runProject !== null)) {
      endRunScope()
      void projectChatRef.current.finishSend()
      stopWith(
        prepared.status === 'failed'
          ? t('askUnknownError')
          : projectTabText(langRef.current, 'ai', 'folderGone'),
      )
      return
    }
    const notices = prepared.status === 'ok' ? prepared.notices : []
    setProjectNotices(notices.filter((notice) => notice.kind !== 'unwritable'))
    if (notices.some((notice) => notice.kind === 'unwritable')) setUnwritableNotice(true)
    setActFailed(false)
    runTextRef.current = ''
    runToolsRef.current = []
    runActiveRef.current = true
    setMessages((prev) => [
      ...prev,
      asked,
      { role: 'assistant', text: '', toolNotes: [], streaming: true },
    ])
    // with a project the question joins its chat; without one it stays in memory as before
    projectChatRef.current.persist({
      role: 'user',
      text: instruction,
      ...(skillUse.chips.length > 0 ? { skills: skillUse.chips } : {}),
    })
    try {
      // the skill text rides with this question only; the question shows the chips
      await loopRef.current!.run(instruction + skillUse.text)
    } catch {
      runActiveRef.current = false
      void projectChatRef.current.finishSend()
      finishLast()
    }
  }

  // The gate moved: start the question that waited in front of the status check, or drop it.
  const gateNow = chatReady ? askSendGate(aiSettings, connection.statuses, noticeDue) : 'checking'
  useEffect(() => {
    const held = heldRef.current
    if (held === null) return
    const step = askHeldStep(gateNow)
    if (step === 'keep') return
    heldRef.current = null
    if (step === 'start') void ask(held, undefined, heldSkillUseRef.current)
    // the check answered "not connected": the prompt takes over
    else if (gateNow === 'connect') setConnectFor('talk')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a move of the gate matters
  }, [gateNow])

  /** "Continue with <provider>" on a blocked run: select that provider and ask the question again.
      In a project with an AI of its own that pick changes, and the app's choice stays */
  const continueWith = (provider: AiProviderId): void => {
    if (busy || loopRef.current?.busy) return
    const question = [...messages].reverse().find((m) => m.role === 'user')
    const goOn = (app: AiSettings, talkAi: WorkAi | null): void => {
      settingsRef.current = app
      const known = { settings: settingsWith(app, talkAi), talkAi }
      if (question) void ask(question.text, known, lastSkillUseRef.current)
    }
    if (project?.talkAi) {
      setActFailed(false)
      void continueProjectWith(provider, project.work, runAppProviderRef.current).then((next) => {
        if (next) goOn(next.app, next.talkAi)
        else setActFailed(true)
      })
      return
    }
    void changeAiSettings((current) => withContinuedProvider(current, provider)).then((next) => {
      if (next) goOn(next, null)
    })
  }

  // the deterministic half of "keep this answer": the question becomes the
  // file name, the answer's markdown the body, same write path as the tool
  const saveAnswer = async (index: number, format: CreateDocumentFormat): Promise<void> => {
    const answer = messages[index]
    if (!answer || answer.saved === 'saving') return
    const question = [...messages.slice(0, index)].reverse().find((m) => m.role === 'user')
    const title = (question?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)
    const patchAt = (saved: AskMessage['saved']): void =>
      setMessages((prev) => prev.map((m, i) => (i === index ? { ...m, saved } : m)))
    patchAt('saving')
    try {
      const { path } = await window.aiOffice.kbCreateDocument({
        title,
        format,
        content: answer.text,
      })
      patchAt({ path, name: path.split(/[\\/]/).pop() ?? path })
    } catch (error) {
      patchAt({ error: error instanceof Error ? error.message : String(error) })
    }
  }

  // ---- the project's memory (spec 5.6) ----

  /** "[remove]" on a memory line: the entry leaves memory.md and the line says so */
  const forgetMemory = (
    index: number,
    line: ProjectMemoryLine,
  ): Promise<ProjectMemoryRemoveOutcome> =>
    projectChat
      .forgetMemory(line)
      .then((result) => {
        const outcome = memoryRemoveOutcome(result)
        // an entry already gone before the click is as good as removed
        if (outcome === 'failed') return outcome
        setMessages((prev) =>
          prev.map((m, i) =>
            i === index
              ? {
                  ...m,
                  memory: (m.memory ?? []).map((l) =>
                    l === line
                      ? {
                          kind: 'removed',
                          text: line.text,
                          change: { op: 'remove', text: line.text },
                        }
                      : l,
                  ),
                }
              : m,
          ),
        )
        return outcome
      })
      .catch((): ProjectMemoryRemoveOutcome => 'failed')

  /** "[Tidy up]": one request on the chat's connection, only when the person presses it */
  const consolidate = (): void => {
    const id = projectId
    const transport = transportRef.current
    // the first-connection notice comes before any request
    if (!id || !transport || consolidating || busy || noticeDue) return
    runPickRef.current = project?.talkAi ?? null
    setConsolidating(true)
    setActFailed(false)
    void consolidateProjectMemory({
      projectId: id,
      transport,
      gate: () => aiSendGate(aiSettingsRef.current, connectionRef.current.statuses),
    })
      .then((result) => {
        if (result.status === 'ok') {
          setConsolidated({
            projectId: id,
            before: result.before,
            after: result.after,
            backupName: result.backupName,
          })
          setProjectNotices((prev) => prev.filter((notice) => notice.kind !== 'memory-long'))
        } else if (result.status === 'not-ready') {
          if (result.gate.kind === 'connect') setConnectFor('talk')
        } else if (result.status === 'unwritable') {
          setUnwritableNotice(true)
        } else if (result.status === 'failed') {
          setActFailed(true)
        }
      })
      .catch(() => setActFailed(true))
      .finally(() => setConsolidating(false))
  }

  const undoConsolidation = (done: ConsolidatedMemory): void => {
    const bridge = window.projectFolderApi
    if (!bridge) return
    void undoProjectMemoryConsolidation(bridge, done.projectId, done.backupName)
      .then((result) => {
        if (result.status === 'ok') setConsolidated(null)
        else if (result.status === 'unwritable') setUnwritableNotice(true)
      })
      .catch(() => undefined)
  }

  const chat = projectChat.chat
  const showUnwritable = projectId !== null && (projectChat.unwritable || unwritableNotice)
  const projectName = project?.item.name ?? ''
  const askPlaceholder =
    project === null
      ? t('askPlaceholder')
      : kbAskProjectText(
          lang,
          (corpusCount ?? 0) > 0 ? 'askProjectStarsPlaceholder' : 'askProjectPlaceholder',
          { name: projectName },
        )

  const fileNav = createFileNav((path) => onOpenPath(path))
  /** lines of the app may stand after it */
  const lastAnswer = lastSaid(messages)
  const ownAi = (use: 'talk' | 'write'): ReactNode => {
    if (!project?.appSettings) return null
    const { talkAi, work, appSettings, onShow } = project
    const writeAi = use === 'write' ? work.snapshot?.settings.writeAi : null
    const picked = writeAi ?? talkAi
    return (
      picked && (
        <OwnAiLine
          settings={appSettings}
          statuses={connection.statuses}
          picked={picked}
          use={writeAi ? 'write' : 'talk'}
          onShow={onShow}
        />
      )
    )
  }

  return (
    <div className="kb-ask">
      {project && (
        <AiPanelHeader
          lang={lang}
          chatMenu={
            chat && (
              <ProjectChatMenu
                lang={lang}
                chats={projectChat.chats}
                currentChatId={chat.kind === 'project' && !chat.isNew ? chat.chatId : null}
                currentTitle={chat.kind === 'project' && chat.title ? chat.title : undefined}
                disabled={busy}
                onOpen={() => void projectChat.refreshChats()}
                onSelect={(id) => void projectChat.openChat(id)}
                onNewChat={() => void projectChat.newChat()}
                onRename={(id, title) => void projectChat.renameChat(id, title)}
                onDelete={(id) => void projectChat.deleteChat(id)}
              />
            )
          }
          actions={project.headActions}
        />
      )}
      {/* beside a project the starred files are an extra: with none there is nothing to choose */}
      {((corpusCount ?? 0) > 0 || (project && scopeGroup !== null)) && (
        <div className="kb-ask-headbar">
          {!project && <b>{t('askTitle')}</b>}
          <span>
            {scopeGroup === null
              ? t('askCorpusCount', { n: String(corpusCount) })
              : scopeCount === null
                ? scopeGroup
                : t('askCorpusCountGroup', { group: scopeGroup, n: String(scopeCount) })}
          </span>
          {(groups.length > 0 || scopeGroup !== null) && (
            <KbAskScopeChoice
              groups={
                scopeGroup === null || groups.includes(scopeGroup)
                  ? groups
                  : [...groups, scopeGroup]
              }
              chosen={scopeGroup}
              disabled={busy}
              allLabel={t('askScopeAll')}
              ariaLabel={t('askScopeLabel')}
              onChoose={chooseScope}
            />
          )}
        </div>
      )}
      <div className="kb-ask-thread" ref={scrollRef}>
        {messages.length === 0 && corpusCount === 0 && projectId === null && (
          <div className="kb-ask-hero">
            <div className="kb-ask-hero-icon" aria-hidden="true">
              <IconBookOpen />
            </div>
            <h3>{t('askTitle')}</h3>
            <p>{t('askHeroTagline')}</p>
            <div className="kb-ask-steps">
              <div className="kb-ask-step">
                <span className="kb-ask-step-num">1</span>
                <div>
                  <b>{t('askStep1Title')}</b>
                  <span>{t('askStep1Desc')}</span>
                </div>
              </div>
              <div className="kb-ask-step">
                <span className="kb-ask-step-num">2</span>
                <div>
                  <b>{t('askStep2Title')}</b>
                  <span>{t('askStep2Desc')}</span>
                </div>
              </div>
              <div className="kb-ask-step">
                <span className="kb-ask-step-num">3</span>
                <div>
                  <b>{t('askStep3Title')}</b>
                  <span>{t('askStep3Desc')}</span>
                </div>
              </div>
            </div>
            {onGoToRecents && (
              <button className="kb-ask-cta" type="button" onClick={onGoToRecents}>
                <IconStar />
                {t('askCtaRecents')}
              </button>
            )}
          </div>
        )}
        {messages.length === 0 && projectId !== null && (
          <p className="kb-ask-hint">
            {kbAskProjectText(lang, 'askProjectIntro', { name: projectName })}
          </p>
        )}
        {messages.length === 0 && project?.offersDraft && <DraftOffer onShow={project.onShow} />}
        {messages.length === 0 && projectId === null && corpusCount !== null && corpusCount > 0 && (
          <p className="kb-ask-hint">{t('askIntro')}</p>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`kb-ask-msg kb-ask-${m.role}${m.isError ? ' kb-ask-error' : ''}`}>
            {m.line && project && (
              <WorkLine
                projectId={project.item.id}
                line={m.line}
                work={project.work.snapshot}
                onShow={project.onShow}
              />
            )}
            {m.role === 'user' && (
              <SentSkillChips lang={lang} chips={m.skills} isAvailable={skills.isAvailable} />
            )}
            {m.role === 'assistant' && m.toolNotes.length > 0 && (
              <div className="kb-ask-tools">
                {m.toolNotes.map((note, j) => (
                  <span key={j} className="kb-ask-tool-note">
                    {note.kind === 'search' ? (
                      <IconSearch />
                    ) : note.kind === 'read' ? (
                      <IconFileText />
                    ) : note.kind === 'create' ? (
                      <IconFilePlus />
                    ) : null}
                    {note.label}
                    {m.streaming && note.kind !== 'refused' && j === m.toolNotes.length - 1
                      ? '…'
                      : ''}
                  </span>
                ))}
              </div>
            )}
            {m.questions?.map((tool, j) => (
              <AiQuestionReceipt key={`q-${j}`} lang={lang} activity={tool} />
            ))}
            {m.otherTools && (
              <ProjectToolSummaryLine
                lang={lang}
                editor={m.otherTools.editor}
                documentName={m.otherTools.fileRef?.split(/[\\/]/).pop()}
                count={m.otherTools.count}
              />
            )}
            {m.memory?.map((line, j) => (
              <ProjectMemoryEventLine
                key={j}
                lang={lang}
                change={line.change}
                gone={memoryLineGone(line, projectChat.memoryEntries)}
                onRemove={line.kind === 'added' ? () => forgetMemory(i, line) : undefined}
              />
            ))}
            {m.skillProposals?.map((key) => skillCards.render(key))}
            {project &&
              m.proposals?.map((id) => (
                <SharedProposalCard
                  key={id}
                  projectId={project.item.id}
                  id={id}
                  onTaken={project.onTaken}
                />
              ))}
            {project &&
              m.rules?.map((id) => <ProposedRule key={id} projectId={project.item.id} id={id} />)}
            {m.text &&
              (m.role === 'assistant' ? (
                <AiAssistantBody
                  lang={lang}
                  text={m.text}
                  navs={[fileNav]}
                  streaming={m.streaming}
                  restored={m.restored}
                  questionStatus={inlineQuestions.textCardStates[`m-${i}`]?.status}
                  questionAnswer={inlineQuestions.textCardStates[`m-${i}`]?.answer}
                  onQuestionSubmit={(view, answer) => {
                    inlineQuestions.markTextCard(`m-${i}`, 'submitted', answer)
                    void ask(inlineQuestions.formatFollowUp(lang, view, answer))
                  }}
                  onQuestionSkip={(view) => {
                    inlineQuestions.markTextCard(`m-${i}`, 'skipped')
                    void ask(inlineQuestions.formatFollowUp(lang, view, { kind: 'skip' }))
                  }}
                />
              ) : (
                m.text
              ))}
            {m.role === 'assistant' && i === lastAnswer && !m.streaming && (
              <AiNextSteps
                lang={lang}
                context={{
                  aiVisible: true,
                  streaming: false,
                  completedNormally: !m.isError && !m.blocked,
                  editorKind: 'home',
                  editedDocument: false,
                  qualityIssueCount: 0,
                  usedSkillName: m.skills?.[0]?.title,
                  canGenerateOtherDoc: false,
                  hasSavedPath: false,
                }}
              />
            )}
            {m.role === 'assistant' && m.usage && (
              <div className="ai-message-usage">
                <AiUsageChip usage={m.usage} lang={lang} />
              </div>
            )}
            <AiReplyProgress
              lang={lang}
              reply={m}
              thinking={t('askHintBusy')}
              working={t('askHintBusy')}
              paused={inlineQuestions.waitingForPerson}
            />
            {m.role === 'assistant' && m.text && !m.streaming && !m.isError && (
              <div className="kb-ask-actions">
                {m.saved && typeof m.saved === 'object' && 'path' in m.saved ? (
                  <button
                    type="button"
                    className="kb-ask-action kb-ask-action-saved"
                    onClick={() => onOpenPath((m.saved as { path: string }).path)}
                  >
                    <IconFileText />
                    {t('askSavedAs', { name: m.saved.name })}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="kb-ask-action"
                      disabled={m.saved === 'saving'}
                      onClick={() => void saveAnswer(i, 'md')}
                    >
                      <IconFilePlus />
                      {t('askSaveMd')}
                    </button>
                    <button
                      type="button"
                      className="kb-ask-action"
                      disabled={m.saved === 'saving'}
                      onClick={() => void saveAnswer(i, 'docx')}
                    >
                      <IconFilePlus />
                      {t('askSaveDocx')}
                    </button>
                    {m.saved && typeof m.saved === 'object' && 'error' in m.saved && (
                      <span className="kb-ask-action-error">
                        {t('askSaveFailed', { error: m.saved.error })}
                      </span>
                    )}
                  </>
                )}
              </div>
            )}
            {m.blocked && (
              <AiBlockedNotice
                kind={m.blocked.kind}
                provider={m.blocked.provider}
                resetsAt={m.blocked.resetsAt}
                freeCode={m.blocked.freeCode}
                message={m.blockedReason}
                settings={aiSettings ?? {}}
                // only the run that just stopped can be continued on another connection
                statuses={i === lastAnswer && !busy ? connection.statuses : {}}
                lang={lang}
                onContinueWith={continueWith}
              />
            )}
          </div>
        ))}
        {inlineQuestions.activeToolCard && (
          <AiQuestionCard
            key={inlineQuestions.activeToolCard.id}
            lang={lang}
            view={inlineQuestions.activeToolCard.view}
            status={inlineQuestions.activeToolCard.status}
            answer={inlineQuestions.activeToolCard.answer}
            onSubmit={inlineQuestions.submitToolCard}
            onSkip={inlineQuestions.skipToolCard}
          />
        )}
        {skillTemplates.notes}
        {/* an MCP tool waiting for the person's yes (user MCP spec 7.4) */}
        <McpPermissionCard lang={lang} />
        {promptChoice && !promptChoice.connected && (
          <>
            <AiConnectPrompt
              choice={promptChoice}
              statuses={connection.statuses}
              lang={lang}
              disabled={connection.busy}
              onOpenSettings={onOpenAiSettings}
              onInstall={connection.install}
              onUpdate={connection.update}
              onCancelLogin={connection.cancelLogin}
              onLogin={connection.login}
              onRecheck={connection.recheck}
              onAcceptMetered={(provider) => void connection.acceptMetered(provider)}
              onOpenInstallHelp={connection.openInstallHelp}
              onOpenConnectHelp={connection.openConnectHelp}
            />
            {ownAi(connectFor ?? 'talk')}
            {AI_SUBSCRIPTION_PROVIDERS.map(
              (provider) =>
                connection.failed[provider] && (
                  <p
                    key={provider}
                    className="kb-ask-login kb-ask-error"
                    role="alert"
                    data-provider={provider}
                  >
                    {t(
                      connection.failed[provider] === 'install'
                        ? 'setSubInstallFailed'
                        : 'setSubLoginFailed',
                    )}
                  </p>
                ),
            )}
          </>
        )}
        {project && noticeDue && (
          <AiFirstConnectionNotice
            lang={lang}
            codexKeepsHistory={CODEX_MAY_KEEP_HISTORY}
            onAcknowledge={project.onNoticeAcknowledge}
          />
        )}
      </div>
      {/* with a project the chat is kept in its folder; the unwritable line says when it is not */}
      {messages.length > 0 && projectId === null && (
        <p className="kb-ask-nosave">
          <IconInfo />
          {t('askNoSave')}
        </p>
      )}
      {projectId !== null && (
        <ProjectNoticeList
          lang={lang}
          notices={projectNotices}
          onView={(section) => project?.onView(section)}
          onConsolidate={consolidating || busy ? undefined : consolidate}
          onDismiss={(index) => setProjectNotices((prev) => prev.filter((_, k) => k !== index))}
        />
      )}
      {showUnwritable && <ProjectNoticeLine lang={lang} notice={{ kind: 'unwritable' }} />}
      {consolidated !== null && consolidated.projectId === projectId && (
        <ProjectMemoryConsolidatedLine
          lang={lang}
          before={consolidated.before}
          after={consolidated.after}
          onUndo={() => undoConsolidation(consolidated)}
        />
      )}
      {actFailed && (
        <p className="kb-ask-login kb-ask-error" role="alert">
          {t('askUnknownError')}
        </p>
      )}
      {connectHint && !(connectPromptOpen && promptChoice === providerChoice) && (
        <p className="kb-ask-login">
          {aiSubscriptionText(lang, connectHint.titleKey, {
            provider: connectHint.providerName ?? '',
          })}{' '}
          <button type="button" className="kb-ask-login-link" onClick={onOpenAiSettings}>
            {aiSubscriptionText(lang, 'actionOpenSettings')}
          </button>
        </p>
      )}
      {connectHint && !connectPromptOpen && ownAi('talk')}
      {project && (
        <div className="project-said" aria-live="polite">
          {newLine && lineText(lang, newLine)}
        </div>
      )}
      {aiSettings !== null && localModelCapabilities(aiSettings).tools === false && (
        <AiToolsUnsupportedNotice lang={lang} />
      )}
      <AiComposer
        value={draft}
        busy={busy}
        placeholder={askPlaceholder}
        hintIdle={t('askHintIdle')}
        hintBusy={t('askHintBusy')}
        sendLabel={t('askSend')}
        stopLabel={t('askStop')}
        ariaLabel={askPlaceholder}
        iconOnly
        sendIconEnabled={<img src={sendEnterOn} alt="" aria-hidden />}
        sendIconDisabled={<img src={sendEnterOff} alt="" aria-hidden />}
        stopIcon={<img src={sendStop} alt="" aria-hidden />}
        footerStart={
          <>
            {sessionUsage && <AiUsageChip usage={sessionUsage} session lang={lang} />}
            <McpServerButton lang={lang} showDrive={false} />
          </>
        }
        onChange={setDraft}
        onSend={() => {
          const text = draft.trim()
          if (!text || busy) return
          skills.withSkills(text, (skillUse) => void ask(undefined, undefined, skillUse))
        }}
        skills={skills.composer}
        onStop={() => {
          askSeqRef.current++
          loopRef.current?.cancel()
          endRunScope()
          void projectChatRef.current.finishSend()
          finishLast()
        }}
      />
    </div>
  )
}

/**
 * "All / <group>": what the next ask reads. Same segmented look as the Starred
 * view's group pills. Choosing only names the group; the narrowing itself is
 * kept by the main process for the run (see KbRunScopes in knowledge-base.ts).
 */
function KbAskScopeChoice({
  groups,
  chosen,
  disabled,
  allLabel,
  ariaLabel,
  onChoose,
}: {
  groups: string[]
  chosen: string | null
  disabled: boolean
  allLabel: string
  ariaLabel: string
  onChoose: (group: string | null) => void
}): React.JSX.Element {
  const options: Array<{ group: string | null; label: string }> = [
    { group: null, label: allLabel },
    ...groups.map((group) => ({ group, label: group })),
  ]
  return (
    <div className="filter-pills kb-ask-scope" role="radiogroup" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={option.group ?? ''}
          type="button"
          role="radio"
          aria-checked={chosen === option.group}
          className={`filter-pill${chosen === option.group ? ' active' : ''}`}
          disabled={disabled}
          onClick={() => onChoose(option.group)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** open book for the empty-corpus hero (inline, like every Home icon) */
function IconBookOpen(): React.JSX.Element {
  return (
    <svg
      width="26"
      height="26"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 6.8C10.2 5.4 7.9 4.7 5.5 4.7c-.4 0-.8 0-1.2.1v12.9c.4-.1.8-.1 1.2-.1 2.4 0 4.7.7 6.5 2.1 1.8-1.4 4.1-2.1 6.5-2.1.4 0 .8 0 1.2.1V4.8c-.4-.1-.8-.1-1.2-.1-2.4 0-4.7.7-6.5 2.1z" />
      <path d="M12 6.8v12.9" />
    </svg>
  )
}

function IconStar(): React.JSX.Element {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3.6l2.6 5.2 5.8.9-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.6 9.7l5.8-.9z" />
    </svg>
  )
}

function IconInfo(): React.JSX.Element {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8.2v.01M12 11.5V16" />
    </svg>
  )
}

function IconFilePlus(): React.JSX.Element {
  return (
    <svg
      width="11"
      height="11"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="12" y1="18" x2="12" y2="12" />
      <line x1="9" y1="15" x2="15" y2="15" />
    </svg>
  )
}

function IconSearch(): React.JSX.Element {
  return (
    <svg
      width="11"
      height="11"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.8-3.8" />
    </svg>
  )
}

function IconFileText(): React.JSX.Element {
  return (
    <svg
      width="11"
      height="11"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5M9 13h6M9 17h6" />
    </svg>
  )
}
