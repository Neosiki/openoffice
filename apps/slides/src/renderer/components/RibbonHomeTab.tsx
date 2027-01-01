/** Home tab of the slides ribbon. Extracted from Ribbon.tsx. */
import { useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { platformShortcuts } from '@genoffice/i18n'
import {
  AiMark,
  ColorPicker,
  FontWeightToggle,
  aiSubscriptionText,
  familiesAndWeights,
  familyForTypedName,
  isSymbolFontFamily,
  officeFamilyName,
  splitHangulFamilies,
  useFontRows,
  useScrollWindow,
  type FontRow,
} from '@genoffice/ui'
import { useI18n } from '../i18n/locale'
import { returnToText, saveEditSelection } from '../TextEditOverlay'
import { armColorInput } from '../color-input'
import { displayFontFamily } from '../konva-adapter'
import { pickerFontSections, useSystemFontFamilies } from '../system-fonts'
import { installLocalFonts } from '../font-manager'
import {
  IconAiBeautify,
  IconAiFactCheck,
  IconAiImage,
  IconAlignLeft,
  IconChangeCase,
  IconCharSpacing,
  IconClearFormat,
  IconCopy,
  IconCut,
  IconDialog,
  IconFind,
  IconFont,
  IconFormatPainter,
  IconGrowFont,
  IconNewSlide,
  IconObjAlignBottom,
  IconObjAlignCenterH,
  IconObjAlignLeft,
  IconObjAlignMiddle,
  IconObjAlignRight,
  IconObjAlignTop,
  IconObjDistributeH,
  IconObjDistributeV,
  IconObjFlipH,
  IconSameHeight,
  IconSameSize,
  IconSameWidth,
  IconSelectionPane,
  IconTextHighlight,
  IconObjFlipV,
  IconPaste,
  IconPlayCurrent,
  IconPlayFromStart,
  IconPosition,
  IconSection,
  IconShrinkFont,
  IconSlideLayout,
  IconSubscript,
  IconSuperscript,
} from './icons'
import {
  BIG,
  FONT_FAMILIES,
  FONT_SIZES,
  Group,
  LayoutList,
  RbCaret,
  closeSiblingPanels,
  folding,
  type InsertDropKey,
  type RibbonTabCtx,
} from './ribbon-shared'
import { RibbonParagraph } from './RibbonParagraph'
/** The New Slide screentip shows the platform's real chord: ⇧⌘N on mac, Ctrl+M elsewhere. */
const IS_MAC = navigator.platform.toLowerCase().includes('mac')

// Symbol fonts (Wingdings & co.) render their own name as pictographs, so the
// picker shows those names in the UI font (like Word) instead of the font itself.
const fontPreviewFamily = (f: string): string | undefined =>
  isSymbolFontFamily(f) ? undefined : displayFontFamily(f)

/** A big button with more under its caret */
function SplitBig({
  rb,
  dropKey,
  label,
  tip,
  icon,
  disabled,
  onMain,
  rows,
  inText = false,
}: {
  rb: RibbonTabCtx
  dropKey: InsertDropKey
  label: string
  tip: string
  icon: React.ReactNode
  disabled: boolean
  onMain: () => void
  rows: ReadonlyArray<readonly [label: string, onPick: () => void]>
  /** the button is for the text being edited too, and leaves the caret in it */
  inText?: boolean
}) {
  const { closePanels, insertDrop, setInsertDrop } = rb
  const open = insertDrop === dropKey
  return (
    <div className="rb-drop-wrap">
      <button
        className="rb-big rb-split"
        disabled={disabled}
        onMouseDown={(e) => inText && e.preventDefault()}
        onClick={onMain}
        data-tip={tip}
      >
        <span className="rb-big-icon">
          <span className="rb-split-main">{icon}</span>
          <span
            className={`rb-caret-hit${open ? ' active' : ''}`}
            // the caret stays in the text being edited
            onMouseDown={(e) => {
              e.preventDefault()
              e.stopPropagation()
              closeSiblingPanels(e, closePanels, 'insert')
            }}
            onClick={(e) => {
              e.stopPropagation()
              if (!disabled) setInsertDrop(open ? null : dropKey)
            }}
          >
            <RbCaret />
          </span>
        </span>
        <span>{label}</span>
      </button>
      {open && (
        <div className="rb-drop rb-menu" onMouseDown={(e) => e.stopPropagation()}>
          {rows.map(([row, onPick]) => (
            <button
              key={row}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setInsertDrop(null)
                onPick()
              }}
            >
              {row}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function RibbonHomeTab({ rb }: { rb: RibbonTabCtx }) {
  const { lang } = useI18n()
  const {
    aiOn,
    aiOpen,
    brushMode,
    canDistribute,
    canMatchSize,
    canPaste,
    curFontFamily,
    curFontSizeMixed,
    curFontSizePt,
    deckEmpty,
    editing,
    formatOpen,
    hasBrushFormat,
    hasDoc,
    hasSelection,
    hasTextSelection,
    layouts,
    layoutSize,
    onAddSection,
    onAddSlide,
    onAddSlideWithLayout,
    onAiPreset,
    onArrange,
    onFlip,
    onCopy,
    onCut,
    onElementTextColor,
    onFindReplace,
    onFontFamily,
    onFontSize,
    onFormat,
    onFormatBrushClick,
    onFormatBrushDoubleClick,
    onPaste,
    onResetLayout,
    onSetLayout,
    onSlideShow,
    onTextColor,
    onTextToggle,
    onToggleAi,
    onToggleFormat,
    onChangeCase,
    onHighlight,
    onLetterSpacing,
    selectionPaneOpen,
    onToggleSelectionPane,
    arrangeOpen,
    caseOpen,
    setCaseOpen,
    highlightOpen,
    setHighlightOpen,
    spacingOpen,
    setSpacingOpen,
    closePanels,
    colorOpen,
    commitFontDraft,
    commitSizeDraft,
    fmtBtn,
    fontDraft,
    fontOpen,
    setFontDraft,
    lastColor,
    layoutOpen,
    layoutPickOpen,
    onCustomTextColor,
    setArrangeOpen,
    setColorOpen,
    setFontOpen,
    setLastColor,
    setLayoutOpen,
    setLayoutPickOpen,
    setSizeDraft,
    setSizeOpen,
    setSlideShowFromStart,
    setSlideShowOpen,
    sizeDraft,
    sizeOpen,
    slideShowFromStart,
    slideShowOpen,
    t,
    text,
  } = rb
  const [lastHighlight, setLastHighlight] = useState('#FFFF00')
  // Typed-ahead font query: only what the user actually typed filters the menu
  // (opening via the caret or focusing shows the full list)
  const [fontFilter, setFontFilter] = useState('')
  const {
    families: allSystemFontFamilies,
    info: fontInfo,
    load: loadSystemFonts,
  } = useSystemFontFamilies()
  // Candidates the machine proves absent drop out; when enumeration is
  // unavailable the full candidate list stays visible.
  const { builtin: fontFamilies, system: systemFontFamilies } = pickerFontSections(
    FONT_FAMILIES,
    allSystemFontFamilies,
  )
  // Korean UI: installed Korean fonts get their own section above the rest of
  // the system fonts and show their Korean name beside the English one
  const koFontInfo = lang === 'ko' ? fontInfo : undefined
  const { hangul: hangulFontFamilies, other: otherFontFamilies } = splitHangulFamilies(
    systemFontFamilies,
    koFontInfo,
  )
  const listedFamilies = [...fontFamilies, ...systemFontFamilies]
  const fontNames = [...listedFamilies, ...familiesAndWeights(listedFamilies, fontInfo)]
  const fontRowList = useFontRows(listedFamilies, fontInfo, {
    current: curFontFamily,
    korean: lang === 'ko',
  })
  const fontMenuWindow = useScrollWindow(fontOpen)
  const shownSize = curFontSizePt != null ? `${curFontSizePt}${curFontSizeMixed ? '+' : ''}` : ''
  // Enter takes what a field says, as Tab does once it is `changed`; they and Escape give the focus
  // back to the text
  const fieldKeys =
    (changed: boolean, commit: (value: string) => void) =>
    (e: ReactKeyboardEvent<HTMLInputElement>) => {
      const takes = e.key === 'Enter' || (e.key === 'Tab' && changed)
      if (!takes && e.key !== 'Escape') return
      e.preventDefault()
      if (takes) commit(e.currentTarget.value)
      if (!returnToText()) e.currentTarget.blur()
    }
  let fontRow = 0
  const previewAt = (f: string) =>
    fontMenuWindow.inWindow(fontRow++) ? fontPreviewFamily(f) : undefined
  const fontOption = (row: FontRow) => (
    <div key={row.key} className="gs-font-row">
      <button
        className={`${
          row.name === curFontFamily || (!row.nested && row.label === curFontFamily) ? 'on' : ''
        }${row.nested ? ' nested' : ''}`}
        aria-label={row.nested ? row.name : undefined}
        style={{ fontFamily: previewAt(row.name) }}
        onMouseDown={(e) => {
          e.preventDefault()
          onFontFamily(row.name)
          setFontOpen(false)
        }}
      >
        {row.label}
        {row.ko && <span className="rb-font-ko">{row.ko}</span>}
      </button>
      {row.open !== undefined && (
        <FontWeightToggle
          family={row.label}
          open={row.open}
          lang={lang}
          onToggle={() => fontRowList.toggle(row.family)}
        />
      )}
    </div>
  )
  const hangulRows = fontRowList.rowsOf(hangulFontFamilies, fontFilter)
  const otherRows = fontRowList.rowsOf(otherFontFamilies, fontFilter)
  return (
    <>
      {aiOn && (
        <>
          <Group label={aiSubscriptionText(lang, 'aiAssistant')}>
            <button
              className={`rb-big ai-entry${aiOpen ? ' active' : ''}`}
              data-tip={t('aiOpenAssistant')}
              onClick={onToggleAi}
            >
              <span className="rb-big-icon">
                <AiMark size={26} />
              </span>
              <span>{aiSubscriptionText(lang, 'aiAssistant')}</span>
            </button>
          </Group>
          <Group
            label={t('aiTools')}
            groupId="aiTools"
            collapse={folding(
              rb,
              'aiTools',
              <span className="ai-feature-icon" aria-hidden="true">
                <IconAiBeautify />
              </span>,
            )}
          >
            <button
              className="rb-big ai-entry"
              disabled={!hasDoc || deckEmpty}
              data-tip={t('aiBeautifyBtn')}
              onClick={() => onAiPreset(t('aiBeautifyPrompt'), { slideShot: true })}
            >
              <span className="rb-big-icon">
                <span className="ai-feature-icon" aria-hidden="true">
                  <IconAiBeautify />
                </span>
              </span>
              <span>{t('aiBeautifyBtn')}</span>
            </button>
            <button
              className="rb-big ai-entry"
              disabled={!hasDoc || deckEmpty}
              data-tip={t('aiFactCheckBtn')}
              onClick={() => onAiPreset(t('aiFactCheckPrompt'))}
            >
              <span className="rb-big-icon">
                <span className="ai-feature-icon" aria-hidden="true">
                  <IconAiFactCheck />
                </span>
              </span>
              <span>{t('aiFactCheckBtn')}</span>
            </button>
            <button
              className="rb-big ai-entry"
              disabled={!hasDoc || deckEmpty}
              data-tip={t('aiImageBtn')}
              onClick={() => onAiPreset(t('aiImagePrompt'))}
            >
              <span className="rb-big-icon">
                <span className="ai-feature-icon" aria-hidden="true">
                  <IconAiImage />
                </span>
              </span>
              <span>{t('aiImageBtn')}</span>
            </button>
          </Group>
          <div className="ribbon-sep" />
        </>
      )}
      <Group
        label={t('ribbonGroupClipboard')}
        groupId="clipboard"
        inText
        collapse={folding(rb, 'clipboard', <IconPaste size={BIG} />)}
      >
        <SplitBig
          rb={rb}
          dropKey="paste"
          label={t('ribbonPaste')}
          tip={canPaste ? t('ribbonPasteTip') : t('ribbonPasteTipDisabled')}
          icon={<IconPaste size={BIG} />}
          disabled={!hasDoc || !canPaste}
          inText
          onMain={onPaste}
          rows={[
            [t('ribbonPaste'), onPaste],
            [t('ribbonPasteSpecial'), text.openPasteSpecial],
          ]}
        />
        <div className="rb-col rb-clip-col">
          <button
            className="rb-icon"
            disabled={!hasSelection}
            onMouseDown={(e) => e.preventDefault()}
            onClick={onCut}
            data-tip={t('ribbonCutTip')}
            aria-label={t('ribbonCutTip')}
          >
            <IconCut size={14} />
          </button>
          <button
            className="rb-icon"
            disabled={!hasSelection}
            onMouseDown={(e) => e.preventDefault()}
            onClick={onCopy}
            data-tip={t('ribbonCopyTip')}
            aria-label={t('ribbonCopyTip')}
          >
            <IconCopy size={14} />
          </button>
          <button
            className={`rb-icon${brushMode ? ' on' : ''}`}
            disabled={!hasSelection}
            data-tip={
              !hasSelection
                ? t('ribbonBrushTipNoSelection')
                : brushMode === 'continuous'
                  ? t('ribbonBrushTipContinuous')
                  : brushMode === 'once'
                    ? t('ribbonBrushTipOnce')
                    : hasBrushFormat
                      ? t('ribbonBrushTipHasFormat')
                      : t('ribbonBrushTipDefault')
            }
            aria-label={
              !hasSelection
                ? t('ribbonBrushTipNoSelection')
                : brushMode === 'continuous'
                  ? t('ribbonBrushTipContinuous')
                  : brushMode === 'once'
                    ? t('ribbonBrushTipOnce')
                    : hasBrushFormat
                      ? t('ribbonBrushTipHasFormat')
                      : t('ribbonBrushTipDefault')
            }
            // Keeps focus (and the text selection) in the editor: the painter can pick up selected text
            onMouseDown={(e) => e.preventDefault()}
            onClick={onFormatBrushClick}
            onDoubleClick={(e) => {
              e.preventDefault()
              onFormatBrushDoubleClick()
            }}
          >
            <IconFormatPainter size={14} />
          </button>
        </div>
      </Group>
      <div className="ribbon-sep" />
      <Group
        label={t('ribbonTabSlideShow')}
        groupId="slideShow"
        collapse={folding(rb, 'slideShow', <IconPlayFromStart size={BIG} />)}
      >
        <div className="rb-drop-wrap">
          <button
            className="rb-big rb-split"
            disabled={!hasDoc}
            onClick={() => onSlideShow(slideShowFromStart)}
            data-tip={t(slideShowFromStart ? 'ribbonFromBeginningTip' : 'ribbonFromCurrentTip')}
          >
            <span className="rb-big-icon">
              <span className="rb-split-main">
                {slideShowFromStart ? (
                  <IconPlayFromStart size={BIG} />
                ) : (
                  <IconPlayCurrent size={BIG} />
                )}
              </span>
              <span
                className={`rb-caret-hit${slideShowOpen ? ' active' : ''}`}
                onMouseDown={(e) => {
                  e.stopPropagation()
                  closeSiblingPanels(e, closePanels, 'slideShow')
                }}
                onClick={(e) => {
                  e.stopPropagation()
                  if (hasDoc) setSlideShowOpen((v) => !v)
                }}
              >
                <RbCaret />
              </span>
            </span>
            <span>{t(slideShowFromStart ? 'ribbonFromBeginning' : 'ribbonFromCurrent')}</span>
          </button>
          {slideShowOpen && (
            <div className="rb-drop rb-menu" onMouseDown={(e) => e.stopPropagation()}>
              <button
                onClick={() => {
                  setSlideShowOpen(false)
                  setSlideShowFromStart(true)
                  onSlideShow(true)
                }}
                data-tip={t('ribbonFromBeginningTip')}
              >
                <span className="rb-menu-glyph">
                  <IconPlayFromStart size={20} />
                </span>
                {t('ribbonFromBeginning')}
              </button>
              <button
                onClick={() => {
                  setSlideShowOpen(false)
                  setSlideShowFromStart(false)
                  onSlideShow(false)
                }}
                data-tip={t('ribbonFromCurrentTip')}
              >
                <span className="rb-menu-glyph">
                  <IconPlayCurrent size={20} />
                </span>
                {t('ribbonFromCurrent')}
              </button>
            </div>
          )}
        </div>
      </Group>
      <div className="ribbon-sep" />
      <Group
        label={t('ribbonGroupSlides')}
        groupId="slides"
        collapse={folding(rb, 'slides', <IconNewSlide size={BIG} />)}
      >
        <div className="rb-drop-wrap">
          <button
            className="rb-big rb-split"
            disabled={!hasDoc}
            onClick={onAddSlide}
            data-tip={platformShortcuts(t('ribbonNewSlideTip'))}
            data-tip-kbd={IS_MAC ? '⇧⌘N' : 'Ctrl+M'}
          >
            <span className="rb-big-icon">
              <span className="rb-split-main">
                <IconNewSlide size={BIG} />
              </span>
              <span
                className={`rb-caret-hit${layoutOpen ? ' active' : ''}`}
                data-tip={t('ribbonChooseLayoutNew')}
                onMouseDown={(e) => {
                  e.stopPropagation()
                  closeSiblingPanels(e, closePanels, 'layout')
                }}
                onClick={(e) => {
                  e.stopPropagation()
                  if (hasDoc) setLayoutOpen((v) => !v)
                }}
              >
                <RbCaret />
              </span>
            </span>
            <span>{t('ribbonNewSlide')}</span>
          </button>
          {layoutOpen && (
            <div className="rb-drop rb-layout-panel" onMouseDown={(e) => e.stopPropagation()}>
              <div className="rb-drop-title">{t('ribbonChooseLayoutNew')}</div>
              <LayoutList
                layouts={layouts}
                size={layoutSize}
                onPick={(path) => {
                  setLayoutOpen(false)
                  onAddSlideWithLayout(path)
                }}
              />
            </div>
          )}
        </div>
        <div className="rb-col rb-slides-col">
          <div className="rb-drop-wrap">
            <button
              className={`rb-small ${layoutPickOpen ? 'active' : ''}`}
              disabled={!hasDoc}
              onMouseDown={(e) => {
                e.stopPropagation()
                closeSiblingPanels(e, closePanels, 'layoutPick')
              }}
              onClick={() => setLayoutPickOpen((v) => !v)}
              data-tip={t('ribbonLayoutTip')}
            >
              <IconSlideLayout size={20} />
              <span>{t('ribbonLayout')}</span>
              <RbCaret />
            </button>
            {layoutPickOpen && (
              <div className="rb-drop rb-layout-drop" onMouseDown={(e) => e.stopPropagation()}>
                <div className="rb-drop-title">{t('ribbonChooseLayoutChange')}</div>
                <LayoutList
                  layouts={layouts}
                  size={layoutSize}
                  onPick={(path) => {
                    setLayoutPickOpen(false)
                    onSetLayout(path)
                  }}
                />
                <div className="rb-menu-div" />
                <button
                  className="rb-layout-reset"
                  onClick={() => {
                    setLayoutPickOpen(false)
                    onResetLayout()
                  }}
                >
                  {t('ribbonResetLayout')}
                </button>
              </div>
            )}
          </div>
          <button
            className="rb-small"
            disabled={!hasDoc}
            onClick={onAddSection}
            data-tip={t('ribbonAddSectionTip')}
          >
            <IconSection size={20} />
            <span>{t('ribbonAddSection')}</span>
          </button>
        </div>
      </Group>
      <div className="ribbon-sep" />
      <Group
        label={t('ribbonGroupFont')}
        groupId="font"
        inText
        collapse={folding(rb, 'font', <IconFont size={BIG} />)}
      >
        <div className="rb-col">
          <div className="rb-row">
            <div className="rb-drop-wrap">
              <div
                className={`rb-font-btn rb-font-name rb-size-combo ${fontOpen ? 'active' : ''}${
                  !editing && !hasTextSelection ? ' rb-combo-disabled' : ''
                }`}
              >
                {/* Editable font field (combobox): any font name, Enter applies */}
                <input
                  className="rb-size-input rb-font-input"
                  disabled={!editing && !hasTextSelection}
                  data-tip={
                    editing || hasTextSelection ? t('ribbonGroupFont') : t('ribbonFontTipDisabled')
                  }
                  value={fontDraft ?? curFontFamily ?? ''}
                  onMouseDown={(e) => {
                    e.stopPropagation()
                    if (editing) saveEditSelection()
                  }}
                  onFocus={(e) => {
                    setFontDraft(curFontFamily ?? '')
                    setFontFilter('')
                    e.target.select()
                  }}
                  onChange={(e) => {
                    setFontDraft(e.target.value)
                    setFontFilter(e.target.value)
                    // Ribbon menus are mutually exclusive: close any open sibling
                    // popup (size/color/...) before opening the font list
                    closePanels(['font'])
                    loadSystemFonts()
                    setFontOpen(true)
                  }}
                  onBlur={() => {
                    setFontDraft(null)
                    setFontFilter('')
                  }}
                  onKeyDown={fieldKeys(fontDraft !== (curFontFamily ?? ''), (name) =>
                    // a Korean name typed in full applies the family it names;
                    // the name the box already shows is kept as it is
                    commitFontDraft(
                      name.trim() === curFontFamily
                        ? name
                        : officeFamilyName(familyForTypedName(name, fontNames, fontInfo), fontInfo),
                    ),
                  )}
                />
                <button
                  className="rb-size-caret"
                  disabled={!editing && !hasTextSelection}
                  data-tip={
                    editing || hasTextSelection ? t('ribbonGroupFont') : t('ribbonFontTipDisabled')
                  }
                  aria-label={
                    editing || hasTextSelection ? t('ribbonGroupFont') : t('ribbonFontTipDisabled')
                  }
                  onMouseDown={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    if (editing || hasTextSelection) {
                      closeSiblingPanels(e, closePanels, 'font')
                      setFontFilter('')
                      if (!fontOpen) {
                        loadSystemFonts()
                      }
                      setFontOpen((v) => !v)
                    }
                  }}
                >
                  <RbCaret />
                </button>
              </div>
              {fontOpen && (
                <div
                  className="rb-drop rb-menu rb-menu-scroll rb-font-menu"
                  ref={fontMenuWindow.ref}
                  onScroll={fontMenuWindow.onScroll}
                  onMouseDown={(e) => e.stopPropagation()}
                >
                  {fontRowList
                    .rowsOf(
                      curFontFamily && !fontNames.includes(curFontFamily)
                        ? [curFontFamily, ...fontFamilies]
                        : fontFamilies,
                      fontFilter,
                    )
                    .map(fontOption)}
                  {hangulRows.length > 0 && (
                    <>
                      <div className="rb-menu-group-label">{t('ribbonFontsHangul')}</div>
                      {hangulRows.map(fontOption)}
                    </>
                  )}
                  {otherRows.length > 0 && (
                    <>
                      <div className="rb-menu-group-label">{t('ribbonFontsSystem')}</div>
                      {otherRows.map(fontOption)}
                    </>
                  )}
                  <button
                    className="rb-font-install-local"
                    onMouseDown={(e) => {
                      e.preventDefault()
                      void installLocalFonts().then((families) => {
                        if (families.length === 1) onFontFamily(families[0]!)
                        if (families.length) setFontOpen(false)
                      })
                    }}
                  >
                    {t('ribbonFontInstallLocal')}
                  </button>
                </div>
              )}
            </div>
            <div className="rb-drop-wrap">
              <div
                className={`rb-font-btn rb-font-size rb-size-combo ${sizeOpen ? 'active' : ''}${
                  !editing && !hasTextSelection ? ' rb-combo-disabled' : ''
                }`}
              >
                {/* Editable size field (combobox): any positive pt value, Enter applies.
                    The selection saved here is what the size goes to */}
                <input
                  className="rb-size-input"
                  disabled={!editing && !hasTextSelection}
                  data-tip={
                    editing || hasTextSelection
                      ? t('ribbonFontSizeTip')
                      : t('ribbonFontSizeTipDisabled')
                  }
                  value={sizeDraft ?? shownSize}
                  onMouseDown={(e) => {
                    e.stopPropagation()
                    if (editing) saveEditSelection()
                  }}
                  onFocus={(e) => {
                    setSizeDraft(shownSize)
                    e.target.select()
                  }}
                  onChange={(e) => setSizeDraft(e.target.value)}
                  onBlur={() => setSizeDraft(null)}
                  onKeyDown={fieldKeys(sizeDraft !== shownSize, commitSizeDraft)}
                />
                <button
                  className="rb-size-caret"
                  disabled={!editing && !hasTextSelection}
                  data-tip={t('ribbonFontSizeTip')}
                  aria-label={t('ribbonFontSizeTip')}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    if (editing || hasTextSelection) {
                      closeSiblingPanels(e, closePanels, 'size')
                      setSizeOpen((v) => !v)
                    }
                  }}
                >
                  <RbCaret />
                </button>
              </div>
              {sizeOpen && (
                <div
                  className="rb-drop rb-menu rb-menu-scroll rb-size-menu"
                  onMouseDown={(e) => e.stopPropagation()}
                >
                  {FONT_SIZES.map((s) => (
                    <button
                      key={s}
                      className={s === curFontSizePt ? 'on' : ''}
                      onMouseDown={(e) => {
                        e.preventDefault()
                        onFontSize(s)
                        setSizeOpen(false)
                      }}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {fmtBtn('fontSizeUp', <IconGrowFont size={18} />, t('ribbonGrowFont'))}
            {fmtBtn('fontSizeDown', <IconShrinkFont size={18} />, t('ribbonShrinkFont'))}
            {onChangeCase && (
              <div className="rb-drop-wrap">
                <button
                  className={`rb-icon ${caseOpen ? 'active' : ''}`}
                  disabled={!editing && !hasSelection}
                  data-tip={t('ribbonChangeCase')}
                  aria-label={t('ribbonChangeCase')}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    if (!editing && !hasSelection) return
                    if (editing) saveEditSelection()
                    closeSiblingPanels(e, closePanels, 'case')
                    setCaseOpen((v) => !v)
                  }}
                >
                  <IconChangeCase size={18} />
                  <span className="rb-font-caret">
                    <RbCaret />
                  </span>
                </button>
                {caseOpen && (
                  <div className="rb-drop rb-menu" onMouseDown={(e) => e.stopPropagation()}>
                    {(
                      [
                        ['sentence', t('ribbonCaseSentence')],
                        ['lower', t('ribbonCaseLower')],
                        ['upper', t('ribbonCaseUpper')],
                        ['title', t('ribbonCaseTitle')],
                        ['toggle', t('ribbonCaseToggle')],
                      ] as const
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        onMouseDown={(e) => {
                          e.preventDefault()
                          setCaseOpen(false)
                          onChangeCase(mode)
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {fmtBtn(
              'removeFormat',
              <IconClearFormat size={18} />,
              t('ribbonClearFormatting'),
              'rb-push-right',
            )}
          </div>
          <div className="rb-row">
            {(
              [
                ['bold', 'ribbonBold', <b key="b">B</b>],
                ['italic', 'ribbonItalic', <i key="i">I</i>],
                ['underline', 'ribbonUnderline', <u key="u">U</u>],
                ['strike', 'ribbonStrikethrough', <s key="s">ab</s>],
                ['superscript', 'ribbonSuperscript', <IconSuperscript key="p" size={18} />],
                ['subscript', 'ribbonSubscript', <IconSubscript key="b" size={18} />],
              ] as const
            ).map(([kind, label, icon]) => (
              <button
                key={kind}
                className={`rb-icon${text.fmt?.[kind] ? ' active' : ''}`}
                disabled={!editing && !hasTextSelection}
                data-tip={t(label)}
                aria-label={t(label)}
                aria-pressed={!!text.fmt?.[kind]}
                onMouseDown={(e) => {
                  e.preventDefault()
                  if (kind === 'superscript' || kind === 'subscript') text.setScript(kind)
                  // While editing change the selection; with only elements selected toggle the whole box
                  else if (editing) onFormat(kind === 'strike' ? 'strikeThrough' : kind)
                  else onTextToggle(kind)
                }}
              >
                {icon}
              </button>
            ))}
            <span className="rb-mini-sep" />
            <div className="rb-drop-wrap">
              <button
                className="rb-icon"
                disabled={!editing && !hasSelection}
                data-tip={t('ribbonFontColor')}
                onMouseDown={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  if (editing || hasSelection) {
                    closeSiblingPanels(e, closePanels, 'color')
                    setColorOpen((v) => !v)
                  }
                }}
              >
                <span className="rb-font-color">
                  A<span className="rb-color-underbar" style={{ background: lastColor }} />
                </span>
                <span className="rb-font-caret">
                  <RbCaret />
                </span>
              </button>
              {colorOpen && (
                <div className="rb-color-pop" onMouseDown={(e) => e.stopPropagation()}>
                  <ColorPicker
                    value={lastColor}
                    strings={{
                      themeColors: t('ribbonThemeColorsSection'),
                      standardColors: t('ribbonStandardColors'),
                      moreColors: t('ribbonMoreColors'),
                      eyedropper: t('ribbonEyedropper'),
                    }}
                    onPick={(hex, theme) => {
                      if (!hex) return
                      setLastColor(hex)
                      if (editing) onTextColor(hex, theme)
                      else onElementTextColor(hex, theme)
                      setColorOpen(false)
                    }}
                    moreInputProps={{
                      onPointerDown: (e) => {
                        armColorInput(e.currentTarget)
                        if (editing) saveEditSelection()
                      },
                      // debounced apply + selection restore (native picker fires
                      // onChange continuously while dragging)
                      onChange: (e) => onCustomTextColor(e.currentTarget.value),
                    }}
                  />
                </div>
              )}
            </div>
            {onHighlight && (
              <div className="rb-drop-wrap">
                <button
                  className={`rb-icon ${highlightOpen ? 'active' : ''}`}
                  disabled={!editing && !hasSelection}
                  data-tip={t('ribbonTextHighlight')}
                  aria-label={t('ribbonTextHighlight')}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    if (!editing && !hasSelection) return
                    if (editing) saveEditSelection()
                    closeSiblingPanels(e, closePanels, 'highlight')
                    setHighlightOpen((v) => !v)
                  }}
                >
                  <span className="rb-font-color">
                    <IconTextHighlight size={14} />
                    <span className="rb-color-underbar" style={{ background: lastHighlight }} />
                  </span>
                  <span className="rb-font-caret">
                    <RbCaret />
                  </span>
                </button>
                {highlightOpen && (
                  <div className="rb-color-pop" onMouseDown={(e) => e.stopPropagation()}>
                    <ColorPicker
                      value={lastHighlight}
                      strings={{
                        auto: t('ribbonNoHighlight'),
                        themeColors: t('ribbonThemeColorsSection'),
                        standardColors: t('ribbonStandardColors'),
                        eyedropper: t('ribbonEyedropper'),
                      }}
                      onPick={(hex) => {
                        if (hex) setLastHighlight(hex)
                        onHighlight(hex)
                        setHighlightOpen(false)
                      }}
                    />
                  </div>
                )}
              </div>
            )}
            {onLetterSpacing && (
              <div className="rb-drop-wrap">
                <button
                  className={`rb-icon ${spacingOpen ? 'active' : ''}`}
                  disabled={!editing && !hasSelection}
                  data-tip={t('ribbonCharSpacing')}
                  aria-label={t('ribbonCharSpacing')}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    if (!editing && !hasSelection) return
                    if (editing) saveEditSelection()
                    closeSiblingPanels(e, closePanels, 'spacing')
                    setSpacingOpen((v) => !v)
                  }}
                >
                  <IconCharSpacing size={18} />
                  <span className="rb-font-caret">
                    <RbCaret />
                  </span>
                </button>
                {spacingOpen && (
                  <div className="rb-drop rb-menu" onMouseDown={(e) => e.stopPropagation()}>
                    {(
                      [
                        [-3, t('ribbonSpacingVeryTight')],
                        [-1.5, t('ribbonSpacingTight')],
                        [0, t('ribbonSpacingNormal')],
                        [3, t('ribbonSpacingLoose')],
                        [6, t('ribbonSpacingVeryLoose')],
                      ] as const
                    ).map(([pt, label]) => (
                      <button
                        key={pt}
                        onMouseDown={(e) => {
                          e.preventDefault()
                          setSpacingOpen(false)
                          onLetterSpacing(pt)
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <button
              className="rb-icon rb-push-right"
              disabled={!editing && !hasTextSelection}
              data-tip={t('ribbonTdFontTitle')}
              data-tip-kbd={platformShortcuts('⌘T')}
              aria-label={t('ribbonTdFontTitle')}
              onMouseDown={(e) => {
                e.preventDefault()
                text.openFont()
              }}
            >
              <IconDialog size={18} />
            </button>
          </div>
        </div>
      </Group>
      <div className="ribbon-sep" />
      <Group
        label={t('ribbonGroupParagraph')}
        groupId="paragraph"
        inText
        collapse={folding(rb, 'paragraph', <IconAlignLeft size={BIG} />)}
      >
        <RibbonParagraph rb={rb} />
      </Group>
      <div className="ribbon-sep" />
      <Group
        label={t('ribbonGroupPanes')}
        groupId="panes"
        collapse={folding(rb, 'panes', <IconPosition size={BIG} />)}
      >
        <button
          className={`rb-big ${formatOpen ? 'active' : ''}`}
          disabled={!hasDoc}
          onClick={onToggleFormat}
          data-tip={t('ribbonFormatPaneTip')}
        >
          <span className="rb-big-icon">
            <IconPosition size={BIG} />
          </span>
          <span>{t('ribbonFormatPane')}</span>
        </button>
        {onToggleSelectionPane && (
          <button
            className={`rb-big ${selectionPaneOpen ? 'active' : ''}`}
            disabled={!hasDoc}
            onClick={onToggleSelectionPane}
            data-tip={t('ribbonSelectionPaneTip')}
          >
            <span className="rb-big-icon">
              <IconSelectionPane size={BIG} />
            </span>
            <span>{t('ribbonSelectionPane')}</span>
          </button>
        )}
      </Group>
      <div className="ribbon-sep" />
      <Group label={t('ribbonGroupArrange')}>
        <div className="rb-drop-wrap">
          <button
            className={`rb-big ${arrangeOpen ? 'active' : ''}`}
            disabled={!hasSelection || !onArrange}
            data-tip={
              hasSelection
                ? t('ribbonAlignMenuTip')
                : t('ribbonSelectFirstHint', { title: t('ribbonAlignMenu') })
            }
            onMouseDown={(e) => {
              e.stopPropagation()
              closeSiblingPanels(e, closePanels, 'arrange')
            }}
            onClick={() => setArrangeOpen((v) => !v)}
          >
            <span className="rb-big-icon">
              <IconObjAlignLeft size={BIG} />
              <RbCaret />
            </span>
            <span>{t('ribbonAlignMenu')}</span>
          </button>
          {arrangeOpen && (
            <div className="rb-drop rb-menu rb-menu-wide" onMouseDown={(e) => e.stopPropagation()}>
              {(
                [
                  ['left', <IconObjAlignLeft key="i" size={20} />, t('ribbonAlignLeft')],
                  ['center-h', <IconObjAlignCenterH key="i" size={20} />, t('ribbonAlignCenterH')],
                  ['right', <IconObjAlignRight key="i" size={20} />, t('ribbonAlignRight')],
                  ['top', <IconObjAlignTop key="i" size={20} />, t('ribbonAlignTop')],
                  ['center-v', <IconObjAlignMiddle key="i" size={20} />, t('ribbonAlignMiddle')],
                  ['bottom', <IconObjAlignBottom key="i" size={20} />, t('ribbonAlignBottom')],
                ] as const
              ).map(([kind, icon, label]) => (
                <button
                  key={kind}
                  onClick={() => {
                    setArrangeOpen(false)
                    onArrange?.(kind)
                  }}
                >
                  <span className="rb-menu-glyph">{icon}</span>
                  {label}
                </button>
              ))}
              <div className="rb-menu-div" />
              {(
                [
                  [
                    'distribute-h',
                    <IconObjDistributeH key="i" size={20} />,
                    t('ribbonDistributeH'),
                  ],
                  [
                    'distribute-v',
                    <IconObjDistributeV key="i" size={20} />,
                    t('ribbonDistributeV'),
                  ],
                ] as const
              ).map(([kind, icon, label]) => (
                <button
                  key={kind}
                  disabled={!canDistribute}
                  data-tip={canDistribute ? undefined : t('ribbonDistributeHint', { title: label })}
                  aria-label={
                    canDistribute ? undefined : t('ribbonDistributeHint', { title: label })
                  }
                  onClick={() => {
                    setArrangeOpen(false)
                    onArrange?.(kind)
                  }}
                >
                  <span className="rb-menu-glyph">{icon}</span>
                  {label}
                </button>
              ))}
              <div className="rb-menu-div" />
              {(
                [
                  ['same-w', <IconSameWidth key="i" size={20} />, t('ribbonSameWidth')],
                  ['same-h', <IconSameHeight key="i" size={20} />, t('ribbonSameHeight')],
                  ['same-size', <IconSameSize key="i" size={20} />, t('ribbonSameSize')],
                ] as const
              ).map(([kind, icon, label]) => (
                <button
                  key={kind}
                  disabled={!canMatchSize}
                  data-tip={
                    canMatchSize
                      ? t('ribbonSameSizeTip', { title: label })
                      : t('ribbonSameSizeHint', { title: label })
                  }
                  onClick={() => {
                    setArrangeOpen(false)
                    onArrange?.(kind)
                  }}
                >
                  <span className="rb-menu-glyph">{icon}</span>
                  {label}
                </button>
              ))}
              {onFlip && (
                <>
                  <div className="rb-menu-div" />
                  {/* Mirror: rotation can't express a single-axis flip, so arrows could
                      only ever point one way without this */}
                  {(
                    [
                      ['h', t('ribbonFlipH')],
                      ['v', t('ribbonFlipV')],
                    ] as const
                  ).map(([axis, label]) => (
                    <button
                      key={axis}
                      onClick={() => {
                        setArrangeOpen(false)
                        onFlip(axis)
                      }}
                    >
                      <span className="rb-menu-glyph">
                        {axis === 'h' ? <IconObjFlipH size={20} /> : <IconObjFlipV size={20} />}
                      </span>
                      {label}
                    </button>
                  ))}
                </>
              )}
            </div>
          )}
        </div>
      </Group>
      <div className="ribbon-sep" />
      <Group label={t('ribbonGroupEditing')}>
        <SplitBig
          rb={rb}
          dropKey="find"
          label={t('ribbonFindReplace')}
          tip={platformShortcuts('⌘F')}
          icon={<IconFind size={BIG} />}
          disabled={!hasDoc}
          onMain={onFindReplace}
          rows={[
            [t('ribbonFindReplace'), onFindReplace],
            [`${t('ribbonReplaceFontTitle')}…`, text.openReplaceFonts],
          ]}
        />
      </Group>
    </>
  )
}
