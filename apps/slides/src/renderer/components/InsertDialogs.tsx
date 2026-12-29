/**
 * The Insert tab's three dialogs: hyperlink / header & footer / equation.
 * Reuses SettingsModal's .modal-backdrop/.modal styles.
 */
import React, { useMemo, useState } from 'react'
import { latexToOmml, ommlToMathML } from '@genoffice/docx-engine/math'
import { Check, DialogCard, DialogTabs } from './dialog-parts'
import { useModalDialog } from './modal-dialog'
import { Dropdown } from '@genoffice/ui'
import type { LinkTargetOp, PageHeaderFooter } from '../../shared/ipc'
import { EQUATION_GALLERY } from '../insert-presets'
import { useI18n } from '../i18n/locale'

// ── Hyperlink ─────────────────────────────────────────────────────────────

interface LinkDialogProps {
  /** Current link (for display; null = none) */
  initial: LinkTargetOp | null
  /** Document page count (page-jump dropdown) */
  slideCount: number
  currentSlide: number
  onApply: (target: LinkTargetOp | null) => void
  onClose: () => void
}

export function LinkDialog({
  initial,
  slideCount,
  currentSlide,
  onApply,
  onClose,
}: LinkDialogProps) {
  const { titleId, dialogProps } = useModalDialog(onClose)
  const { t } = useI18n()
  const [mode, setMode] = useState<'url' | 'slide'>(initial?.kind === 'slide' ? 'slide' : 'url')
  const [url, setUrl] = useState(initial?.kind === 'url' ? initial.url : 'https://')
  const [slideIndex, setSlideIndex] = useState(
    initial?.kind === 'slide' ? initial.slideIndex : (currentSlide + 1) % Math.max(slideCount, 1),
  )

  const apply = () => {
    if (mode === 'url') {
      const trimmed = url.trim()
      if (!trimmed || trimmed === 'https://') return
      onApply({ kind: 'url', url: trimmed })
    } else {
      onApply({ kind: 'slide', slideIndex })
    }
  }

  return (
    // data-keep-edit: opening over a text-edit session must not commit it — the run-level
    // link applies to the saved editor selection after the dialog closes
    <div className="modal-backdrop" data-keep-edit="" onClick={onClose}>
      <div className="modal" {...dialogProps} onClick={(e) => e.stopPropagation()}>
        <h2 id={titleId}>{t('ribbonDlgHyperlink')}</h2>
        <div className="dlg-radio-row">
          <label className="dlg-radio">
            <input type="radio" checked={mode === 'url'} onChange={() => setMode('url')} />
            {t('ribbonDlgWebAddress')}
          </label>
          <label className="dlg-radio">
            <input type="radio" checked={mode === 'slide'} onChange={() => setMode('slide')} />
            {t('ribbonDlgPlaceInDoc')}
          </label>
        </div>
        {mode === 'url' ? (
          <label>
            {t('ribbonDlgAddress')}
            <input
              type="text"
              value={url}
              autoFocus
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && apply()}
              placeholder="https://example.com"
            />
          </label>
        ) : (
          <label>
            {t('ribbonDlgGoTo')}
            <Dropdown
              value={String(slideIndex)}
              ariaLabel={t('ribbonDlgGoTo')}
              options={Array.from({ length: slideCount }, (_, i) => ({
                value: String(i),
                label:
                  t('ribbonSlideN', { n: i + 1 }) +
                  (i === currentSlide ? t('ribbonCurrentSlideSuffix') : ''),
              }))}
              onPick={(v) => setSlideIndex(Number(v))}
            />
          </label>
        )}
        <div className="modal-actions">
          {initial && (
            <button className="dlg-danger" onClick={() => onApply(null)}>
              {t('ribbonRemoveLink')}
            </button>
          )}
          <button onClick={onClose}>{t('ribbonCancel')}</button>
          <button className="primary" onClick={apply}>
            {t('ribbonOk')}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Header & footer ───────────────────────────────────────────────────────

interface HeaderFooterDialogProps {
  /** what the current slide shows, and the pages of notes and handouts */
  initial: {
    footer: string | null
    slideNum: boolean
    date: string | null
    pages: PageHeaderFooter | null
  }
  onApply: (opts: {
    footer: string | null
    slideNum: boolean
    date: string | null
    dateAuto: boolean
  }) => void
  onApplyPages: (settings: PageHeaderFooter) => void
  onClose: () => void
}

type HfTab = 'slide' | 'pages'
/** One tab as it stands: the check of each part, and its text */
interface HfForm {
  date: boolean
  dateAuto: boolean
  dateText: string
  number: boolean
  header: boolean
  headerText: string
  footer: boolean
  footerText: string
}

export function HeaderFooterDialog({
  initial,
  onApply,
  onApplyPages,
  onClose,
}: HeaderFooterDialogProps) {
  const { t } = useI18n()
  const { pages } = initial
  const [tab, setTab] = useState<HfTab>('slide')
  const [forms, setForms] = useState<Record<HfTab, HfForm>>(() => {
    const today = new Date().toLocaleDateString()
    const form = { dateAuto: true, dateText: today, header: false, headerText: '' }
    return {
      slide: {
        ...form,
        date: !!initial.date,
        dateText: initial.date ?? today,
        number: initial.slideNum,
        footer: !!initial.footer,
        footerText: initial.footer ?? '',
      },
      pages: {
        date: !!pages && pages.date !== null,
        dateAuto: pages?.date == null || !!pages.dateAuto,
        dateText: (!pages?.dateAuto && pages?.date) || today,
        number: pages?.pageNumber ?? true,
        header: !!pages && pages.header !== null,
        headerText: pages?.header ?? '',
        footer: !!pages && pages.footer !== null,
        footerText: pages?.footer ?? '',
      },
    }
  })
  const form = forms[tab]
  const set = (patch: Partial<HfForm>) =>
    setForms((was) => ({ ...was, [tab]: { ...was[tab], ...patch } }))

  const apply = () => {
    const text = (on: boolean, value: string) => (on ? value.trim() : null)
    if (tab === 'slide')
      return onApply({
        footer: text(form.footer, form.footerText) || null,
        slideNum: form.number,
        date: text(form.date, form.dateText) || null,
        dateAuto: form.dateAuto,
      })
    const auto = form.date && form.dateAuto
    onApplyPages({
      header: text(form.header, form.headerText),
      footer: text(form.footer, form.footerText),
      date: auto ? '' : text(form.date, form.dateText),
      ...(auto ? { dateAuto: true } : {}),
      pageNumber: form.number,
    })
  }
  const field = (value: string, onChange: (text: string) => void, label: string, hint?: string) => (
    <input
      type="text"
      value={value}
      aria-label={label}
      placeholder={hint}
      onChange={(e) => onChange(e.target.value)}
    />
  )

  const parts = (
    <>
      <Check
        label={t('ribbonDlgDateTime')}
        checked={form.date}
        onChange={(date) => set({ date })}
      />
      {form.date && (
        <div className="dlg-indent">
          <Check
            label={t('ribbonDlgAutoUpdate')}
            checked={form.dateAuto}
            onChange={(dateAuto) => set({ dateAuto })}
          />
          {field(
            form.dateText,
            (dateText) => set({ dateText }),
            t('ribbonDlgDateTime'),
            t('ribbonDlgDateExample'),
          )}
        </div>
      )}
      {tab === 'pages' && (
        <Check
          label={t('appMasterPhHeader')}
          checked={form.header}
          onChange={(header) => set({ header })}
        />
      )}
      {tab === 'pages' && form.header && (
        <div className="dlg-indent">
          {field(form.headerText, (headerText) => set({ headerText }), t('appMasterPhHeader'))}
        </div>
      )}
      <Check
        label={t(tab === 'slide' ? 'ribbonDlgSlideNum' : 'appMasterPhPageNumber')}
        checked={form.number}
        onChange={(number) => set({ number })}
      />
      <Check
        label={t('ribbonDlgFooter')}
        checked={form.footer}
        onChange={(footer) => set({ footer })}
      />
      {form.footer && (
        <div className="dlg-indent">
          {field(
            form.footerText,
            (footerText) => set({ footerText }),
            t('ribbonDlgFooter'),
            t('ribbonDlgFooterPlaceholder'),
          )}
        </div>
      )}
    </>
  )
  return (
    <DialogCard
      title={t('ribbonDlgHeaderFooter')}
      ok={t('ribbonApplyToAllBtn')}
      onOk={apply}
      onClose={onClose}
    >
      <DialogTabs
        tabs={[
          ['slide', t('ribbonDlgHfTabSlide')],
          ['pages', t('ribbonDlgHfTabNotes')],
        ]}
        value={tab}
        onPick={setTab}
      >
        {parts}
      </DialogTabs>
    </DialogCard>
  )
}

// ── Equation ───────────────────────────────────────────────────────

/** The formula as MathML, or why it cannot be written. */
function drawnMath(latex: string): { mathml: string } | { error: string } | null {
  if (!latex.trim()) return null
  try {
    return { mathml: ommlToMathML(`<m:oMath>${latexToOmml(latex)}</m:oMath>`) }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

const Formula = ({ latex }: { latex: string }) => {
  const drawn = drawnMath(latex)
  // MathML this app makes itself, out of text that is escaped on the way
  return drawn && 'mathml' in drawn ? (
    <span className="eq-preview" dangerouslySetInnerHTML={{ __html: drawn.mathml }} />
  ) : null
}

export function EquationDialog({
  initial = '',
  onInsert,
  onClose,
}: {
  /** the formula of the equation being changed; left out for a new one */
  initial?: string
  onInsert: (latex: string) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const [latex, setLatex] = useState(initial)
  const drawn = useMemo(() => drawnMath(latex), [latex])
  return (
    <DialogCard
      className="modal-wide"
      title={t(initial ? 'ribbonDlgEditEquation' : 'ribbonDlgInsertEquation')}
      onClose={onClose}
      onOk={() => onInsert(latex.trim())}
      ok={initial ? undefined : t('ribbonInsert')}
      okDisabled={!drawn || !('mathml' in drawn)}
    >
      <div className="eq-gallery">
        {EQUATION_GALLERY.map((eq) => (
          <button
            key={eq.latex}
            type="button"
            className="eq-item"
            onClick={() => setLatex(eq.latex)}
          >
            <Formula latex={eq.latex} />
            <span className="eq-label">{eq.label}</span>
          </button>
        ))}
      </div>
      <label>
        {t('ribbonDlgEquationLabel')}
        <input
          type="text"
          autoFocus
          spellCheck={false}
          value={latex}
          onChange={(e) => setLatex(e.target.value)}
          placeholder={t('ribbonDlgEquationPlaceholder')}
        />
      </label>
      <div className="eq-live" aria-live="polite">
        {drawn && 'error' in drawn ? (
          <span className="dlg-note">{drawn.error}</span>
        ) : (
          <Formula latex={latex} />
        )}
      </div>
    </DialogCard>
  )
}

// ── Insert table (explicit size beyond the 8×10 hover grid) ──────────────

const MAX_TABLE_SIDE = 50

export function TableInsertDialog({
  onInsert,
  onClose,
}: {
  onInsert: (rows: number, cols: number) => void
  onClose: () => void
}) {
  const { titleId, dialogProps } = useModalDialog(onClose)
  const { t } = useI18n()
  const [cols, setCols] = useState(5)
  const [rows, setRows] = useState(2)

  const insert = () => onInsert(rows, cols)

  const countInput = (label: string, value: number, set: (v: number) => void, focus = false) => (
    <label>
      {label}
      <input
        type="number"
        min={1}
        max={MAX_TABLE_SIDE}
        value={value}
        autoFocus={focus}
        onChange={(e) => {
          const v = Math.round(Number(e.target.value))
          set(Number.isFinite(v) ? Math.min(MAX_TABLE_SIDE, Math.max(1, v)) : 1)
        }}
        onKeyDown={(e) => e.key === 'Enter' && insert()}
      />
    </label>
  )

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" {...dialogProps} onClick={(e) => e.stopPropagation()}>
        <h2 id={titleId}>{t('ribbonTableInsertDialog')}</h2>
        <div className="dlg-two-col">
          {countInput(t('ribbonTableColsLabel'), cols, setCols, true)}
          {countInput(t('ribbonTableRowsLabel'), rows, setRows)}
        </div>
        <div className="modal-actions">
          <button onClick={onClose}>{t('ribbonCancel')}</button>
          <button className="primary" onClick={insert}>
            {t('ribbonOk')}
          </button>
        </div>
      </div>
    </div>
  )
}
