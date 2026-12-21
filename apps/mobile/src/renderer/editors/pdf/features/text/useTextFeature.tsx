// The Text box tool (spec 3.7, S9; PC "annotation text box" and "edit text"): a tap on empty
// page area opens a new annotation text box (a FreeText `freetext` drawing, freeTextModel.ts),
// a tap on document text opens its block (PC text-block.ts) for editing in place (PC
// textEdits). Text boxes, pending or saved in the file, reopen to change their text, style and
// width, move by a drag and delete as a whole. Pending page-text inserts (PC textInserts, which
// only the AI and older recovery copies still make) preview the PC way, reopen, move and delete.
// Nothing here writes outside `services.dispatch`, and nothing changes unless the
// document is in edit mode with this tool on.
import './text.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { viewToPdf } from '../../../../../../../pdf/src/renderer/annotations'
import {
  isBlockEditOf,
  patchPendingEdits,
  planAiTextEdit,
  visibleInk,
  type LocalTextEdit,
} from '../../../../../../../pdf/src/renderer/text-edit-preview'
import type { TextBlock } from '../../../../../../../pdf/src/renderer/text-block'
import { joinBlockLines, spliceBlockText } from '../../../../../../../pdf/src/renderer/text-wrap'
import type { TextEditInput } from '../../../../../../../pdf/src/shared/ipc'
import type { SavedFreeTextRead } from '../../../../../../../pdf/src/shared/saved-annots'
import { useBackLayer } from '../../../../shell/backStack'
import type { Op, PdfFeatureChrome, PdfFeatureContext, PdfFeaturePage } from '../../edit/types'
import type { PdfSelectedText } from '../../view/textSelectionModel'
import {
  freeTextBoxesOn,
  freeTextDraftAt,
  freeTextDraftOf,
  freeTextDraftUnchanged,
  freeTextEditOf,
  moveTextBoxOps,
  newFreeTextDrawing,
  type FreeTextDraft,
  type TextBoxItem,
} from './freeTextModel'
import { createPageText, type PageText } from './pageText'
import { TextPageLayer } from './TextPageLayer'
import { TextStyleBar } from './TextStyleBar'
import {
  blockAt,
  charList,
  DEFAULT_TEXT_COLOR,
  DEFAULT_TEXT_FONT,
  DEFAULT_TEXT_SIZE,
  draftFromPendingEdit,
  draftFromPendingInsert,
  editDraftFor,
  editDraftIsOriginal,
  editDraftUnchanged,
  editInputOf,
  fontIdsIn,
  insertInputOf,
  insertStyleOf,
  lineDraftFor,
  pageHasText,
  predictEditFont,
  stepTextSize,
  textEditListOps,
  uncoverableChars,
  type EditDraft,
  type InsertDraft,
  type TextDraft,
  type TextFontId,
} from './textModel'

/** Finger tolerance around text blocks, CSS px. */
const BLOCK_SLOP_PX = 8

type InsertStyle = Pick<InsertDraft, 'fontSize' | 'color' | 'font' | 'bold'>
type SelectionRequest = PdfSelectedText & { readonly remove: boolean }

/** The saved text boxes of one open document, by original page index (spec S12, T9 reader). */
interface SavedBoxes {
  readonly model: unknown
  readonly byPage: ReadonlyMap<number, readonly SavedFreeTextRead[]>
}

const NO_SAVED: readonly SavedFreeTextRead[] = []

export function useTextFeature(ctx: PdfFeatureContext): PdfFeatureChrome {
  const { editing, toolActive, services, model, edits, t } = ctx
  const active = editing && toolActive
  const ctxRef = useRef(ctx)
  ctxRef.current = ctx
  const activeRef = useRef(active)
  activeRef.current = active

  const [draft, setDraftState] = useState<TextDraft | null>(null)
  const [selectionRequest, setSelectionRequest] = useState<SelectionRequest | null>(null)
  const draftRef = useRef<TextDraft | null>(null)
  /** Bumped by every change the person makes to the open box (not by background probes):
      a commit that awaited the engine applies only if nothing was typed meanwhile. */
  const userRevRef = useRef(0)
  const setDraft = useCallback((next: TextDraft | null) => {
    draftRef.current = next
    setDraftState(next)
  }, [])
  const setUserDraft = useCallback(
    (next: TextDraft | null) => {
      userRevRef.current += 1
      setDraft(next)
    },
    [setDraft],
  )
  const cancelDraft = useCallback(() => setUserDraft(null), [setUserDraft])
  useBackLayer(active && draft !== null, cancelDraft)
  const [busy, setBusyState] = useState(false)
  const busyRef = useRef(false)
  const setBusy = (b: boolean) => {
    busyRef.current = b
    setBusyState(b)
  }
  /** The style new text boxes start with (the last one confirmed, this session). */
  const insertStyleRef = useRef<InsertStyle>({
    fontSize: DEFAULT_TEXT_SIZE,
    color: DEFAULT_TEXT_COLOR,
    font: DEFAULT_TEXT_FONT,
    bold: false,
  })
  /** Scanned pages already told about, per document. */
  const scannedToldRef = useRef(new Set<number>())
  /** The "other apps' boxes are redrawn" notice was shown for this document (spec S12). */
  const redrawToldRef = useRef(false)

  // The file's own text boxes, read once per document when the tool first needs them: to pick
  // and change them, and to draw one a pending move took off the page bitmap
  const [savedBoxes, setSavedBoxes] = useState<SavedBoxes | null>(null)
  const movesSavedBox = (edits.annotMoves ?? []).some((m) => m.annot.type === 'freetext')
  const needSaved = (active || movesSavedBox) && savedBoxes?.model !== model
  useEffect(() => {
    if (!needSaved) return
    let stale = false
    const done = (byPage: Map<number, SavedFreeTextRead[]>) => {
      if (!stale) setSavedBoxes({ model, byPage })
    }
    const pages = model.pages.map((_, i) => i)
    const password = model.encrypted ? (model.password ?? '') : undefined
    void Promise.resolve()
      .then(() => services.engine().readSavedAnnots(model.originalBytes, pages, password))
      .then((answer) => {
        const byPage = new Map<number, SavedFreeTextRead[]>()
        for (const page of answer)
          byPage.set(
            page.pageIndex,
            page.annots.filter((a): a is SavedFreeTextRead => a.type === 'freetext'),
          )
        done(byPage)
      })
      .catch(() => done(new Map()))
    return () => {
      stale = true
    }
  }, [model, needSaved, services])
  const savedByPage = savedBoxes?.model === model ? savedBoxes.byPage : null

  // Page text is per document: a save reloads the document and starts over
  const pageText = useMemo<PageText>(() => createPageText(model), [model])
  const pageTextRef = useRef(pageText)
  pageTextRef.current = pageText
  useEffect(() => {
    scannedToldRef.current = new Set()
    redrawToldRef.current = false
    setDraft(null)
  }, [model, setDraft])

  const toast = useCallback(
    (message: string, tone: 'info' | 'error' = 'info') => services.showToast({ message, tone }),
    [services],
  )
  const canDraw = useCallback(
    (text: string, font?: string, bold?: boolean, italic?: boolean) =>
      services.engine().canDrawText(text, font, bold, italic),
    [services],
  )

  // ── opening drafts ────────────────────────────────────────────────────────

  /** Dry-run the draft's run once (PC startBlockEdit probe) and read its fonts' names. */
  const probeEditDraft = useCallback(
    (d: EditDraft) => {
      const sameDraft = (cur: TextDraft | null): cur is EditDraft =>
        !!cur && cur.kind === 'edit' && cur.rect === d.rect && cur.pageIndex === d.pageIndex
      const pt = pageTextRef.current
      void runFontNamesOf(pt, d).then((runFontNames) => {
        const cur = draftRef.current
        if (sameDraft(cur)) setDraft({ ...cur, runFontNames })
      })
      if (d.editId) return
      const probe: TextEditInput = {
        pageIndex: d.pageIndex,
        rect: d.rect,
        oldText: d.oldText,
        newText: d.oldText,
        fontSize: d.fontSize,
      }
      void services
        .engine()
        .validateTextEdits(services.getModel().originalBytes, [probe])
        .then(([v]) => {
          const cur = draftRef.current
          if (!v || !sameDraft(cur)) return
          if (v.invisible) {
            // An OCR layer over a page picture: nothing visible to edit (scan edits are 2nd edition)
            setDraft(null)
            toast(t('pdfTextScannedPage'))
            return
          }
          if (v.reason) {
            // The block cannot be matched as one unit: the tapped line instead (PC fallback),
            // only while the draft is untouched
            if (cur.block && cur.tapLine && cur.value === (cur.foldBase ?? cur.oldText)) {
              void pageTextRef.current.entry(cur.pageIndex).then((entry) => {
                if (!sameDraft(draftRef.current) || !cur.tapLine) return
                const line = lineDraftFor(cur.pageIndex, cur.tapLine, entry)
                setDraft(line)
                probeEditDraftRef.current(line)
              })
            }
            return
          }
          const ink = v.baseColor ? visibleInk(v.baseColor, undefined) : undefined
          setDraft({
            ...cur,
            ...(v.bounds ? { cover: v.bounds } : {}),
            ...(ink && !cur.seedInk ? { seedInk: ink } : {}),
          })
        })
        .catch(() => {
          // the cover falls back to the run's rect; the commit validates again
        })
    },
    [services, setDraft, t, toast],
  )
  const probeEditDraftRef = useRef(probeEditDraft)
  probeEditDraftRef.current = probeEditDraft

  const openEditDraft = useCallback(
    (d: EditDraft) => {
      setUserDraft(d)
      probeEditDraft(d)
    },
    [probeEditDraft, setUserDraft],
  )

  /** A new annotation text box whose top-left corner is the tap (spec S9). */
  const openBoxAt = useCallback(
    (pageIndex: number, vx: number, vy: number) => {
      setUserDraft(freeTextDraftAt(pageIndex, vx, vy, insertStyleRef.current))
    },
    [setUserDraft],
  )

  /** Document text under a tap: a pending edit of the block, a fold of pending line
      edits inside it (PC foldBlockValue), or a fresh draft. */
  const openBlock = useCallback(
    (pageIndex: number, block: TextBlock, py: number, request?: SelectionRequest) => {
      const pt = pageTextRef.current
      void pt.entry(pageIndex).then((entry) => {
        if (!activeRef.current || draftRef.current || pt !== pageTextRef.current) return
        const open = (draft: EditDraft) => {
          if (!request) {
            openEditDraft(draft)
            return
          }
          const text = request.text
          const index = draft.value.indexOf(text)
          if (!text.trim() || index < 0 || index !== draft.value.lastIndexOf(text)) {
            if (request.remove) toast(ctxRef.current.t('pdfTextNoMatch'))
            openEditDraft(draft)
            return
          }
          const end = index + text.length
          openEditDraft(
            request.remove
              ? {
                  ...draft,
                  value: draft.value.slice(0, index) + draft.value.slice(end),
                  initialSelection: [index, index],
                }
              : { ...draft, initialSelection: [index, end] },
          )
        }
        const pending = services.getEdits().textEdits.filter((e) => e.input.pageIndex === pageIndex)
        const owner = pending.find((e) => isBlockEditOf(e, block))
        if (owner) {
          open(draftFromPendingEdit(owner, entry))
          return
        }
        const fresh = editDraftFor(pageIndex, block, entry, py)
        const inside = pending.filter((e) => {
          if (e.input.blockSource !== undefined || e.input.translate) return false
          const r = e.input.rect
          const cx = (r[0] + r[2]) / 2
          const cy = (r[1] + r[3]) / 2
          return (
            cx >= block.rect[0] && cx <= block.rect[2] && cy >= block.rect[1] && cy <= block.rect[3]
          )
        })
        if (inside.length === 0) {
          open(fresh)
          return
        }
        if (!fresh.block) {
          // One line with a pending edit: reopen it
          open(draftFromPendingEdit(inside[0]!, entry))
          return
        }
        const folded = spliceBlockText(
          joinBlockLines(block.lines.map((l) => l.text)),
          inside.map((e) => ({ oldText: e.input.oldText, newText: e.input.newText })),
        )
        if (folded === null) {
          open(draftFromPendingEdit(inside[0]!, entry))
          return
        }
        open({
          ...fresh,
          value: folded,
          foldBase: folded,
          foldedIds: inside.map((e) => e.id),
        })
      })
    },
    [openEditDraft, services, toast],
  )

  useEffect(() => {
    if (!selectionRequest) return
    setSelectionRequest(null)
    if (!active) return
    const pt = pageText
    const {
      pageIndex,
      at: [x, y],
    } = selectionRequest
    void pt.blocks(pageIndex).then((blocks) => {
      if (!activeRef.current || draftRef.current || pt !== pageTextRef.current) return
      const block = blockAt(blocks, x, y, BLOCK_SLOP_PX / (ctxRef.current.viewer?.getScale() ?? 1))
      if (block) openBlock(pageIndex, block, y, selectionRequest)
      else toast(ctxRef.current.t('pdfTextNoMatch'))
    })
  }, [active, openBlock, pageText, selectionRequest, toast])

  const requestSelectionEdit = (selection: PdfSelectedText, remove: boolean) => {
    if (!ctxRef.current.editing || draftRef.current || busyRef.current) return
    setSelectionRequest({ ...selection, remove })
    ctxRef.current.setActiveTool('textbox')
  }

  // ── committing ────────────────────────────────────────────────────────────

  const dispatch = useCallback(
    (ops: Op[]): boolean => {
      if (ops.length === 0) return true
      const plan = services.dispatch(ops)
      if (plan.failures.length > 0) {
        toast(plan.failures[0]!.error, 'error')
        return false
      }
      return true
    },
    [services, toast],
  )

  const commitInsert = useCallback(
    async (d: InsertDraft): Promise<boolean> => {
      const rev = userRevRef.current
      if (d.value.trim() === '') {
        if (d.insertId && !dispatch([{ op: 'removeTextInsert', id: d.insertId }])) return false
        setDraft(null)
        return true
      }
      // Gate on a face the save can embed now, not at save time (PC confirmTextInsert)
      const bad = await uncoverableChars(canDraw, d.value, d.font, d.bold).catch(() => [])
      if (userRevRef.current !== rev || !draftRef.current) return false
      if (bad.length > 0) {
        toast(t('pdfTextCannotDraw', { chars: charList(bad) }), 'error')
        return false
      }
      const ok = d.insertId
        ? dispatch([{ op: 'patchTextInsert', id: d.insertId, input: insertStyleOf(d) }])
        : dispatch([
            {
              op: 'addTextInsert',
              id: services.newId(),
              input: insertInputOf(d, ctxRef.current.pageGeom(d.pageIndex)),
            },
          ])
      if (!ok) return false
      insertStyleRef.current = { fontSize: d.fontSize, color: d.color, font: d.font, bold: d.bold }
      setDraft(null)
      return true
    },
    [canDraw, dispatch, services, setDraft, t, toast],
  )

  const commitEdit = useCallback(
    async (d: EditDraft): Promise<boolean> => {
      const rev = userRevRef.current
      const prev = services.getEdits().textEdits
      const existing = d.editId ? prev.find((e) => e.id === d.editId) : undefined
      if (editDraftUnchanged(d, existing)) {
        setDraft(null)
        return true
      }
      const owned = [...(existing ? [existing.id] : []), ...(d.foldedIds ?? [])]
      if (editDraftIsOriginal(d)) {
        // Back to what the document says: the pending edits are moot
        if (!dispatch(owned.map((id): Op => ({ op: 'removeTextEdit', id })))) return false
        setDraft(null)
        return true
      }
      const input = editInputOf(d, pageTextRef.current.blocksNow(d.pageIndex))
      if (input === 'overflow') {
        toast(t('pdfTextOverflow'), 'error')
        return false
      }
      const outcome =
        input.newText === ''
          ? ({ kind: 'ok' } as const)
          : await predictEditFont(
              canDraw,
              input.newText,
              d.knownChars,
              d.font,
              !!d.bold,
              d.runFontNames ?? (await runFontNamesOf(pageTextRef.current, d)),
            ).catch(() => ({ kind: 'ok' }) as const)
      if (userRevRef.current !== rev || !draftRef.current) return false
      if (outcome.kind === 'blocked') {
        toast(t('pdfTextCannotDraw', { chars: charList(outcome.chars) }), 'error')
        return false
      }
      const bytes = services.getModel().originalBytes
      const planned = await planAiTextEdit(
        () => services.getEdits().textEdits.filter((e) => !owned.includes(e.id)),
        input,
        async (e) => (await services.engine().validateTextEdits(bytes, [e]))[0],
      )
      if (userRevRef.current !== rev || !draftRef.current) return false
      if ('reason' in planned) {
        toast(t('pdfTextNoMatch'), 'error')
        return false
      }
      const id = d.editId ?? planned.owner?.id ?? services.newId()
      const baseInk =
        d.seedInk ?? (planned.baseColor ? visibleInk(planned.baseColor, undefined) : undefined)
      const te: LocalTextEdit = {
        id,
        input: planned.input,
        ...((planned.cover ?? d.cover) ? { cover: planned.cover ?? d.cover } : {}),
        ...(planned.moveBy ? { moveBy: planned.moveBy } : {}),
        ...(baseInk ? { baseInk } : {}),
      }
      const gone = new Set([...planned.gone, ...owned])
      gone.delete(id)
      const now = services.getEdits().textEdits
      if (!dispatch(textEditListOps(now, patchPendingEdits(now, te, gone)))) return false
      if (outcome.kind === 'substitute')
        toast(t('pdfTextFontSubstituted', { chars: charList(outcome.chars) }))
      setDraft(null)
      return true
    },
    [canDraw, dispatch, services, setDraft, t, toast],
  )

  const commitFreeText = useCallback(
    async (d: FreeTextDraft): Promise<boolean> => {
      const rev = userRevRef.current
      const geom = ctxRef.current.pageGeom(d.pageIndex)
      if (d.target && freeTextDraftUnchanged(d, geom)) {
        setDraft(null)
        return true
      }
      const drawing = d.target ? null : newFreeTextDrawing(d, geom)
      if (!d.target && !drawing) {
        setDraft(null)
        return true
      }
      // Glyphs no app font has are refused before the box goes in, not at save time (spec S9)
      const text = drawing?.text ?? d.value
      if (text.trim() !== '') {
        const bad = await uncoverableChars(canDraw, text, d.font, d.bold).catch(() => [])
        if (userRevRef.current !== rev || !draftRef.current) return false
        if (bad.length > 0) {
          toast(t('pdfTextCannotDraw', { chars: charList(bad) }), 'error')
          return false
        }
      }
      if (drawing) {
        if (!dispatch([{ op: 'addDrawing', id: services.newId(), drawing }])) return false
        insertStyleRef.current = {
          fontSize: d.fontSize,
          color: d.color,
          font: d.font,
          bold: d.bold,
        }
        setDraft(null)
        return true
      }
      const edit = freeTextEditOf(d, geom)
      if (edit.refused) {
        // A box with replies only moves or goes as a whole (spec S12, S13): nothing to keep
        toast(t('pdfInkTextReplied'), 'error')
        setDraft(null)
        return true
      }
      if (!dispatch(edit.ops)) return false
      if (edit.redrawsOthers && !redrawToldRef.current) {
        redrawToldRef.current = true
        toast(t('pdfInkTextRedrawOthers'))
      }
      setDraft(null)
      return true
    },
    [canDraw, dispatch, services, setDraft, t, toast],
  )

  const commit = useCallback(async (): Promise<boolean> => {
    const d = draftRef.current
    if (!d) return true
    if (busyRef.current) return false
    setBusy(true)
    try {
      if (d.kind === 'freetext') return await commitFreeText(d)
      return d.kind === 'insert' ? await commitInsert(d) : await commitEdit(d)
    } finally {
      setBusy(false)
    }
  }, [commitEdit, commitFreeText, commitInsert])

  // An open box is part of the document: it counts as unsaved, and a save or share commits it first
  const hasDraft = draft !== null
  const commitRef = useRef(commit)
  commitRef.current = commit
  useEffect(() => {
    if (!hasDraft) return
    return services.registerDraft(async () => {
      await commitRef.current()
    })
  }, [hasDraft, services])

  // Leaving the tool or edit mode commits the open box; text that cannot be kept is dropped
  useEffect(() => {
    if (active || !draftRef.current) return
    void commit().then((ok) => {
      if (!ok) setDraft(null)
    })
  }, [active, commit, setDraft])

  // ── taps ──────────────────────────────────────────────────────────────────

  const onTap = useCallback(
    (pageIndex: number, vx: number, vy: number) => {
      if (!activeRef.current || busyRef.current) return
      if (draftRef.current) {
        // A tap elsewhere confirms the open box (PC: the editor commits on blur)
        void commit()
        return
      }
      const c = ctxRef.current
      const geom = c.pageGeom(pageIndex)
      const [px, py] = viewToPdf(geom, vx, vy)
      const pt = pageTextRef.current
      void pt.entry(pageIndex).then(async (entry) => {
        if (!activeRef.current || draftRef.current) return
        if (!pageHasText(entry)) {
          if (!scannedToldRef.current.has(pageIndex)) {
            scannedToldRef.current.add(pageIndex)
            toast(t('pdfTextScannedPage'))
          }
          openBoxAt(pageIndex, vx, vy)
          return
        }
        const blocks = await pt.blocks(pageIndex)
        if (!activeRef.current || draftRef.current) return
        const scale = c.viewer?.getScale() ?? 1
        const block = blockAt(blocks, px, py, BLOCK_SLOP_PX / Math.max(scale, 0.01))
        if (block) openBlock(pageIndex, block, py)
        else openBoxAt(pageIndex, vx, vy)
      })
    },
    [commit, openBlock, openBoxAt, t, toast],
  )

  const onOpenBox = useCallback(
    (item: TextBoxItem) => {
      if (!activeRef.current || busyRef.current) return
      if (draftRef.current) {
        void commit()
        return
      }
      const c = ctxRef.current
      setUserDraft(freeTextDraftOf(item, c.pageGeom(item.pageIndex)))
      // said as it opens, so nothing typed is lost to the refusal (spec S12)
      if (item.source.kind === 'saved' && item.source.annot.hasReplies)
        toast(c.t('pdfInkTextReplied'))
    },
    [commit, setUserDraft, toast],
  )

  const onMoveBox = useCallback(
    (item: TextBoxItem, dx: number, dy: number) => {
      if (!activeRef.current) return
      dispatch(moveTextBoxOps(item, dx, dy))
    },
    [dispatch],
  )

  const onDraftWidth = useCallback(
    (widthPt: number) => {
      const d = draftRef.current
      if (d?.kind === 'freetext') setUserDraft({ ...d, widthPt })
    },
    [setUserDraft],
  )

  const onOpenInsert = useCallback(
    (id: string) => {
      if (!activeRef.current || busyRef.current) return
      if (draftRef.current) {
        void commit()
        return
      }
      const insert = services.getEdits().textInserts.find((e) => e.id === id)
      if (insert) setUserDraft(draftFromPendingInsert(insert))
    },
    [commit, services, setUserDraft],
  )

  const onMoveInsert = useCallback(
    (id: string, origin: [number, number]) => {
      if (!activeRef.current) return
      dispatch([{ op: 'patchTextInsert', id, input: { origin } }])
    },
    [dispatch],
  )

  const onOpenEdit = useCallback(
    (id: string) => {
      if (!activeRef.current || busyRef.current) return
      if (draftRef.current) {
        void commit()
        return
      }
      const te = services.getEdits().textEdits.find((e) => e.id === id)
      if (!te) return
      void pageTextRef.current
        .entry(te.input.pageIndex)
        .then((entry) => openEditDraft(draftFromPendingEdit(te, entry)))
    },
    [commit, openEditDraft, services],
  )

  const patchDraft = useCallback(
    (patch: (d: TextDraft) => TextDraft) => {
      const d = draftRef.current
      if (d) setUserDraft(patch(d))
    },
    [setUserDraft],
  )

  const onDelete = useCallback(() => {
    const d = draftRef.current
    if (!d || busyRef.current) return
    if (d.kind === 'freetext') {
      // a box in the document goes as a whole (a saved one with a pending move drops it first)
      if (d.target) {
        const edit = freeTextEditOf({ ...d, value: '' }, ctxRef.current.pageGeom(d.pageIndex))
        if (!dispatch(edit.ops)) return
      }
      setDraft(null)
      return
    }
    if (d.kind === 'insert') {
      if (d.insertId && !dispatch([{ op: 'removeTextInsert', id: d.insertId }])) return
      setDraft(null)
      return
    }
    // Delete the whole run, as if the box was emptied and confirmed (PC deleteDraftRun)
    setUserDraft({ ...d, value: '' })
    void commit()
  }, [commit, dispatch, setDraft, setUserDraft])

  // ── chrome ────────────────────────────────────────────────────────────────

  const renderPageOverlay = useCallback(
    (page: PdfFeaturePage) => (
      <TextPageLayer
        page={page}
        inserts={edits.textInserts}
        edits={edits.textEdits}
        boxes={freeTextBoxesOn(page.pageIndex, edits, savedByPage?.get(page.pageIndex) ?? NO_SAVED)}
        draft={draft && draft.pageIndex === page.pageIndex ? draft : null}
        active={active}
        inputLabel={t(draft?.kind === 'edit' ? 'pdfTextEditLabel' : 'pdfTextInputLabel')}
        boxLabel={t('pdfInkToolTextBox')}
        resizeLabel={t('pdfInkTextResize')}
        onTap={onTap}
        onOpenBox={onOpenBox}
        onMoveBox={onMoveBox}
        onDraftWidth={onDraftWidth}
        onOpenInsert={onOpenInsert}
        onMoveInsert={onMoveInsert}
        onOpenEdit={onOpenEdit}
        onDraftValue={(value) => patchDraft((d) => ({ ...d, value }))}
      />
    ),
    [
      active,
      draft,
      edits,
      onDraftWidth,
      onMoveBox,
      onOpenBox,
      savedByPage,
      onMoveInsert,
      onOpenEdit,
      onOpenInsert,
      onTap,
      patchDraft,
      t,
    ],
  )

  const bar =
    draft && active ? (
      <TextStyleBar
        t={t}
        busy={busy}
        state={
          draft.kind !== 'edit'
            ? {
                bold: draft.bold,
                size: draft.fontSize,
                color: draft.color,
                font: draft.font,
                documentStyle: false,
              }
            : {
                bold: !!draft.bold,
                size: draft.size ?? draft.fontSize,
                color: draft.color,
                font: draft.font,
                documentStyle: true,
                documentFontNames: draft.runFontNames,
                ...(draft.seedInk ? { documentInk: draft.seedInk } : {}),
              }
        }
        onBold={() =>
          patchDraft((d) =>
            d.kind !== 'edit'
              ? { ...d, bold: !d.bold }
              : withOptional(d, 'bold', d.bold ? undefined : (true as const)),
          )
        }
        onSize={(dir) =>
          patchDraft((d) =>
            d.kind !== 'edit'
              ? { ...d, fontSize: stepTextSize(d.fontSize, dir) }
              : withOptional(d, 'size', stepTextSize(d.size ?? d.fontSize, dir)),
          )
        }
        onColor={(color) =>
          patchDraft((d) =>
            d.kind !== 'edit'
              ? { ...d, color: color ?? DEFAULT_TEXT_COLOR }
              : withOptional(d, 'color', color),
          )
        }
        onFont={(font: TextFontId | undefined) =>
          patchDraft((d) =>
            d.kind !== 'edit'
              ? { ...d, font: font ?? DEFAULT_TEXT_FONT }
              : withOptional(d, 'font', font),
          )
        }
        onDelete={onDelete}
        onConfirm={() => void commit()}
      />
    ) : null

  return {
    blocksTextSelection: hasDraft,
    // behind the long-press menu's [More] (spec 3.4)
    textSelectionActions: [
      {
        id: 'edit',
        label: t('pdfTextSelectionEdit'),
        more: true,
        run: (selection) => requestSelectionEdit(selection, false),
      },
      {
        id: 'delete',
        label: t('pdfTextSelectionDelete'),
        more: true,
        run: (selection) => requestSelectionEdit(selection, true),
      },
    ],
    // what the tool does is said by the handwriting bar's text box module (ink/tools/textBoxLink)
    renderPageOverlay,
    // while typing, the style bar takes the edit bar's place instead of stacking on it
    // (apps/mobile/DESIGN.md, one bottom bar at a time)
    ...(bar ? { stageExtras: bar, hideDefaultEditToolbar: true } : {}),
  }
}

/** BaseFont names of the fonts the draft's run is drawn with. */
async function runFontNamesOf(pt: PageText, d: EditDraft): Promise<string[]> {
  const [entry, names] = await Promise.all([pt.entry(d.pageIndex), pt.fontNames(d.pageIndex)])
  return fontIdsIn(entry, d.rect).flatMap((id) => {
    const n = names.get(id)
    return n ? [n] : []
  })
}

/** Set or clear an optional draft field (undefined removes it, so "unchanged" checks hold). */
function withOptional<K extends 'bold' | 'size' | 'color' | 'font'>(
  d: EditDraft,
  key: K,
  value: EditDraft[K] | undefined,
): EditDraft {
  const next = { ...d } as Record<string, unknown>
  if (value === undefined) delete next[key]
  else next[key] = value
  return next as unknown as EditDraft
}
