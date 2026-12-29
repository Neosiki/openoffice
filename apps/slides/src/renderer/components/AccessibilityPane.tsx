/**
 * The accessibility check, at the side of the slide. Each kind of finding opens as one card that
 * goes from one place to the next, as in PowerPoint: a deck can have hundreds of pictures without
 * an alt text, and what is to be done about each is the same.
 */
import { useEffect, useRef, useState } from 'react'
import { A11Y_RULES, type A11yIssue, type A11yRule } from '../a11y-rules'
import { useI18n, type StringKey } from '../i18n/locale'
import { IconCheck, IconSidebarCollapse } from './icons'

const LABELS: Record<A11yRule, [label: StringKey, why: StringKey]> = {
  contrast: ['paneA11yContrast', 'paneA11yContrastWhy'],
  altMissing: ['paneA11yAlt', 'paneA11yAltWhy'],
  tableHeader: ['paneA11yHeader', 'paneA11yHeaderWhy'],
  titleMissing: ['paneA11yTitle', 'paneA11yTitleWhy'],
  titleDuplicate: ['paneA11yTitleTwice', 'paneA11yTitleTwiceWhy'],
  readingOrder: ['paneA11yOrder', 'paneA11yOrderWhy'],
  sectionName: ['paneA11ySection', 'paneA11ySectionWhy'],
  sectionDuplicate: ['paneA11ySectionTwice', 'paneA11ySectionTwiceWhy'],
}

export interface A11yFixes {
  /** goes there, and selects the object it is about */
  show: (issue: A11yIssue) => void
  describe: (issue: A11yIssue, text: string) => void
  decorate: (issue: A11yIssue) => void
  readable: (issue: A11yIssue) => void
  header: (issue: A11yIssue, side: 'firstRow' | 'firstCol') => void
  addTitle: (issue: A11yIssue, text: string, hidden: boolean) => void
  editTitle: (issue: A11yIssue) => void
  openOrder: () => void
  renameSection: (issue: A11yIssue, name: string) => void
}

interface Props {
  /** null while the deck is read for the first time */
  issues: A11yIssue[] | null
  slideIndex: number
  fixes: A11yFixes
  onCollapse: () => void
}

export function AccessibilityPane({ issues, slideIndex, fixes, onCollapse }: Props) {
  const { t } = useI18n()
  const [wholeDeck, setWholeDeck] = useState(true)
  const [open, setOpen] = useState<A11yRule | null>(null)
  const [at, setAt] = useState(0)
  const seen = (issues ?? []).filter((i) => wholeDeck || i.slideIndex === slideIndex)
  const of = (rule: A11yRule) => seen.filter((i) => i.rule === rule)
  const found = open ? of(open) : []
  // what was fixed is gone from the list: the next one has its place
  const place = Math.min(at, Math.max(0, found.length - 1))
  // the slide follows the card to it, but only when it was the card that changed the deck
  const fixing = useRef(false)
  const now = found[place]
  const nowKey = now && `${now.slideIndex}/${now.sourceId ?? now.sectionId ?? ''}`
  useEffect(() => {
    if (!fixing.current) return
    fixing.current = false
    if (now) fixes.show(now)
  }, [issues])
  const fixed =
    <A extends unknown[]>(run: (...args: A) => void) =>
    (...args: A) => {
      fixing.current = true
      run(...args)
    }
  const cardFixes: A11yFixes = {
    ...fixes,
    describe: fixed(fixes.describe),
    decorate: fixed(fixes.decorate),
    readable: fixed(fixes.readable),
    header: fixed(fixes.header),
    addTitle: fixed(fixes.addTitle),
    renameSection: fixed(fixes.renameSection),
  }
  const goTo = (list: A11yIssue[], n: number) => {
    setAt(n)
    if (list[n]) fixes.show(list[n])
  }
  const toggle = (rule: A11yRule) => {
    if (open === rule) return setOpen(null)
    setOpen(rule)
    const list = of(rule)
    // the page in view first
    goTo(
      list,
      Math.max(
        0,
        list.findIndex((i) => i.slideIndex >= slideIndex),
      ),
    )
  }

  return (
    <aside className="comments-pane a11y-pane" aria-label={t('paneA11yPane')}>
      <div className="ai-panel-header">
        <span className="ai-panel-title">{t('paneA11yPane')}</span>
        <div className="ai-panel-header-actions">
          <button
            className="ai-header-btn"
            onClick={onCollapse}
            data-tip={t('paneA11yCollapse')}
            aria-label={t('paneA11yCollapse')}
          >
            <IconSidebarCollapse size={15} />
          </button>
        </div>
      </div>
      <div className="comments-scope" role="group">
        {[false, true].map((all) => (
          <button
            key={String(all)}
            className={`comments-scope-btn${wholeDeck === all ? ' active' : ''}`}
            aria-pressed={wholeDeck === all}
            onClick={() => setWholeDeck(all)}
          >
            {all ? t('paneCommentsScopeAll') : t('paneCommentsScopePage')}
          </button>
        ))}
      </div>
      <div className="comments-list a11y-list">
        {issues && !seen.length && (
          <div className="comments-empty">
            <p>{t('paneA11yNone')}</p>
          </div>
        )}
        {issues &&
          A11Y_RULES.map((rule) => {
            const count = of(rule).length
            const expanded = open === rule && count > 0
            return (
              <section key={rule} className={`a11y-rule${expanded ? ' open' : ''}`}>
                <button
                  className="a11y-rule-head"
                  aria-expanded={count ? expanded : undefined}
                  disabled={!count}
                  onClick={() => toggle(rule)}
                >
                  <span className="a11y-rule-name">{t(LABELS[rule][0])}</span>
                  {count ? <span className="a11y-count">{count}</span> : <IconCheck size={14} />}
                </button>
                {expanded && (
                  <Finding
                    key={`${rule}/${nowKey}`}
                    issue={now!}
                    why={t(LABELS[rule][1])}
                    place={place}
                    count={found.length}
                    onGo={(n) => goTo(found, n)}
                    fixes={cardFixes}
                  />
                )}
              </section>
            )
          })}
        {issues && <p className="a11y-note">{t('paneA11yNote')}</p>}
      </div>
    </aside>
  )
}

function Finding({
  issue,
  why,
  place,
  count,
  onGo,
  fixes,
}: {
  issue: A11yIssue
  why: string
  place: number
  count: number
  onGo: (n: number) => void
  fixes: A11yFixes
}) {
  const { t } = useI18n()
  const { rule } = issue
  const [text, setText] = useState(rule.startsWith('section') ? (issue.name ?? '') : '')
  const [offSlide, setOffSlide] = useState(false)
  const where = t('paneCommentsPageHeading', { n: issue.slideIndex + 1 })

  const field = (label: string, save: (value: string) => void, action: string, long = false) => {
    const value = text.trim()
    const submit = () => value && value !== issue.name && save(value)
    const common = {
      value: text,
      placeholder: label,
      'aria-label': label,
      onChange: (e: { target: { value: string } }) => setText(e.target.value),
      onKeyDown: (e: React.KeyboardEvent) => {
        // the keys of the slide are not for what is typed here
        e.stopPropagation()
        if (e.key !== 'Enter' || (long && e.shiftKey) || e.nativeEvent.isComposing) return
        e.preventDefault()
        submit()
      },
    }
    return (
      <>
        {long ? <textarea rows={3} {...common} /> : <input type="text" {...common} />}
        <button className="btn-primary" disabled={!value || value === issue.name} onClick={submit}>
          {action}
        </button>
      </>
    )
  }
  const button = (label: string, run: () => void) => (
    <button className="selection-pane-btn" onClick={run}>
      {label}
    </button>
  )

  return (
    <div className="a11y-card">
      <div className="a11y-where">
        <button className="a11y-place" onClick={() => fixes.show(issue)}>
          {issue.name ? `${where} · ${issue.name}` : where}
        </button>
        {count > 1 && (
          <span className="a11y-steps">
            <button
              aria-label={t('paneA11yPrev')}
              data-tip={t('paneA11yPrev')}
              onClick={() => onGo((place + count - 1) % count)}
            >
              ‹
            </button>
            {`${place + 1}/${count}`}
            <button
              aria-label={t('paneA11yNext')}
              data-tip={t('paneA11yNext')}
              onClick={() => onGo((place + 1) % count)}
            >
              ›
            </button>
          </span>
        )}
      </div>
      <p className="a11y-why">
        {issue.ratio ? `${t('paneA11yRatio', { n: String(issue.ratio) })} ` : ''}
        {why}
      </p>
      <div className="a11y-fix">
        {rule === 'altMissing' && (
          <>
            {field(t('paneA11yAltHint'), (v) => fixes.describe(issue, v), t('paneA11ySave'), true)}
            {button(t('paneA11yDecorative'), () => fixes.decorate(issue))}
          </>
        )}
        {rule === 'contrast' &&
          issue.readable &&
          button(t('paneA11yReadable'), () => fixes.readable(issue))}
        {rule === 'tableHeader' && (
          <>
            {button(t('paneA11yFirstRow'), () => fixes.header(issue, 'firstRow'))}
            {button(t('paneA11yFirstCol'), () => fixes.header(issue, 'firstCol'))}
          </>
        )}
        {rule === 'titleMissing' && !issue.sourceId && (
          <>
            <label className="a11y-check">
              <input
                type="checkbox"
                checked={offSlide}
                onChange={(e) => setOffSlide(e.target.checked)}
              />
              {t('paneA11yTitleHidden')}
            </label>
            {field(
              t('paneA11yTitleHint'),
              (v) => fixes.addTitle(issue, v, offSlide),
              t('paneA11yTitleAdd'),
            )}
          </>
        )}
        {(rule === 'titleDuplicate' || (rule === 'titleMissing' && issue.sourceId)) &&
          button(t('paneA11yTitleEdit'), () => fixes.editTitle(issue))}
        {rule === 'readingOrder' && button(t('paneA11yOrderOpen'), fixes.openOrder)}
        {rule.startsWith('section') &&
          field(t('paneA11ySectionHint'), (v) => fixes.renameSection(issue, v), t('paneA11ySave'))}
      </div>
    </div>
  )
}
