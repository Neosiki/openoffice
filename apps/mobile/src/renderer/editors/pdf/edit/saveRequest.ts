// Pending edits → the PC save request (apps/pdf/src/shared/ipc.ts `SavePdfRequest`),
// built the way the PC editor builds it (App.tsx `editsPayload`, `staticFormFills`,
// `visList`), and the PC main-process guards of annotation handling (pdf-main.ts).
import { drawnAnnotDeleteInput } from '../../../../../../pdf/src/renderer/edit-state'
import { groupInkForSave } from '../../../../../../pdf/src/renderer/ink/ink-group'
import type { EditSnapshot } from '../../../../../../pdf/src/renderer/edit-state'
import type {
  AnnotDeleteInput,
  AnnotMoveInput,
  BookmarkEdits,
  DrawingInput,
  NoteEditInput,
  OutlineEntryInput,
  PictureMoveInput,
  RecordingEdits,
  RedactionInput,
  SavePdfRequest,
  StaticFormFillRecord,
} from '../../../../../../pdf/src/shared/ipc'
import type { PdfOpenedDocument } from '../view'
import { bookmarksNow } from '../view/bookmarks'
import { pendingPageGeometry } from './shownPages'
import type { PdfAnnotationChoice, PdfRequestExtras } from './types'

/** Visible pages in order (PC `visList`): original indices, pending blank pages included, deleted left out. */
export function visiblePageList(edits: EditSnapshot, documentPages: number): number[] {
  const all = documentPages + edits.blankPages.length
  const base = edits.order ?? Array.from({ length: all }, (_, i) => i)
  return base.filter((i) => !edits.deleted.has(i))
}

/** PC `staticFormFills`: the saved set with the image edits' fills applied; undefined while the saved set is unknown. */
export function resultingStaticFormFills(
  edits: EditSnapshot,
  saved: readonly StaticFormFillRecord[] | undefined,
): StaticFormFillRecord[] | undefined {
  if (saved === undefined) return undefined
  const records = new Map(saved.map((record) => [record.id, record]))
  for (const edit of edits.imageEdits) {
    if (!edit.staticFill) continue
    if (edit.input.kind === 'deleteImage') {
      records.delete(edit.staticFill.id)
      continue
    }
    records.set(edit.staticFill.id, {
      ...edit.staticFill,
      pageIndex: edit.input.pageIndex,
      rect: edit.input.rect,
    })
  }
  return [...records.values()]
}

/**
 * Drawings in the order they lie on each other: pictures under what is written on them, tape over
 * everything. Without either it is the same list.
 */
function layered(drawings: DrawingInput[]): DrawingInput[] {
  const level = ({ kind }: DrawingInput) => (kind === 'picture' ? 0 : kind === 'tape' ? 2 : 1)
  if (drawings.every((d) => level(d) === 1)) return drawings
  return [0, 1, 2].flatMap((at) => drawings.filter((d) => level(d) === at))
}

/**
 * The contents without the entries of the pages this save deletes; what is under one of them comes
 * up a step in its place, for its own pages stay.
 */
function withoutDeleted(
  entries: readonly OutlineEntryInput[],
  deleted: ReadonlySet<number>,
): OutlineEntryInput[] {
  return entries.flatMap((entry) => {
    const children = withoutDeleted(entry.children ?? [], deleted)
    if (!entry.nowhere && deleted.has(entry.pageIndex)) return children
    return [entry.children ? { ...entry, children } : entry]
  })
}

/** The request's outline or bookmark part: contents written anew take the bookmarks along. */
function outlineParts(
  edits: EditSnapshot,
  extras: PdfRequestExtras,
): Pick<SavePdfRequest, 'outline' | 'bookmarks'> {
  if (edits.outline) {
    const marks = bookmarksNow(edits, extras.savedBookmarks ?? []).flatMap(
      ({ title, pageIndex, top }): OutlineEntryInput[] =>
        pageIndex === null ? [] : [{ title, pageIndex, top, bookmark: true }],
    )
    return { outline: withoutDeleted([...edits.outline, ...marks], edits.deleted) }
  }
  const { added = [], removed = [], renamed = [] } = edits.bookmarks ?? {}
  const bookmarks: BookmarkEdits = {
    ...(removed.length > 0 ? { remove: removed } : {}),
    ...(renamed.length > 0 ? { rename: renamed } : {}),
    ...(added.length > 0 ? { add: added.map(({ id: _id, ...mark }) => mark) } : {}),
  }
  return Object.keys(bookmarks).length > 0 ? { bookmarks } : {}
}

function recordingPart(edits: EditSnapshot): Pick<SavePdfRequest, 'recordings'> {
  const { added = [], removed = [], renamed = [] } = edits.recordings ?? {}
  const recordings: RecordingEdits = {
    ...(removed.length > 0 ? { remove: removed } : {}),
    ...(renamed.length > 0 ? { rename: renamed } : {}),
    ...(added.length > 0 ? { add: added } : {}),
  }
  return Object.keys(recordings).length > 0 ? { recordings } : {}
}

/**
 * The save request of `edits` over `model` (no path: the mobile engine saves bytes).
 * A protected session keeps the file's own /Encrypt entries (`protectionDirty: false`)
 * and opens the source with the password the document was opened with.
 */
export function buildSavePdfRequest(
  edits: EditSnapshot,
  model: Pick<PdfOpenedDocument, 'pages' | 'encrypted' | 'password'>,
  extras: PdfRequestExtras = {},
): SavePdfRequest {
  const staticFormFills = resultingStaticFormFills(edits, extras.savedStaticFormFills)
  return {
    path: '',
    markups: edits.markups.map(({ id: _id, ...rest }) => rest),
    ...(extras.annotationAuthor ? { annotationAuthor: extras.annotationAuthor } : {}),
    annotDeletes: edits.annotDeletes.map(
      (d): AnnotDeleteInput =>
        // saved pen, shape and text-box annotations (spec S13): rewrite key, FreeText contents
        drawnAnnotDeleteInput(d) ?? {
          pageIndex: d.annot.pageIndex,
          objNum: d.annot.objNum,
          subtype: d.annot.type,
          rect: d.annot.rect,
          // A note thread's comments all share the root's rect; contents disambiguates
          ...(d.annot.type === 'note' ? { contents: d.annot.contents } : {}),
          // a saved picture that was cropped: the new one is written when the old one is gone
          ...(d.replaceKey !== undefined ? { replaceKey: d.replaceKey } : {}),
        },
    ),
    ...(edits.annotMoves?.length
      ? {
          annotMoves: edits.annotMoves.map((m): AnnotMoveInput => ({
            pageIndex: m.annot.pageIndex,
            objNum: m.annot.objNum,
            subtype: m.annot.type,
            rect: m.annot.rect,
            ...(m.annot.contents !== undefined ? { contents: m.annot.contents } : {}),
            dx: m.dx,
            dy: m.dy,
          })),
        }
      : {}),
    ...(edits.pictureMoves?.length
      ? {
          pictureMoves: edits.pictureMoves.map(({ annot, box, angle }): PictureMoveInput => ({
            pageIndex: annot.pageIndex,
            objNum: annot.objNum,
            rect: annot.rect,
            box,
            angle,
          })),
        }
      : {}),
    noteEdits: edits.noteEdits.map((e): NoteEditInput => ({
      pageIndex: e.annot.pageIndex,
      objNum: e.annot.objNum,
      rect: e.annot.rect,
      oldContents: e.annot.contents,
      contents: e.contents,
    })),
    // pen strokes written in a row share one Ink annotation (spec S13 "groups"); a request with
    // no such strokes is the same list as before (ink-group.ts)
    drawings: layered(
      groupInkForSave(
        edits.drawings.map((d) => d.input),
        (pageIndex) => {
          // a note page added while editing is not in the file: its size is the pending page's
          const page = model.pages[pageIndex] ?? pendingPageGeometry(edits, pageIndex)
          return page ? [page.width, page.height] : [595, 842]
        },
      ),
    ),
    textEdits: edits.textEdits.map((e) => e.input),
    textInserts: edits.textInserts.map((insert) => insert.input),
    imageEdits: edits.imageEdits.map((e) => e.input),
    ...(staticFormFills !== undefined ? { staticFormFills } : {}),
    // watermark/header-footer stamps are not part of the mobile editor (spec 4)
    stamps: [],
    formValues: [...edits.formEdits.values()],
    formFields: edits.formFields.map((f) => f.input),
    blankPages: edits.blankPages.map((b) => b.input),
    ...(edits.margins?.size ? { pageMargins: [...edits.margins.values()] } : {}),
    formWidgetEdits: [...edits.formWidgetEdits.values()],
    rotations: [...edits.rotations].map(([pageIndex, delta]) => ({ pageIndex, delta })),
    deletedPages: [...edits.deleted],
    ...(edits.order ? { pageOrder: visiblePageList(edits, model.pages.length) } : {}),
    ...(edits.metadata ? { metadata: edits.metadata } : {}),
    ...outlineParts(edits, extras),
    ...recordingPart(edits),
    // false = keep the file's own /Encrypt entries (the mobile editor never changes protection)
    protectionDirty: false,
    ...(model.encrypted ? { decryption: { userPassword: model.password ?? '' } } : {}),
  }
}

/** Thrown when a save would break a PC main-process rule (pdf-main.ts save handler). */
export class PdfAnnotationChoiceError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PdfAnnotationChoiceError'
  }
}

/**
 * PC guards of annotation handling: flattening or stripping is a copy operation
 * (never an in-place save), and a protected document's copy keeps them (they would
 * run on output the save has already encrypted again).
 */
export function assertAnnotationChoice(input: {
  readonly inPlace: boolean
  readonly encrypted: boolean
  readonly annotations: PdfAnnotationChoice
}): void {
  if (input.annotations === 'keep') return
  if (input.inPlace) throw new PdfAnnotationChoiceError('pdf: annotation handling requires Save As')
  if (input.encrypted) {
    throw new PdfAnnotationChoiceError(
      'pdf: annotation handling needs a document without a password',
    )
  }
}

/**
 * Builds a redaction-only SavePdfRequest (PC App.tsx redaction payload): ordinary
 * edit arrays are empty, saved staticFormFills are forwarded so save-pdf.ts drops
 * intersecting cache records, and encrypted documents keep their original /Encrypt.
 */
export function buildRedactionSaveRequest(
  redactions: readonly RedactionInput[],
  model: Pick<PdfOpenedDocument, 'encrypted' | 'password'>,
  extras: PdfRequestExtras = {},
): SavePdfRequest {
  return {
    path: '',
    markups: [],
    annotDeletes: [],
    noteEdits: [],
    drawings: [],
    textEdits: [],
    textInserts: [],
    imageEdits: [],
    ...(extras.savedStaticFormFills !== undefined
      ? { staticFormFills: [...extras.savedStaticFormFills] }
      : {}),
    stamps: [],
    formValues: [],
    formFields: [],
    blankPages: [],
    formWidgetEdits: [],
    rotations: [],
    deletedPages: [],
    redactions: redactions.map((region) => ({
      pageIndex: region.pageIndex,
      rect: [region.rect[0], region.rect[1], region.rect[2], region.rect[3]],
    })),
    protectionDirty: false,
    ...(model.encrypted ? { decryption: { userPassword: model.password ?? '' } } : {}),
  }
}

/** The name a saved copy is offered under: always ending in .pdf. */
export function pdfFileName(name: string): string {
  const trimmed = name.trim() || 'document'
  return /\.pdf$/i.test(trimmed) ? trimmed : `${trimmed.replace(/\.[^./\\]*$/, '')}.pdf`
}

/** Suggested name of a newly redacted copy: {stem}-redacted.pdf (matches PC pdf-main.ts). */
export function redactedPdfFileName(name: string): string {
  const stem = pdfFileName(name).replace(/\.pdf$/i, '')
  return `${stem}-redacted.pdf`
}
