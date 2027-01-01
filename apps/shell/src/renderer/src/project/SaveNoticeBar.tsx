import { useEffect, useLayoutEffect, useRef, type ReactElement } from 'react'
import type { Lang, Params } from '@genoffice/i18n'
import type { SharedKind } from '@genoffice/project-store/bundle-api'
import { IconClose } from '@genoffice/ui/icons'
import {
  SAVE_NOTICE_ARIA_KEY,
  SAVE_NOTICE_KEY,
  type AiNotice,
  type SaveNotice,
  type SaveNoticeAnswer,
  type SaveNoticeLine,
} from '../../../shared/save-notice-api'
import { projectTabText } from '../i18n/project-tab'
import type { ProjectTabKeys } from '../i18n/project-tab/types'
import { useI18n } from '../locale'
import { formatValue } from './format-value'
import { editText, sentencesText, workText } from './work/work-text'
import { withParticles } from './particles'

const KIND_NAMES = {
  date: 'kindDate',
  time: 'kindTime',
  amount: 'kindAmount',
  text: 'kindText',
} as const satisfies Record<SharedKind, string>

function textOf(lang: Lang, key: ProjectTabKeys['notice'], params: Params = {}): string {
  const text = projectTabText(lang, 'notice', key, params)
  return lang === 'ko' ? withParticles(text) : text
}

/** What the line says, sentence by sentence */
export function noticeText(lang: Lang, notice: SaveNotice): string[] {
  const { project, values, documents, places, link } = notice
  const [first, ...more] = values
  const { kind } = first!
  const name = first!.name || projectTabText(lang, 'shared', KIND_NAMES[kind])
  const params = { name, value: formatValue(kind, first!, lang), count: more.length }
  const changed = textOf(lang, more.length > 0 ? 'changedMore' : 'changed', params)
  if (!link) return [changed, textOf(lang, 'left', { project, documents, places })]
  return [changed, textOf(lang, link.label ? 'linkDiffers' : 'linkDiffersFile', { ...link })]
}

/** The same for a document an AI changes */
export function aiNoticeText(lang: Lang, notice: AiNotice): string[] {
  const { ai, made = 0, kept = 0, reopen } = notice
  if (ai !== 'changed') return [editText(lang, ai === 'ready' ? 'tabReady' : 'tabChanging')]
  if (made === 0) return [editText(lang, 'tabNoneChanged', { count: kept })]
  return [
    reopen === 'stuck'
      ? projectTabText(lang, 'changes', 'stuck')
      : editText(lang, 'tabChanged', { count: made }),
    ...(kept > 0 ? [editText(lang, 'lineLeftToo', { count: kept })] : []),
  ]
}

const textsOf = (lang: Lang, line: SaveNoticeLine): string[] =>
  'ai' in line ? aiNoticeText(lang, line) : noticeText(lang, line)

interface LineChoice {
  answer: SaveNoticeAnswer
  label: string
}

/** What the person can answer, the framed button first */
function choicesOf(lang: Lang, line: SaveNoticeLine): LineChoice[] {
  if ('ai' in line) {
    if (line.ai !== 'changed') return [{ answer: 'stop', label: workText(lang, 'stop') }]
    const label = editText(lang, line.made ? 'tabCheck' : 'tabCheckLeft')
    return [{ answer: 'check', label }]
  }
  const { link } = line
  return [
    link
      ? { answer: 'open', label: textOf(lang, 'openFile', { file: link.file }) }
      : { answer: 'align', label: textOf(lang, 'align') },
    { answer: 'keep', label: textOf(lang, 'keep') },
  ]
}

function Line({ line }: { line: SaveNoticeLine }): ReactElement {
  const { lang } = useI18n()
  const { number, left, top, width, maxHeight } = line
  const inner = useRef<HTMLDivElement>(null)
  const say = (key: ProjectTabKeys['notice'], params?: Params) => textOf(lang, key, params)
  const answer = (value: SaveNoticeAnswer) => () => window.aiOfficeSaveNotice?.answer(number, value)

  // the document still covers the line: it makes room for what is measured here
  useLayoutEffect(() => {
    const node = inner.current
    if (!node) return
    const measure = () =>
      window.aiOfficeSaveNotice?.measured(number, node.getBoundingClientRect().height)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [number])

  useEffect(
    () =>
      window.aiOfficeSaveNotice?.onFocus((asked) => {
        if (asked === number) inner.current?.querySelector('button')?.focus()
      }),
    [number],
  )

  return (
    <div className="save-notice" style={{ left, top, width, maxHeight }}>
      <div
        ref={inner}
        className="save-notice-line"
        role="group"
        aria-label={'ai' in line ? editText(lang, 'tabLine') : say('line')}
        aria-keyshortcuts={SAVE_NOTICE_ARIA_KEY}
        onKeyDown={(event) => {
          if (event.key === 'Escape') window.aiOfficeSaveNotice?.leave()
        }}
      >
        <div className="save-notice-body">
          <p>{sentencesText(lang, textsOf(lang, line))}</p>
          <span className="save-notice-actions">
            {choicesOf(lang, line).map(({ answer: value, label }, index) => (
              <button
                key={value}
                type="button"
                className={index === 0 ? 'save-notice-main' : 'save-notice-keep'}
                onClick={answer(value)}
              >
                {label}
              </button>
            ))}
          </span>
        </div>
        <button
          type="button"
          className="save-notice-close"
          aria-label={say('close')}
          title={say('close')}
          onClick={answer('close')}
        >
          <IconClose size={16} />
        </button>
      </div>
    </div>
  )
}

/** Every line where main says it stands. A new one is said once and takes no focus */
export function SaveNoticeBar({
  lines,
  onSay,
}: {
  lines: readonly SaveNoticeLine[]
  onSay: (text: string) => void
}): ReactElement {
  const { lang } = useI18n()
  const said = useRef(new Set<number>())
  useEffect(() => {
    const fresh = lines.filter(({ number }) => !said.current.has(number))
    if (fresh.length === 0) return
    for (const { number } of fresh) said.current.add(number)
    const reach = textOf(lang, 'reach', { key: SAVE_NOTICE_KEY })
    const texts = fresh.flatMap((line) => textsOf(lang, line))
    onSay([...texts, reach].join(' '))
  }, [lines, lang, onSay])
  return (
    <>
      {lines.map((line) => (
        <Line key={line.number} line={line} />
      ))}
    </>
  )
}
