/** Font…, Paragraph… and Columns…: the dialogs of the Home tab's text groups. */
import { useState } from 'react'
import { Dropdown } from '@genoffice/ui'
import { useI18n, type StringKey } from '../i18n/locale'
import { useFontOptions } from '../font-options'
import {
  BREAK_SWITCHES,
  DEFAULT_KERN_PT,
  DEFAULT_SPECIAL_EMU,
  SCRIPT_OFFSET,
  fontDialogPatch,
  indentEntriesValid,
  lengthEntry,
  lineAtFor,
  paragraphDialogPatch,
  scriptOf,
  type ColumnsValues,
  type FontCap,
  type FontDialogPatch,
  type FontDialogValues,
  type FontScript,
  type FontSpacing,
  type FontStrike,
  type FontStyle,
  type LineSpacingRule,
  type ParaAlign,
  type ParagraphDialogPatch,
  type ParagraphDialogValues,
  type SpecialIndent,
} from '../text-dialogs'
import { ColorWell } from './ColorWell'
import { Check, DialogCard, DialogTabs, StepField, stepNumber, useLengths } from './dialog-parts'

const FONT_STYLES = [
  ['regular', 'ribbonTdRegular'],
  ['italic', 'ribbonItalic'],
  ['bold', 'ribbonBold'],
  ['boldItalic', 'ribbonTdBoldItalic'],
] as const satisfies ReadonlyArray<readonly [FontStyle, StringKey]>
const FONT_SPACINGS = [
  ['normal', 'ribbonTdSpacingNormal'],
  ['expanded', 'ribbonTdSpacingExpanded'],
  ['condensed', 'ribbonTdSpacingCondensed'],
] as const satisfies ReadonlyArray<readonly [FontSpacing, StringKey]>
/** a:rPr u, in the order PowerPoint lists it */
const UNDERLINES = [
  ['none', 'ribbonTdSpecialNone'],
  ['sng', 'ribbonTdUlSng'],
  ['dbl', 'ribbonTdUlDbl'],
  ['heavy', 'ribbonTdUlHeavy'],
  ['dotted', 'ribbonTdUlDotted'],
  ['dottedHeavy', 'ribbonTdUlDottedHeavy'],
  ['dash', 'ribbonTdUlDash'],
  ['dashHeavy', 'ribbonTdUlDashHeavy'],
  ['dashLong', 'ribbonTdUlDashLong'],
  ['dashLongHeavy', 'ribbonTdUlDashLongHeavy'],
  ['dotDash', 'ribbonTdUlDotDash'],
  ['dotDashHeavy', 'ribbonTdUlDotDashHeavy'],
  ['dotDotDash', 'ribbonTdUlDotDotDash'],
  ['dotDotDashHeavy', 'ribbonTdUlDotDotDashHeavy'],
  ['wavy', 'ribbonTdUlWavy'],
  ['wavyHeavy', 'ribbonTdUlWavyHeavy'],
  ['wavyDbl', 'ribbonTdUlWavyDbl'],
] as const satisfies ReadonlyArray<readonly [string, StringKey]>
const ALIGNS = [
  ['left', 'ribbonTdAlignLeft'],
  ['center', 'ribbonTdAlignCenter'],
  ['right', 'ribbonTdAlignRight'],
  ['justify', 'ribbonTdAlignJustify'],
  ['dist', 'ribbonTdAlignDist'],
] as const satisfies ReadonlyArray<readonly [ParaAlign, StringKey]>
const SPECIALS = [
  ['none', 'ribbonTdSpecialNone'],
  ['firstLine', 'ribbonTdSpecialFirstLine'],
  ['hanging', 'ribbonTdSpecialHanging'],
] as const satisfies ReadonlyArray<readonly [SpecialIndent, StringKey]>
const LINE_RULES = [
  ['single', 'ribbonTdLineSingle'],
  ['onePointFive', 'ribbonTdLine15'],
  ['double', 'ribbonTdLineDouble'],
  ['exactly', 'ribbonTdLineExactly'],
  ['multiple', 'ribbonTdLineMultiple'],
] as const satisfies ReadonlyArray<readonly [LineSpacingRule, StringKey]>
const BREAK_LABELS = {
  eaLnBrk: 'ribbonTdEaRules',
  latinLnBrk: 'ribbonTdBreakWords',
  hangingPunct: 'ribbonTdHangingPunct',
} as const satisfies Record<(typeof BREAK_SWITCHES)[number], StringKey>

const DASHES: Record<string, string> = {
  dotted: '1.5 2.5',
  dash: '5 3',
  dashLong: '10 4',
  dotDash: '7 3 1.5 3',
  dotDotDash: '7 3 1.5 3 1.5 3',
}

/** A stretch of the line, as it is drawn under text. */
function UnderlineSample({ kind }: { kind: string }) {
  const base = kind.replace(/(Heavy|Dbl)$/, '')
  const width = /heavy$/i.test(kind) ? 2.4 : 1.2
  const line = (y: number) =>
    base === 'wavy' ? (
      <path key={y} d={`M0 ${y}${' q 3 -3.5 6 0 t 6 0'.repeat(9)}`} strokeWidth={width} />
    ) : (
      <path key={y} d={`M0 ${y} H104`} strokeWidth={width} strokeDasharray={DASHES[base]} />
    )
  return (
    <svg width="104" height="12" viewBox="0 0 104 12" fill="none" stroke="currentColor" aria-hidden>
      {(/dbl$/i.test(kind) ? [4, 8] : [6]).map(line)}
    </svg>
  )
}

export function FontDialog({
  initial,
  onApply,
  onClose,
}: {
  initial: FontDialogValues
  onApply: (patch: FontDialogPatch) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const [tab, setTab] = useState<'font' | 'spacing'>('font')
  const [v, setV] = useState(initial)
  const set = (part: Partial<FontDialogValues>) => setV((cur) => ({ ...cur, ...part }))
  const latinFonts = useFontOptions({ shown: v.family })
  const asianFonts = useFontOptions({ shown: v.asianFamily, hangulFirst: true })
  const cap = (kind: Exclude<FontCap, 'none'>, label: string) => (
    <Check
      label={label}
      checked={v.cap === '' ? null : v.cap === kind}
      onChange={(on) => set({ cap: on ? kind : 'none' })}
    />
  )
  const strike = (kind: Exclude<FontStrike, 'none'>, label: string) => (
    <Check
      label={label}
      checked={v.strike === '' ? null : v.strike === kind}
      onChange={(on) => set({ strike: on ? kind : 'none' })}
    />
  )
  const shownScript = scriptOf(v.offset)
  const script = (kind: Exclude<FontScript, 'none'>, label: string) => (
    <Check
      label={label}
      checked={shownScript === '' ? null : shownScript === kind}
      onChange={(on) => set({ offset: String(SCRIPT_OFFSET[on ? kind : 'none']) })}
    />
  )
  const noUnderline = v.underlineStyle === 'none'

  return (
    <DialogCard
      title={t('ribbonTdFontTitle')}
      onClose={onClose}
      onOk={() => onApply(fontDialogPatch(initial, v))}
    >
      <DialogTabs
        tabs={[
          ['font', t('ribbonTdFontTitle')],
          ['spacing', t('ribbonTdCharSpacing')],
        ]}
        value={tab}
        onPick={setTab}
      >
        {tab === 'font' ? (
          <>
            <div className="dlg-two-col">
              <label>
                {t('ribbonTdLatinFont')}
                <Dropdown
                  value={v.family}
                  ariaLabel={t('ribbonTdLatinFont')}
                  options={latinFonts}
                  onPick={(family) => set({ family })}
                />
              </label>
              <label>
                {t('ribbonTdAsianFont')}
                <Dropdown
                  value={v.asianFamily}
                  ariaLabel={t('ribbonTdAsianFont')}
                  options={asianFonts}
                  onPick={(asianFamily) => set({ asianFamily })}
                />
              </label>
            </div>
            <div className="dlg-two-col">
              <label>
                {t('ribbonTdFontStyle')}
                <Dropdown
                  value={v.style}
                  ariaLabel={t('ribbonTdFontStyle')}
                  options={FONT_STYLES.map(([value, key]) => ({ value, label: t(key) }))}
                  onPick={(style) => set({ style: style as FontStyle })}
                />
              </label>
              <StepField
                label={t('ribbonTdSize')}
                value={v.size}
                onChange={(size) => set({ size })}
                step={(dir) => stepNumber(v.size, dir, { min: 1, max: 4000, from: 18 })}
              />
            </div>
            <div className="dlg-two-col">
              <label>
                {t('ribbonTdUnderlineStyle')}
                <Dropdown
                  value={v.underlineStyle}
                  ariaLabel={t('ribbonTdUnderlineStyle')}
                  options={UNDERLINES.map(([value, key]) => ({
                    value,
                    label: t(key),
                    ...(value === 'none' ? {} : { render: <UnderlineSample kind={value} /> }),
                  }))}
                  onPick={(underlineStyle) => set({ underlineStyle })}
                />
              </label>
              <div className="dlg-two-col">
                <label>
                  {t('ribbonTdFontColor')}
                  <ColorWell
                    label={t('ribbonTdFontColor')}
                    value={v.color ?? 'transparent'}
                    onPick={(color) => set({ color })}
                  />
                </label>
                <label>
                  {t('ribbonTdUnderlineColor')}
                  <ColorWell
                    label={t('ribbonTdUnderlineColor')}
                    disabled={noUnderline}
                    value={
                      v.underlineColor === '' ? (v.color ?? '#000000') : (v.underlineColor ?? '')
                    }
                    onPick={(underlineColor) => set({ underlineColor })}
                    auto={{
                      label: t('ribbonTdAutomatic'),
                      onPick: () => set({ underlineColor: '' }),
                    }}
                  />
                </label>
              </div>
            </div>
            <fieldset className="dlg-group">
              <legend>{t('ribbonTdEffects')}</legend>
              <div className="dlg-check-grid">
                {strike('single', t('ribbonStrikethrough'))}
                {cap('small', t('ribbonTdSmallCaps'))}
                {strike('double', t('ribbonTdDoubleStrike'))}
                {cap('all', t('ribbonTdAllCaps'))}
                {script('super', t('ribbonSuperscript'))}
                {script('sub', t('ribbonSubscript'))}
              </div>
              <StepField
                label={t('ribbonTdOffset')}
                value={v.offset === '' ? '' : `${v.offset}%`}
                onChange={(text) => set({ offset: text.replace('%', '').trim() })}
                step={(dir) => stepNumber(v.offset, dir, { min: -100, max: 100 })}
              />
            </fieldset>
          </>
        ) : (
          <>
            <div className="dlg-two-col">
              <label>
                {t('ribbonTdCharSpacingLabel')}
                <Dropdown
                  value={v.spacing}
                  ariaLabel={t('ribbonTdCharSpacingLabel')}
                  options={FONT_SPACINGS.map(([value, key]) => ({ value, label: t(key) }))}
                  onPick={(spacing) =>
                    set({
                      spacing: spacing as FontSpacing,
                      spacingBy: spacing === 'normal' ? '' : v.spacingBy || '1',
                    })
                  }
                />
              </label>
              <StepField
                label={t('ribbonTdSpacingBy')}
                disabled={!v.spacing || v.spacing === 'normal'}
                value={v.spacingBy}
                onChange={(spacingBy) => set({ spacingBy })}
                step={(dir) => stepNumber(v.spacingBy, dir * 0.1, { min: 0, max: 4000 })}
              />
            </div>
            <div className="dlg-kerning">
              <Check
                label={t('ribbonTdKerning')}
                checked={v.kerning === '' ? null : v.kerning}
                onChange={(kerning) =>
                  set({ kerning, kernFrom: v.kernFrom || String(DEFAULT_KERN_PT) })
                }
              />
              <StepField
                bare
                label={t('ribbonTdKerning')}
                disabled={v.kerning !== true}
                value={v.kernFrom}
                onChange={(kernFrom) => set({ kernFrom })}
                step={(dir) => stepNumber(v.kernFrom, dir, { min: 1, max: 1000 })}
              />
              {t('ribbonTdKerningFrom')}
            </div>
          </>
        )}
      </DialogTabs>
    </DialogCard>
  )
}

export function ParagraphDialog({
  initial,
  onApply,
  onClose,
}: {
  initial: ParagraphDialogValues
  onApply: (patch: ParagraphDialogPatch) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const { show, parse, step } = useLengths()
  const [tab, setTab] = useState<'spacing' | 'typography'>('spacing')
  const [v, setV] = useState(initial)
  const set = (part: Partial<ParagraphDialogValues>) => setV((cur) => ({ ...cur, ...part }))
  // typed lengths are kept as text until they parse, so a half-typed value is not rewritten
  const [beforeText, setBeforeText] = useState(() => show(initial.beforeTextEmu))
  const [by, setBy] = useState(() => (initial.byEmu ? show(initial.byEmu) : ''))
  const before = lengthEntry(beforeText, show(initial.beforeTextEmu), initial.beforeTextEmu, parse)
  const byEmu = lengthEntry(by, initial.byEmu ? show(initial.byEmu) : '', initial.byEmu, parse)
  const special = v.special !== '' && v.special !== 'none'
  const fixedAt = v.line === 'multiple' || v.line === 'exactly'
  const points = (key: 'before' | 'after', label: string) => (
    <StepField
      label={label}
      value={v[key]}
      onChange={(text) => set({ [key]: text })}
      step={(dir) => stepNumber(v[key], dir * 6, { min: 0, max: 1584 })}
    />
  )

  return (
    <DialogCard
      title={t('ribbonTdParagraphTitle')}
      onClose={onClose}
      okDisabled={!indentEntriesValid(before, v.special, byEmu)}
      onOk={() => onApply(paragraphDialogPatch(initial, { ...v, beforeTextEmu: before, byEmu }))}
    >
      <DialogTabs
        tabs={[
          ['spacing', t('ribbonTdIndentSpacing')],
          ['typography', t('ribbonTdAsianTypography')],
        ]}
        value={tab}
        onPick={setTab}
      >
        {tab === 'spacing' ? (
          <>
            <div className="dlg-two-col">
              <label>
                {t('ribbonTdAlignment')}
                <Dropdown
                  value={v.align}
                  ariaLabel={t('ribbonTdAlignment')}
                  options={ALIGNS.map(([value, key]) => ({ value, label: t(key) }))}
                  onPick={(align) => set({ align: align as ParaAlign })}
                />
              </label>
              <span />
            </div>
            <fieldset className="dlg-group">
              <legend>{t('ribbonTdIndentation')}</legend>
              <div className="dlg-three-col">
                <StepField
                  label={t('ribbonTdBeforeText')}
                  value={beforeText}
                  invalid={Number.isNaN(before)}
                  onChange={setBeforeText}
                  step={(dir) => step(beforeText, dir)}
                />
                <label>
                  {t('ribbonTdSpecial')}
                  <Dropdown
                    value={v.special}
                    ariaLabel={t('ribbonTdSpecial')}
                    options={SPECIALS.map(([value, key]) => ({ value, label: t(key) }))}
                    onPick={(picked) => {
                      set({ special: picked as SpecialIndent })
                      if (picked !== 'none' && !by) setBy(show(DEFAULT_SPECIAL_EMU))
                    }}
                  />
                </label>
                <StepField
                  label={t('ribbonTdBy')}
                  disabled={!special}
                  value={special ? by : ''}
                  invalid={special && Number.isNaN(byEmu)}
                  onChange={setBy}
                  step={(dir) => step(by, dir)}
                />
              </div>
            </fieldset>
            <fieldset className="dlg-group">
              <legend>{t('ribbonTdSpacing')}</legend>
              <div className="dlg-two-col">
                {points('before', t('ribbonTdBefore'))}
                <label>
                  {t('ribbonTdLineSpacing')}
                  <Dropdown
                    value={v.line}
                    ariaLabel={t('ribbonTdLineSpacing')}
                    options={LINE_RULES.map(([value, key]) => ({ value, label: t(key) }))}
                    onPick={(picked) => {
                      const line = picked as LineSpacingRule
                      set({ line, at: lineAtFor(line, initial) })
                    }}
                  />
                </label>
              </div>
              <div className="dlg-two-col">
                {points('after', t('ribbonTdAfter'))}
                <StepField
                  label={t('ribbonTdLineAt')}
                  disabled={!fixedAt}
                  value={fixedAt ? v.at : ''}
                  onChange={(at) => set({ at })}
                  step={(dir) =>
                    v.line === 'multiple'
                      ? stepNumber(v.at, dir * 0.1, { min: 0.1, max: 9.99 })
                      : stepNumber(v.at, dir, { min: 0, max: 1584 })
                  }
                />
              </div>
            </fieldset>
          </>
        ) : (
          <>
            {BREAK_SWITCHES.map((key) => (
              <Check
                key={key}
                label={t(BREAK_LABELS[key])}
                checked={v[key]}
                onChange={(on) => set({ [key]: on })}
              />
            ))}
            <p className="dlg-help">{t('ribbonTdTypographyNote')}</p>
          </>
        )}
      </DialogTabs>
    </DialogCard>
  )
}

const MAX_COLUMNS = 16

export function ColumnsDialog({
  initial,
  onApply,
  onClose,
}: {
  initial: ColumnsValues
  onApply: (cols: ColumnsValues) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const { show, parse, step } = useLengths()
  const [count, setCount] = useState(String(initial.count))
  const [gap, setGap] = useState(() => show(initial.gapEmu))
  const n = Number(count)
  const countOk = Number.isInteger(n) && n >= 1 && n <= MAX_COLUMNS
  const gapEmu = gap === show(initial.gapEmu) ? initial.gapEmu : parse(gap)
  const gapOk = gapEmu !== null && gapEmu >= 0

  return (
    <DialogCard
      title={t('ribbonTdColumns')}
      onClose={onClose}
      okDisabled={!countOk || !gapOk}
      onOk={() => gapOk && onApply({ count: n, gapEmu })}
    >
      <div className="dlg-two-col">
        <StepField
          label={t('ribbonTdColNumber')}
          value={count}
          autoFocus
          invalid={!countOk}
          onChange={setCount}
          step={(dir) => stepNumber(count, dir, { min: 1, max: MAX_COLUMNS, from: 1 })}
        />
        <StepField
          label={t('ribbonTdColSpacing')}
          value={gap}
          invalid={!gapOk}
          onChange={setGap}
          step={(dir) => step(gap, dir)}
        />
      </div>
    </DialogCard>
  )
}
