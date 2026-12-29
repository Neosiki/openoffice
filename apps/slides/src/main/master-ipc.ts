/**
 * The master views: the slide master with its layouts, and the notes and handout masters.
 *
 * Only the parts changed there are written, by the same surgery slides get. Every commit writes the
 * part and reads the slides again, so what they inherit shows at once and each undo step holds a model
 * and a file that agree.
 */
import { ipcMain } from 'electron'
import {
  defaultNotesPageFrames,
  ensurePageMaster,
  firstSlideNumber,
  handoutPageTexts,
  listMasterParts,
  notesPageFrames,
  notesPageSize,
  notesPageTexts,
  notesPathForSlide,
  pageMasterPath,
  parseMasterPart,
  readHandoutSetup,
  readPageHeaderFooter,
  type PageMasterKind,
  type Slide,
  type SlideSize,
} from '@genoffice/pptx-engine'
import type { Op, TxnRequest, TxnResult } from '@genoffice/pptx-ops'
import { buildRenderSlide, formatDateField, type RenderSlide } from '@genoffice/pptx-render'
import type {
  HandoutPages,
  MasterDeleteElementOp,
  MasterEditFillOp,
  MasterEditStrokeOp,
  MasterEditTextOp,
  MasterEditTransformOp,
  MasterEnterResult,
  MasterInsertObjectOp,
  MasterNudgeOp,
  MasterSetPlaceholderOp,
  MasterViewKind,
  NotesPages,
  PageHeaderFooter,
  ViewGuide,
} from '../shared/ipc'
import {
  beginHistoryBatch,
  buildAllRenderSlides,
  endHistoryBatch,
  getFontMetrics,
  makeMediaResolver,
  markMetaDirty,
  pushHistory,
  sessions,
  stepHistory,
  type Session,
} from './session-state'
import { partGuides, toDeckGuide } from './view-ipc'

type Item = MasterEditTransformOp

export interface MasterTools {
  /** one undo step wrapping a transaction; null when it does not apply */
  txn: (session: Session, req: TxnRequest) => TxnResult | null
  /** a transaction in the undo step of the one before it */
  more: (session: Session, req: TxnRequest) => TxnResult
  /** presses of an arrow key that follow at once share a step */
  nudge: (session: Session, what: string, req: TxnRequest) => TxnResult | null
  insert: (session: Session, slide: Slide, op: MasterInsertObjectOp, part: string) => Op
  fill: (fill: MasterEditFillOp['fill']) => unknown
  stroke: (stroke: MasterEditStrokeOp['stroke']) => unknown
}

const sizeOf = (session: Session): SlideSize =>
  session.masterEdit?.page?.size ?? session.opened.deck.size

const draw = (session: Session, slide: Slide, fitWidthPx: number): RenderSlide =>
  buildRenderSlide(slide, sizeOf(session), {
    fitWidthPx,
    media: makeMediaResolver(session.opened),
    metrics: getFontMetrics(session.opened),
    now: new Date(),
  })

function drawOpen(session: Session): RenderSlide | null {
  const me = session.masterEdit
  return me ? draw(session, me.slide, me.page?.fitWidthPx ?? session.fitWidthPx) : null
}

/** What the part holds before it is written, with everything written for it taken back */
function withoutTrace<T>(session: Session, run: () => T): T {
  const { entries } = session.opened.archive
  const before = new Map(entries.parts())
  try {
    return run()
  } finally {
    entries.restore(before)
  }
}

/** How high the page of notes or handouts is drawn: as a slide 1280 px wide is */
const PAGE_HEIGHT_PX = 720

function openPageMaster(session: Session, kind: PageMasterKind): MasterEnterResult | null {
  const { archive } = session.opened
  const pending = !pageMasterPath(archive, kind)
  const read = () => {
    const partPath = ensurePageMaster(archive, kind)
    const slide = partPath && parseMasterPart(archive, partPath)
    return slide ? { partPath, slide } : null
  }
  // a deck without the master shows PowerPoint's own; looking at it leaves the deck as it was
  const found = pending ? withoutTrace(session, read) : read()
  if (!found) return null
  const size = notesPageSize(archive)
  const page = { kind, size, fitWidthPx: (PAGE_HEIGHT_PX * size.cx) / size.cy, pending }
  session.masterEdit = { ...found, page }
  const slide = drawOpen(session)!
  return { view: kind, open: 0, items: [{ ...found, kind: 'master', name: '', slide }] }
}

function openSlideMaster(
  session: Session,
  fitWidthPx: number,
  partPath?: string,
): MasterEnterResult | null {
  session.fitWidthPx = fitWidthPx
  const items = listMasterParts(session.opened.archive).flatMap((part) => {
    const slide = parseMasterPart(session.opened.archive, part.partPath)
    return slide ? [{ part, slide }] : []
  })
  const open = Math.max(
    0,
    items.findIndex(({ part }) => part.partPath === partPath),
  )
  if (!items[open]) return null
  session.masterEdit = { partPath: items[open].part.partPath, slide: items[open].slide }
  return {
    view: 'slide',
    open,
    items: items.map(({ part, slide }) => ({ ...part, slide: draw(session, slide, fitWidthPx) })),
  }
}

export function registerMasterIpc(tools: MasterTools): void {
  const { txn, more } = tools
  const at = (e: Electron.IpcMainInvokeEvent) => {
    const session = sessions.get(e.sender.id)
    const me = session?.masterEdit
    return session && me ? { session, me } : null
  }

  /**
   * An edit of the open part. It is addressed to the model on screen, whose ids the window holds. The
   * first edit of a page master the deck does not have writes the master too, in the same undo step.
   */
  const edit = (
    session: Session,
    ops: Op[],
    run: (session: Session, req: TxnRequest) => TxnResult | null = txn,
  ): TxnResult | null => {
    const me = session.masterEdit!
    const req = { ops, parts: new Map([[me.partPath, me.slide]]) }
    if (!me.page?.pending) return run(session, req)
    const { entries } = session.opened.archive
    const before = new Map(entries.parts())
    beginHistoryBatch(session)
    ensurePageMaster(session.opened.archive, me.page.kind)
    const r = run(session, req)
    if (r) me.page.pending = false
    else entries.restore(before)
    endHistoryBatch(session)
    return r
  }
  const done = (session: Session, r: unknown): RenderSlide | null => {
    if (!r) return null
    markMetaDirty(session)
    return drawOpen(session)
  }

  ipcMain.handle(
    'slides:master-enter',
    (e, fitWidthPx: number, view: MasterViewKind = 'slide'): MasterEnterResult | null => {
      const session = sessions.get(e.sender.id)
      if (!session) return null
      // undo goes back to where the views were entered, also when one is left for another
      if (!session.masterEdit) session.masterSteps = { floor: session.undoStack.at(-1), taken: 0 }
      session.masterEdit = null
      return view === 'slide' ? openSlideMaster(session, fitWidthPx) : openPageMaster(session, view)
    },
  )

  ipcMain.handle('slides:master-open', (e, partPath: string) => {
    const session = sessions.get(e.sender.id)
    const slide = session && parseMasterPart(session.opened.archive, partPath)
    if (!slide) return null
    session.masterEdit = { partPath, slide }
    return drawOpen(session)
  })

  ipcMain.handle('slides:master-close', (e) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    session.masterEdit = null
    session.masterSteps = undefined
    return buildAllRenderSlides(session.opened, session.fitWidthPx)
  })

  // Undo and redo of what was done here: an edit of a slide would come undone out of sight
  ipcMain.handle('slides:master-step', (e, by: -1 | 1): MasterEnterResult | null => {
    const found = at(e)
    const steps = found?.session.masterSteps
    if (!found || !steps) return null
    const { session, me } = found
    if (by < 0 ? session.undoStack.at(-1) === steps.floor : steps.taken === 0) return null
    if (!stepHistory(session, by)) return null
    steps.taken = Math.max(0, steps.taken - by)
    session.transformPreview = false
    return me.page
      ? openPageMaster(session, me.page.kind)
      : openSlideMaster(session, session.fitWidthPx, me.partPath)
  })

  ipcMain.handle('slides:master-edit-text', (e, op: MasterEditTextOp) => {
    const found = at(e)
    if (!found) return null
    const target = { part: found.me.partPath, el: op.sourceId }
    return done(
      found.session,
      edit(found.session, [{ op: 'setText', target, paragraphs: op.paragraphs }]),
    )
  })

  const toEmu = (session: Session, fitWidthPx: number) => {
    const scale = sizeOf(session).cx / fitWidthPx
    return (px: number) => Math.round(px * scale)
  }
  const boxOf = (session: Session, op: Item) => {
    const emu = toEmu(session, op.fitWidthPx)
    return { x: emu(op.xPx), y: emu(op.yPx), cx: emu(op.wPx), cy: emu(op.hPx) }
  }
  const transform = (session: Session, op: Item): Op => ({
    op: 'setTransform',
    target: { part: session.masterEdit!.partPath, el: op.sourceId },
    box: boxOf(session, op),
    rotDeg: op.rotationDeg,
  })

  ipcMain.handle('slides:master-edit-transform', (e, op: MasterEditTransformOp) => {
    const found = at(e)
    const el = found?.me.slide.elements.find((x) => x.id === op.sourceId)
    if (!found || !el) return null
    const { session, me } = found
    if (op.preview) {
      // Frames of a gesture only move the model: the last one is written, in the step of the first
      if (!session.transformPreview && !me.page?.pending) {
        pushHistory(session)
        session.transformPreview = true
      }
      const rot = Math.round(op.rotationDeg * 60000)
      el.transform = { ...el.transform, offset: boxOf(session, op), rot }
      return drawOpen(session)
    }
    const run = session.transformPreview
      ? (s: Session, req: TxnRequest) => {
          const r = more(s, req)
          return r.applied ? r : null
        }
      : txn
    session.transformPreview = false
    return done(session, edit(session, [transform(session, op)], run))
  })

  ipcMain.handle('slides:master-nudge', (e, op: MasterNudgeOp) => {
    const found = at(e)
    if (!found?.me || !op.items.length) return null
    const { session, me } = found
    const ops = op.items.map((item) => transform(session, item))
    const what = [op.nudge, me.partPath, ...op.items.map((i) => i.sourceId)].join(' ')
    return done(
      session,
      edit(session, ops, (s, req) => tools.nudge(s, what, req)),
    )
  })

  ipcMain.handle('slides:master-edit-fill', (e, op: MasterEditFillOp) => {
    const found = at(e)
    if (!found) return null
    const target = { part: found.me.partPath, el: op.sourceId }
    const ops = [{ op: 'setFill', target, fill: tools.fill(op.fill) }] as Op[]
    return done(found.session, edit(found.session, ops))
  })

  ipcMain.handle('slides:master-edit-stroke', (e, op: MasterEditStrokeOp) => {
    const found = at(e)
    if (!found) return null
    const target = { part: found.me.partPath, el: op.sourceId }
    const ops = [{ op: 'setStroke', target, stroke: tools.stroke(op.stroke) }] as Op[]
    return done(found.session, edit(found.session, ops))
  })

  ipcMain.handle('slides:master-delete-element', (e, op: MasterDeleteElementOp) => {
    const found = at(e)
    if (!found || !op.sourceIds.length) return null
    const ops = op.sourceIds.map((el) => ({
      op: 'deleteElement',
      target: { part: found.me.partPath, el },
    }))
    return done(found.session, edit(found.session, ops))
  })

  ipcMain.handle('slides:master-insert-object', (e, op: MasterInsertObjectOp) => {
    const found = at(e)
    if (!found) return null
    const { session, me } = found
    const r = edit(session, [tools.insert(session, me.slide, op, me.partPath)])
    const sourceId = r?.records?.[0]?.created?.[0]
    return sourceId ? { slide: done(session, r), sourceId } : null
  })

  // ── the notes and handout masters ──────────────────────────────────

  /** An op that writes the part itself: the model on screen is read again from it */
  const rewrite = (session: Session, op: Op): RenderSlide | null => {
    const page = session.masterEdit?.page
    if (!page || !txn(session, { ops: [op] })) return null
    markMetaDirty(session)
    return openPageMaster(session, page.kind)?.items[0]?.slide ?? null
  }

  ipcMain.handle('slides:master-set-placeholder', (e, op: MasterSetPlaceholderOp) => {
    const found = at(e)
    return found?.me.page
      ? rewrite(found.session, {
          op: 'setMasterPlaceholder',
          master: found.me.page.kind,
          placeholder: op.placeholder,
          visible: op.visible,
        })
      : null
  })

  ipcMain.handle('slides:master-set-orientation', (e, orientation: 'portrait' | 'landscape') => {
    const found = at(e)
    return found && rewrite(found.session, { op: 'setHandoutSetup', orientation })
  })

  ipcMain.handle('slides:handout-setup', (e) => {
    const session = sessions.get(e.sender.id)
    return session ? readHandoutSetup(session.opened) : null
  })

  // ── guides of a master or a layout ─────────────────────────────────

  ipcMain.handle('slides:master-guides', (e): { own: ViewGuide[]; master: ViewGuide[] } => {
    const found = at(e)
    if (!found || found.me.page) return { own: [], master: [] }
    const { session, me } = found
    const above = me.slide.masterPath
    return {
      own: partGuides(session, me.partPath),
      master: above === me.partPath ? [] : partGuides(session, above),
    }
  })

  ipcMain.handle('slides:master-set-guides', (e, guides: ViewGuide[]): boolean => {
    const found = at(e)
    if (!found || found.me.page) return false
    const { session, me } = found
    const { size } = session.opened.deck
    const list = guides.map((g) => toDeckGuide(g, size))
    return !!done(
      session,
      edit(session, [{ op: 'setPartGuides', part: me.partPath, guides: list }]),
    )
  })

  // ── what the pages of notes and handouts show ──────────────────────

  const dateText = (type: string, lang: string | undefined) =>
    formatDateField(type, new Date(), lang)

  ipcMain.handle('slides:notes-pages', (e, slideIndexes: number[]): NotesPages | null => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const { archive, deck } = session.opened
    const own = notesPageFrames(archive)
    const first = firstSlideNumber(archive)
    return {
      frames: own ?? defaultNotesPageFrames(archive),
      fromMaster: !!own,
      texts: slideIndexes.map((i) => {
        const path = deck.slides[i]?.path
        return path
          ? notesPageTexts(archive, notesPathForSlide(archive, path), first + i, dateText)
          : []
      }),
    }
  })

  ipcMain.handle('slides:handout-pages', (e, count: number): HandoutPages | null => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const { archive } = session.opened
    return {
      page: notesPageSize(archive),
      texts: Array.from({ length: count }, (_, i) => handoutPageTexts(archive, i + 1, dateText)),
    }
  })

  ipcMain.handle('slides:get-page-header-footer', (e): PageHeaderFooter | null => {
    const session = sessions.get(e.sender.id)
    return session ? readPageHeaderFooter(session.opened.archive) : null
  })

  ipcMain.handle('slides:apply-page-header-footer', (e, settings: PageHeaderFooter): boolean => {
    const session = sessions.get(e.sender.id)
    if (!session || !txn(session, { ops: [{ op: 'applyPageHeaderFooter', settings }] }))
      return false
    markMetaDirty(session)
    return true
  })
}
