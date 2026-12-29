/** The search at the end of the ribbon's tabs: what is to be done is typed, and its button pressed. */
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { COMMANDS, TAB_LABEL, type Command, type RibbonTab } from '../command-catalog'
import { describe, recentCommands, rememberCommand, searchCommands } from '../command-search'
import { useEscOverlay } from '../esc-overlay'
import { getLang, useI18n } from '../i18n/locale'
import { restoreEditSelection, saveEditSelection } from '../TextEditOverlay'
import { IconFind } from './icons'

const IS_MAC = navigator.platform.toLowerCase().includes('mac')
/** How many answers are listed */
const MOST = 9
/** What the list has before anything was used */
const FIRST = [
  'home/ribbonFindReplace/ribbonFindReplace',
  'design/ribbonSlideSize',
  'slideShow/ribbonPresenterView',
  'review/paneA11yPane',
  'insert/ribbonGroupTable/ribbonTableDraw',
]

export function CommandSearch({
  open,
  setOpen,
  tabs,
  aiOn,
  onRun,
  onAskAi,
}: {
  open: boolean
  setOpen: (open: boolean) => void
  /** the tabs there are now: those of an object only while it is selected */
  tabs: readonly RibbonTab[]
  aiOn: boolean
  onRun: (command: Command) => void
  /** puts it in the box of the AI panel, to be sent from there */
  onAskAi: (text: string) => void
}) {
  const { t } = useI18n()
  const lang = getLang()
  const id = useId()
  const [typed, setTyped] = useState('')
  const [picked, setPicked] = useState(0)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const usable = (c: Command) => tabs.includes(c.tab)

  const show = () => {
    saveEditSelection()
    setTyped('')
    setPicked(0)
    setOpen(true)
  }
  const leave = () => {
    setOpen(false)
    restoreEditSelection()
  }
  const showRef = useRef(show)
  showRef.current = show
  useEscOverlay(open, leave)
  useLayoutEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])
  useEffect(() => {
    // a letter of its own on a Mac
    if (IS_MAC) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.code !== 'KeyQ' || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      const button = buttonRef.current
      const box = button?.getBoundingClientRect()
      // not under a dialog, a show or the master view
      if (!button || !box?.width) return
      const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
      if (!button.contains(top)) return
      e.preventDefault()
      showRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // macOS has the File tab in the menu bar, and without the AI its commands are not there
  const commands = COMMANDS.filter((c) => (aiOn || !c.ai) && !(IS_MAC && c.tab === 'file'))
  const text = typed.trim()
  const recent = text || !open ? [] : recentCommands(commands)
  const listed = !open
    ? []
    : text
      ? searchCommands(commands, text, lang, (c) => TAB_LABEL[c.tab], usable).slice(0, MOST)
      : (recent.length ? recent : commands.filter((c) => FIRST.includes(c.id))).map((c) =>
          describe(c, lang, () => t(TAB_LABEL[c.tab])),
        )
  const ask = aiOn && !!text
  const count = listed.length + (ask ? 1 : 0)
  const row = Math.min(picked, count - 1)
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [row])

  const run = (i: number) => {
    const found = listed[i]
    if (found) {
      if (!usable(found.command)) return
      rememberCommand(found.command.id, COMMANDS)
      leave()
      onRun(found.command)
    } else if (ask && i === listed.length) {
      setOpen(false)
      onAskAi(text)
    }
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (step && count) setPicked((row + step + count) % count)
    else if (e.key === 'Enter') run(row)
    else if (e.key === 'Tab') leave()
    else if (!step) return
    e.preventDefault()
  }

  return (
    <div className="rb-drop-wrap cmd-search" data-keep-edit="">
      <button
        ref={buttonRef}
        className={`cmd-search-open${open ? ' active' : ''}`}
        data-tip={t('ribbonSearch') + (IS_MAC ? '' : ' (Alt+Q)')}
        aria-label={t('ribbonSearch')}
        aria-expanded={open}
        onMouseDown={(e) => {
          e.preventDefault()
          e.stopPropagation()
        }}
        onClick={() => (open ? leave() : show())}
      >
        <IconFind size={16} />
        <span>{t('ribbonSearch')}</span>
      </button>
      {open && (
        <div className="rb-drop cmd-search-drop" onMouseDown={(e) => e.stopPropagation()}>
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={id}
            aria-activedescendant={count ? `${id}-${row}` : undefined}
            aria-label={t('ribbonSearch')}
            placeholder={t('ribbonSearchHint')}
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value)
              setPicked(0)
            }}
            onKeyDown={onKeyDown}
          />
          {!text && recent.length > 0 && (
            <div className="rb-drop-title">{t('ribbonSearchRecent')}</div>
          )}
          <div className="cmd-search-list" role="listbox" id={id} ref={listRef}>
            {listed.map(({ command, name, path }, i) => {
              const off = !usable(command)
              return (
                <div
                  key={command.id}
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={i === row}
                  aria-disabled={off}
                  className="cmd-search-row"
                  onMouseMove={() => setPicked(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => run(i)}
                >
                  <span className="cmd-search-name">{name}</span>
                  <span className="cmd-search-path">
                    {off ? t('ribbonSearchNeedsTab', { tab: t(TAB_LABEL[command.tab]) }) : path}
                  </span>
                </div>
              )
            })}
            {ask && (
              <div
                id={`${id}-${listed.length}`}
                role="option"
                aria-selected={row === listed.length}
                className="cmd-search-row cmd-search-ai"
                onMouseMove={() => setPicked(listed.length)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => run(listed.length)}
              >
                <span className="cmd-search-name">{t('ribbonSearchAskAi', { text })}</span>
              </div>
            )}
          </div>
          {text && !listed.length && <div className="cmd-search-none">{t('ribbonSearchNone')}</div>}
        </div>
      )}
    </div>
  )
}
