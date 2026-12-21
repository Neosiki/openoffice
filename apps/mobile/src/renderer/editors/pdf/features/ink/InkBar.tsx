// The handwriting bar (spec S3, docs/plans/mobile-pdf-ink.md "approved layout"; pictures 01-06).
//
// One bar holds every edit tool; a press switches tools at once (no [Close] in between). On a
// medium window (600px and wider, a tablet held upright too) it is one row under the app bar,
// with names beside the tool icons only when there is room. On a phone it is the one bottom bar: a base row and, behind [More
// tools], a fold-out row inside the same bar. A pen slot pressed again opens its window (tablet:
// under the bar; phone: over it); the pen menu opens as a window on a tablet and as a sheet on a
// phone; the bar's [⋯] opens the document entries in a sheet.
//
// Nothing here sits in the pages' flow: the bar is one dock in the stage column (above the pages
// on a tablet, after them on a phone) that keeps its height while tools change, and its windows
// are taken out of the flow, so turning tools on and off and opening windows never moves a page.
// Windows open on a click (never on a pointerup), so the press that opened one cannot close it.
import { ActionList, EditBar, iconPx, type ActionItem, type EditBarItem } from '../../../../ds'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Params } from '@genoffice/i18n'
import { cssRgb } from '../../../../../../../pdf/src/renderer/DrawLayer'
import { Sheet } from '../../../../components/Sheet'
import type { MobileStringKey } from '../../../../i18n/strings'
import { useBackLayer } from '../../../../shell/backStack'
import type { EditorQuickActionItem } from '../../../../shell/EditorShell'
import type { PdfToolId } from '../../edit/types'
import { INK_BAR_TABLET, inkPhoneRows, type InkBarEntry } from './barLayout'
import {
  IconInkCollapse,
  IconInkEraser,
  IconInkExpand,
  IconInkHandHighlighter,
  IconInkLasso,
  IconInkMore,
  IconInkPenMenu,
  IconInkSign,
  IconInkTextBox,
  IconInkTextHighlighter,
} from './icons'
import { PenMenu } from './PenMenu'
import { InkKindIcon, inkWidthSamplePx, presetLabel, PresetWindow } from './PresetWindow'
import type { PdfInkState } from './types'
import type { InkStateActions } from './useInkState'
import type { IconProps } from '../../../../components/icons/svgIcon'

type T = (key: MobileStringKey, params?: Params) => string

/** Which window of the bar is open: the chosen slot's, the pen menu, the tool's own, or [⋯]. */
export type InkWindow = 'preset' | 'menu' | 'tool' | 'more' | null

const TOOL_ENTRIES: Readonly<
  Record<
    Exclude<PdfToolId, 'pen'>,
    { readonly label: MobileStringKey; readonly Icon: (props: IconProps) => ReactNode }
  >
> = {
  handHighlighter: { label: 'pdfInkToolHandHighlighter', Icon: IconInkHandHighlighter },
  highlighter: { label: 'pdfInkToolTextHighlighter', Icon: IconInkTextHighlighter },
  eraser: { label: 'pdfInkToolEraser', Icon: IconInkEraser },
  lasso: { label: 'pdfInkToolLasso', Icon: IconInkLasso },
  textbox: { label: 'pdfInkToolTextBox', Icon: IconInkTextBox },
  sign: { label: 'pdfInkToolSign', Icon: IconInkSign },
}

export interface InkBarProps {
  readonly t: T
  /** 'top': a tablet row under the app bar; 'bottom': the phone's bottom bar. */
  readonly layout: 'top' | 'bottom'
  /** Names beside the tool icons (a wide tablet row). */
  readonly showNames: boolean
  /** The window width, CSS px: a phone bar puts in each row only what fits. */
  readonly width: number
  readonly activeTool: PdfToolId | null
  readonly ink: PdfInkState
  readonly actions: InkStateActions
  /** The window of the tool that is on, when its feature has one. */
  readonly toolPanel: ReactNode | null
  /** The document entries of the bar's [⋯]. */
  readonly moreItems: readonly EditorQuickActionItem[]
  /** Turns a tool on, or every tool off (the frame tells the feature). */
  onTool(tool: PdfToolId | null): void
}

export function InkBar(props: InkBarProps) {
  const { t, layout, showNames, width, activeTool, ink, actions, toolPanel, onTool } = props
  const [open, setOpen] = useState<InkWindow>(null)
  const [expanded, setExpanded] = useState(false)
  const dockRef = useRef<HTMLDivElement | null>(null)
  const phone = layout === 'bottom'
  // the pen menu and [⋯] are sheets on a phone ([⋯] on a tablet too); the rest float by the bar
  const inlineOpen = open === 'preset' || open === 'tool' || (open === 'menu' && !phone)

  // a tool changed by anyone (a feature turning itself off) closes the window of the old one
  const lastTool = useRef(activeTool)
  useEffect(() => {
    if (lastTool.current === activeTool) return
    lastTool.current = activeTool
    setOpen((prev) => (prev === 'preset' || prev === 'tool' ? null : prev))
  }, [activeTool])
  // a tool window without content (its feature has none now) is not left open
  useEffect(() => {
    if (open === 'tool' && toolPanel === null) setOpen(null)
  }, [open, toolPanel])

  // Back closes a window (a tool on holds no history entry of its own: a save reloads the
  // document and turns the tools off without moving the history)
  useBackLayer(inlineOpen, () => setOpen(null))

  // a press anywhere outside the bar and its windows closes a window; the bar decides for itself
  useEffect(() => {
    if (!inlineOpen) return
    const outside = (e: PointerEvent) => {
      const dock = dockRef.current
      if (dock && e.target instanceof Node && dock.contains(e.target)) return
      setOpen(null)
    }
    window.addEventListener('pointerdown', outside, true)
    return () => window.removeEventListener('pointerdown', outside, true)
  }, [inlineOpen])

  const toggle = (which: Exclude<InkWindow, null>) =>
    setOpen((prev) => (prev === which ? null : which))
  const fold = () => setExpanded(false)

  // The chosen tool pressed again opens its window; pressed once more (window open) it closes
  // the window and turns the tool off, so the pages take finger taps again. A press outside or
  // Back closes the window only.
  const pressPreset = (index: number) => {
    if (activeTool === 'pen' && ink.presetIndex === index) {
      if (ink.shape !== null) {
        // the slot brings the pen back from a shape
        ink.setShape(null)
        setOpen(null)
      } else if (open === 'preset') {
        setOpen(null)
        onTool(null)
      } else {
        setOpen('preset')
      }
      return
    }
    actions.choosePreset(index)
    ink.setShape(null)
    setOpen(null)
    fold()
    onTool('pen')
  }

  const pressTool = (tool: Exclude<PdfToolId, 'pen'>) => {
    if (activeTool === tool) {
      if (toolPanel !== null && open !== 'tool') setOpen('tool')
      else {
        setOpen(null)
        onTool(null)
      }
      return
    }
    setOpen(null)
    fold()
    onTool(tool)
  }

  const itemOf = (entry: InkBarEntry): EditBarItem => {
    switch (entry.kind) {
      case 'separator':
        return { id: 'sep', kind: 'separator' }
      case 'preset': {
        const preset = ink.presets[entry.index]!
        const on = activeTool === 'pen' && ink.presetIndex === entry.index
        return {
          id: `preset-${entry.index}`,
          kind: 'toggle',
          pressed: on,
          label: presetLabel(t, entry.index, preset),
          icon: (
            <span className="m-pdf-ink-preset-glyph" aria-hidden="true">
              <InkKindIcon kind={preset.kind} size={iconPx('m')} />
              <span
                className="m-pdf-ink-preset-line"
                // the slot's document color and width, as it will write
                style={{ background: cssRgb(preset.color), height: inkWidthSamplePx(preset.width) }}
              />
            </span>
          ),
          onPress: () => pressPreset(entry.index),
          testId: `pdf-ink-preset-${entry.index}`,
        }
      }
      case 'penMenu':
        return {
          id: 'penMenu',
          kind: 'disclosure',
          expanded: open === 'menu',
          label: t('pdfInkPenMenu'),
          icon: <IconInkPenMenu size={iconPx('m')} />,
          onPress: () => {
            if (phone) fold()
            toggle('menu')
          },
          testId: 'pdf-ink-pen-menu',
        }
      case 'tool': {
        const { label, Icon } = TOOL_ENTRIES[entry.tool]
        return {
          id: entry.tool,
          kind: 'toggle',
          pressed: activeTool === entry.tool,
          label: t(label),
          icon: <Icon size={iconPx('m')} />,
          showLabel: showNames,
          onPress: () => pressTool(entry.tool),
          testId: `pdf-tool-${entry.tool}`,
        }
      }
      case 'more':
        return {
          id: 'more',
          kind: 'disclosure',
          expanded: open === 'more',
          label: t('pdfInkMore'),
          icon: <IconInkMore size={iconPx('m')} />,
          onPress: () => {
            fold()
            toggle('more')
          },
          testId: 'pdf-ink-more',
        }
    }
  }
  // separators need stable keys: number them by place
  const itemsOf = (entries: readonly InkBarEntry[], prefix: string): EditBarItem[] =>
    entries.map((entry, i) =>
      entry.kind === 'separator' ? { id: `${prefix}-sep-${i}`, kind: 'separator' } : itemOf(entry),
    )

  const index = ink.presetIndex
  const phoneRows = inkPhoneRows(width)
  const windows = (
    <>
      {open === 'preset' && (
        <PresetWindow
          t={t}
          index={index}
          preset={ink.presets[index]!}
          onChange={(preset) => actions.changePreset(index, preset)}
        />
      )}
      {open === 'tool' && toolPanel !== null && (
        <div className="m-pdf-ink-window" data-testid="pdf-ink-tool-window">
          {toolPanel}
        </div>
      )}
      {open === 'menu' && !phone && (
        <div
          className="m-pdf-ink-window m-pdf-ink-menu-window"
          role="group"
          aria-label={t('pdfInkPenMenu')}
          data-testid="pdf-ink-pen-menu-window"
        >
          <div className="m-pdf-ink-window-head">
            <span className="m-pdf-ink-window-title">{t('pdfInkPenMenu')}</span>
            <span className="m-pdf-ink-window-hint">{t('pdfInkPenMenuHint')}</span>
          </div>
          {menuBody(2)}
        </div>
      )}
    </>
  )

  function menuBody(columns: 1 | 2) {
    return (
      <PenMenu
        t={t}
        columns={columns}
        shape={activeTool === 'pen' ? ink.shape : null}
        settings={ink.settings}
        fingerDraws={ink.penPrefs.fingerDraws}
        fingerTapUndo={ink.fingerTapUndo}
        onShape={(shape) => {
          ink.setShape(shape)
          setOpen(null)
          onTool('pen')
        }}
        onSetting={actions.setSetting}
        onFingerDraws={actions.setFingerDraws}
        onFingerTapUndo={actions.setFingerTapUndo}
        onZoomWriting={() => {
          setOpen(null)
          ink.setZoomWriting(true)
        }}
      />
    )
  }

  const moreRows: ActionItem[] = props.moreItems.map((item) => ({
    id: item.id,
    label: item.label,
    icon: item.icon ?? <IconInkMore size={iconPx('m')} />,
    disabled: item.disabled,
    testId: `pdf-ink-more-${item.id}`,
    onSelect: () => {
      setOpen(null)
      item.onPress()
    },
  }))

  const sheets = (
    <>
      {phone && (
        <Sheet
          open={open === 'menu'}
          title={t('pdfInkPenMenu')}
          closeLabel={t('cancel')}
          onClose={() => setOpen(null)}
          testId="pdf-ink-pen-menu-sheet"
        >
          {menuBody(1)}
        </Sheet>
      )}
      <Sheet
        open={open === 'more'}
        title={t('pdfInkMore')}
        closeLabel={t('cancel')}
        onClose={() => setOpen(null)}
        testId="pdf-ink-more-sheet"
      >
        <ActionList items={moreRows} testId="pdf-ink-more-list" />
      </Sheet>
    </>
  )

  // the sheets stay out of the dock: its stacking context would hold them under the app bar
  if (!phone) {
    return (
      <>
        <div className="m-pdf-ink-dock" data-layout="top" ref={dockRef} data-testid="pdf-ink-dock">
          <EditBar
            label={t('pdfInkBar')}
            edge="top"
            items={itemsOf(INK_BAR_TABLET.items, 'main')}
            trailing={itemsOf(INK_BAR_TABLET.trailing, 'end')}
            testId="pdf-ink-bar"
          />
          {windows}
        </div>
        {sheets}
      </>
    )
  }
  return (
    <>
      <div className="m-pdf-ink-dock" data-layout="bottom" ref={dockRef} data-testid="pdf-ink-dock">
        {windows}
        {expanded &&
          phoneRows.extraRows.map((row, r) => (
            <div key={r} className="m-pdf-ink-extra-row">
              <EditBar
                label={t('pdfInkMoreTools')}
                items={itemsOf(row, `extra${r}`)}
                testId={r === 0 ? 'pdf-ink-extra-row' : `pdf-ink-extra-row-${r}`}
              />
            </div>
          ))}
        <EditBar
          label={t('pdfInkBar')}
          items={itemsOf(phoneRows.base, 'base')}
          trailing={[
            {
              id: 'expand',
              kind: 'disclosure',
              expanded,
              label: expanded ? t('pdfInkFold') : t('pdfInkMoreTools'),
              icon: expanded ? (
                <IconInkCollapse size={iconPx('m')} />
              ) : (
                <IconInkExpand size={iconPx('m')} />
              ),
              onPress: () => setExpanded((on) => !on),
              testId: 'pdf-ink-expand',
            },
          ]}
          testId="pdf-ink-bar"
        />
      </div>
      {sheets}
    </>
  )
}
