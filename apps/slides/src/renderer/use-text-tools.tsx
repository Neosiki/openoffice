/**
 * The text tools of the Home and Insert tabs: what the buttons show of the text picked, and the dialogs
 * they open. App hands `ribbon` to the ribbon and draws `dialogs`.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { TextVert } from '../shared/ipc'
import type { ActionCtx } from './action-context'
import { pasteAs } from './clipboard-actions'
import { AutoCorrectDialog } from './components/AutoCorrectDialog'
import { EquationDialog } from './components/InsertDialogs'
import { PasteSpecialDialog } from './components/PasteSpecialDialog'
import { ReplaceFontsDialog } from './components/ReplaceFontsDialog'
import { SymbolDialog } from './components/SymbolDialog'
import { ColumnsDialog, FontDialog, ParagraphDialog } from './components/TextDialogs'
import {
  equationAt,
  equationTargetNow,
  insertEquation,
  type EquationTarget,
} from './equation-actions'
import { t } from './i18n/locale'
import { pasteFormats, type PasteFormat } from './paste-special'
import { paraFormats, pickedText, runsOf } from './picked-text'
import { onScript, replaceFont, type ParaAlign } from './style-actions'
import {
  insertAtEditSelection,
  restoreEditSelection,
  saveEditSelection,
  toggleFormat,
} from './TextEditOverlay'
import {
  applyColumns,
  applyFontPatch,
  applyParagraphPatch,
  columnTargets,
  readColumns,
  readFontValues,
  readParagraphValues,
  type ColumnsValues,
  type FontDialogValues,
  type ParagraphDialogValues,
} from './text-dialogs'
import {
  applyTextAnchor,
  applyTextDirection,
  readTextBody,
  type TextAnchor,
  type TextBodyState,
} from './text-direction'
import { liveTextFmt, sameTextFmt, textFmtOf, type TextFmtState } from './text-fmt-state'

/** What the ribbon needs of all this */
export interface TextRibbon {
  /** the on/off formats of the text picked or at the caret; null without text */
  fmt: TextFmtState | null
  /** the direction and the vertical alignment the picked text shares */
  body: TextBodyState
  /** columns of the boxes picked: null without any, 0 when they differ */
  columns: number | null
  /** the line spacing the picked paragraphs share, in percent */
  lineSpacingPct: number | null
  setScript: (kind: 'superscript' | 'subscript') => void
  setDirection: (vert: TextVert) => void
  setAnchor: (anchor: TextAnchor) => void
  setColumns: (count: number) => void
  openFont: () => void
  openParagraph: () => void
  openColumns: () => void
  /** the text box part of the Format pane */
  openTextOptions: () => void
  openPasteSpecial: () => void
  openReplaceFonts: () => void
  openSymbol: () => void
  openEquation: () => void
  openAutoCorrect: () => void
}

type Dialog =
  | { kind: 'font'; initial: FontDialogValues }
  | { kind: 'paragraph'; initial: ParagraphDialogValues }
  | { kind: 'columns'; initial: ColumnsValues }
  | { kind: 'paste'; formats: PasteFormat[] }
  | { kind: 'equation'; target?: EquationTarget; latex?: string }
  | { kind: 'replaceFonts' | 'symbol' | 'autoCorrect' }

export interface TextTools {
  ribbon: TextRibbon
  dialogs: ReactNode
  /** Double-click on an equation of the open text */
  editEquation: (para: number, run: number) => void
  /** A button changed the open text without moving the caret: read its formats again */
  refresh: () => void
}

export function useTextTools({
  ctxRef,
  view,
  font,
  align,
  openTextOptions,
}: {
  ctxRef: { current: ActionCtx }
  /** what of the context the buttons are read from, as this render has it */
  view: Pick<
    ActionCtx,
    'selectedIds' | 'findNodeCtx' | 'tableSelection' | 'editing' | 'editingCell'
  >
  font: { family: string; sizePt: number; sizeMixed?: boolean } | null
  align: ParaAlign | null
  openTextOptions: () => void
}): TextTools {
  const { selectedIds, findNodeCtx, tableSelection, editing, editingCell } = view
  const typing = !!editing || !!editingCell
  const getCtx = useCallback(() => ctxRef.current, [ctxRef])

  const [live, setLive] = useState<TextFmtState | null>(null)
  const refresh = useCallback(() => {
    if (!document.activeElement?.closest('.slide-text-editor')) return
    const now = liveTextFmt()
    setLive((was) => (was && sameTextFmt(was, now) ? was : now))
  }, [])
  useEffect(() => {
    if (!typing) return setLive(null)
    refresh()
    const events = ['selectionchange', 'input', 'keyup'] as const
    for (const event of events) document.addEventListener(event, refresh)
    return () => {
      for (const event of events) document.removeEventListener(event, refresh)
    }
  }, [typing, refresh])

  const read = useMemo(() => {
    const at = { selectedIds, findNodeCtx, tableSelection, editing, editingCell }
    const text = pickedText(at)
    const spacings = new Set(paraFormats(text).map((p) => p.lineSpacingPct ?? null))
    const counts = new Set(columnTargets(at).map(({ now }) => now.count))
    return {
      fmt: textFmtOf(runsOf(text)),
      body: readTextBody(at),
      columns: counts.size ? (counts.size === 1 ? [...counts][0]! : 0) : null,
      lineSpacingPct: spacings.size === 1 ? [...spacings][0]! : null,
    }
  }, [selectedIds, findNodeCtx, tableSelection, editing, editingCell])

  const [dialog, setDialog] = useState<Dialog | null>(null)
  // a dialog takes the focus: the text selection it acts on is kept aside, and given back
  const open = useCallback((next: Dialog) => {
    saveEditSelection()
    setDialog(next)
  }, [])
  const close = useCallback(() => {
    setDialog(null)
    restoreEditSelection()
  }, [])

  const openPasteSpecial = useCallback(async () => {
    const { editing: box, editingCell: cell } = ctxRef.current
    saveEditSelection()
    const formats = pasteFormats(await window.slidesApi.clipboardContents(), !!box || !!cell)
    if (formats.length) setDialog({ kind: 'paste', formats })
  }, [ctxRef])
  const editEquation = useCallback(
    async (para: number, run: number) => {
      const found = await equationAt(ctxRef.current, para, run)
      if (!found) return
      const { target, latex } = found
      if (latex === null) ctxRef.current.setStatus(t('appStatusEquationDisplayOnly'))
      else setDialog({ kind: 'equation', target, latex })
    },
    [ctxRef],
  )

  const ribbon: TextRibbon = {
    ...read,
    fmt: typing ? live : read.fmt,
    setScript: (kind) => {
      if (typing) toggleFormat(kind)
      else onScript(ctxRef.current, kind)
      refresh()
    },
    setDirection: (vert) => applyTextDirection(getCtx, vert),
    setAnchor: (anchor) => applyTextAnchor(getCtx, anchor),
    setColumns: (count) => applyColumns(getCtx, { count }),
    openFont: () => open({ kind: 'font', initial: readFontValues(ctxRef.current, font) }),
    openParagraph: () =>
      open({
        kind: 'paragraph',
        initial: readParagraphValues(ctxRef.current, align, font?.sizePt),
      }),
    openColumns: () => open({ kind: 'columns', initial: readColumns(ctxRef.current) }),
    openTextOptions,
    openPasteSpecial: () => void openPasteSpecial(),
    openReplaceFonts: () => setDialog({ kind: 'replaceFonts' }),
    openSymbol: () => open({ kind: 'symbol' }),
    openEquation: () => {
      const target = equationTargetNow(ctxRef.current)
      open({ kind: 'equation', ...(target ? { target } : {}) })
    },
    openAutoCorrect: () => open({ kind: 'autoCorrect' }),
  }

  const dialogs = (() => {
    switch (dialog?.kind) {
      case 'font':
        return (
          <FontDialog
            initial={dialog.initial}
            onClose={close}
            onApply={(patch) => {
              setDialog(null)
              applyFontPatch(ctxRef.current, patch)
              refresh()
            }}
          />
        )
      case 'paragraph':
        return (
          <ParagraphDialog
            initial={dialog.initial}
            onClose={close}
            onApply={(patch) => {
              setDialog(null)
              applyParagraphPatch(ctxRef.current, patch)
            }}
          />
        )
      case 'columns':
        return (
          <ColumnsDialog
            initial={dialog.initial}
            onClose={close}
            onApply={(columns) => {
              close()
              applyColumns(getCtx, columns)
            }}
          />
        )
      case 'paste':
        return (
          <PasteSpecialDialog
            formats={dialog.formats}
            onClose={close}
            onPaste={(format) => {
              setDialog(null)
              void pasteAs(ctxRef.current, format)
            }}
          />
        )
      case 'equation':
        return (
          <EquationDialog
            initial={dialog.latex}
            onClose={close}
            onInsert={(latex) => {
              close()
              void insertEquation(getCtx, latex, dialog.target)
            }}
          />
        )
      case 'replaceFonts':
        return (
          <ReplaceFontsDialog
            onClose={close}
            onReplace={(from, to) => replaceFont(ctxRef.current, from, to)}
          />
        )
      case 'symbol':
        return <SymbolDialog onClose={close} onInsert={insertAtEditSelection} />
      case 'autoCorrect':
        return <AutoCorrectDialog onClose={close} />
      default:
        return null
    }
  })()

  return { ribbon, dialogs, editEquation: (p, r) => void editEquation(p, r), refresh }
}
