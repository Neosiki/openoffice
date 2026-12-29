import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactElement,
} from 'react'
import type { ProjectListItem } from '@genoffice/project-store'
import {
  AiMark,
  AiPanelSideButton,
  aiPanelInitiallyOpen,
  aiPanelWidthAtPointer,
  effectiveAiPanelOpen,
  onAiRailClick,
  rememberAiPanelOpen,
  useAiSidebarEnabled,
  useSplitPaneFocusPing,
  useSplitPaneRole,
} from '@genoffice/ui'
import '@genoffice/ui/ai-panel.css'
import '@genoffice/ui/ai-panel-prefs.css'
import { settingsWith } from '../../../shared/project-ai-pick'
import { useI18n } from '../locale'
import { useProjectTabText } from '../i18n/project-tab'
import { KbAskPanel } from '../KbAskPanel'
import { useProjectAi } from './project-ai'
import type { ShowView } from './views'
import { useMayDraft } from './work/may-draft'
import { pickOf } from './work/project-pick'
import type { Work } from './work/use-work'
import './project-ai.css'

export interface ProjectAiPanelProps {
  project: ProjectListItem
  /** the documents handed to its AI, and the AIs picked for this project */
  work: Work
  /** opens a view in the middle: the places to align, a section of the settings */
  onShow: ShowView
}

const OPEN_KEY = 'project.showAi'
const WIDTH_KEY = 'project-ai-panel-width'
const WIDTH_DEFAULT = 360
const WIDTH_MIN = 280
const WIDTH_MAX = 720

/** The panel is scaled with the interface, so its widths are in scaled pixels */
function interfaceScale(): number {
  const scale = Number(
    getComputedStyle(document.documentElement).getPropertyValue('--ui-scale').trim(),
  )
  return scale > 0 ? scale : 1
}

/** At most 60% of the window, which is 0 wide until the shell has laid the tab out */
function clampWidth(width: number): number {
  const room = Math.round((window.innerWidth * 0.6) / interfaceScale())
  return Math.min(Math.max(width, WIDTH_MIN), Math.max(WIDTH_MIN, Math.min(WIDTH_MAX, room)))
}

function storedWidth(): number {
  const saved = Number(localStorage.getItem(WIDTH_KEY))
  return saved > 0 ? Math.min(Math.max(saved, WIDTH_MIN), WIDTH_MAX) : WIDTH_DEFAULT
}

/**
 * The AI panel beside the documents: the question panel of the shell, asked
 * about this project. It stays mounted whatever the middle shows and while it is
 * folded, so an answer goes on, and is not there at all while AI is off. Width,
 * folding and side follow the same settings as the editors' AI panels.
 */
export function ProjectAiPanel({ project, work, onShow }: ProjectAiPanelProps): ReactElement {
  const { lang } = useI18n()
  const tx = useProjectTabText('ai')
  const ai = useProjectAi()
  const [open, setOpen] = useState(() => aiPanelInitiallyOpen(OPEN_KEY))
  const { role, requestFocus } = useSplitPaneRole()
  useSplitPaneFocusPing()
  // switched off, it is folded as in the editors; the rail stays, for this tab has no
  // other button that asks for the panel
  useAiSidebarEnabled(setOpen)
  const shown = effectiveAiPanelOpen(open, role)
  useEffect(() => rememberAiPanelOpen(OPEN_KEY, open), [open])

  // a chat opened from elsewhere, or what has to be done first, is of no use behind the rail
  const { noticeAsked, connectAsked } = ai
  useEffect(() => {
    if (noticeAsked > 0 || connectAsked.count > 0) setOpen(true)
  }, [noticeAsked, connectAsked])

  const mayDraft = useMayDraft(project.id)
  const talkAi = pickOf(work)
  const { settings: appSettings } = ai
  const settings = useMemo(
    () => appSettings && talkAi !== undefined && settingsWith(appSettings, talkAi),
    [appSettings, talkAi],
  )
  const writeAi = work.snapshot?.settings.writeAi ?? null
  const writeSettings = useMemo(
    () => (appSettings && writeAi ? settingsWith(appSettings, writeAi) : null),
    [appSettings, writeAi],
  )
  useEffect(() => window.projectFolderApi?.onOpenChat?.(() => setOpen(true)), [])

  const wanted = useRef(storedWidth())
  const [width, setWidth] = useState(() => clampWidth(wanted.current))
  useLayoutEffect(() => {
    const fit = (): void => setWidth(clampWidth(wanted.current))
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])

  const [resizing, setResizing] = useState(false)
  const startResize = (event: PointerEvent<HTMLDivElement>): void => {
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    setResizing(true)
  }
  const resize = (event: PointerEvent<HTMLDivElement>): void => {
    if (!resizing) return
    // from the other edge in a right-to-left window, which has the panel there
    const isMirrored = document.documentElement.dir === 'rtl'
    const x = isMirrored ? window.innerWidth - event.clientX : event.clientX
    wanted.current = clampWidth(aiPanelWidthAtPointer(x) / interfaceScale())
    setWidth(wanted.current)
  }
  const endResize = (): void => {
    if (!resizing) return
    setResizing(false)
    localStorage.setItem(WIDTH_KEY, String(Math.round(wanted.current)))
  }

  return (
    <div
      className={['project-ai', 'ai-dock', shown ? '' : 'is-folded', resizing ? 'is-resizing' : '']
        .filter(Boolean)
        .join(' ')}
      style={shown ? { width } : undefined}
    >
      {!shown && (
        <button
          type="button"
          className="project-ai-rail"
          aria-label={tx('open')}
          data-tip={tx('open')}
          aria-expanded={false}
          onClick={() => onAiRailClick(role, open, setOpen, requestFocus)}
        >
          <AiMark size={20} />
        </button>
      )}
      <aside className="project-ai-panel" aria-label={tx('title')} hidden={!shown}>
        <div
          className="ai-panel-resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label={tx('title')}
          onPointerDown={startResize}
          onPointerMove={resize}
          onPointerUp={endResize}
          onLostPointerCapture={endResize}
        />
        <KbAskPanel
          connection={ai.connection}
          aiSettings={settings || null}
          noticeDue={ai.noticeDue}
          onOpenAiSettings={ai.openSettings}
          onOpenPath={(path) => void window.aiOffice.openPath(path)}
          project={{
            item: project,
            onView: (section) =>
              onShow(section ? { kind: 'settings', section } : { kind: 'documents' }),
            onNoticeAcknowledge: ai.acknowledgeNotice,
            work,
            appSettings,
            talkAi: talkAi ?? null,
            writeSettings,
            connectAsked,
            onShow,
            offersDraft: mayDraft,
            // a new item is written nowhere yet: its row says what to do next
            onTaken: (shared) =>
              onShow(shared.length > 0 ? { kind: 'align', shared } : { kind: 'documents' }),
            headActions: (
              <>
                <AiPanelSideButton
                  lang={lang}
                  onMove={(side) => window.aiOffice.setAiPanelPrefs({ side })}
                />
                <button
                  type="button"
                  className="ai-header-btn ai-panel-collapse"
                  aria-label={tx('collapse')}
                  data-tip={tx('collapse')}
                  onClick={() => setOpen(false)}
                >
                  <IconCollapse />
                </button>
              </>
            ),
          }}
        />
      </aside>
    </div>
  )
}

function IconCollapse(): ReactElement {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <rect x="1.5" y="2.5" width="13" height="11" rx="1" />
      <path d="M5.5 2.5v11" />
      <path d="M12.5 8H8.1M9.8 5.9 7.7 8l2.1 2.1" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  )
}
