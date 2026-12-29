// What was put on the pages: handwriting, highlights, text boxes, pictures, tape, memos, saved or
// not. A picture of a page has them, but of a memo the pin alone. The text of a page has none of
// them, for the converter reads what the page itself says, and that also under a strip of tape.
import {
  toSavedNote,
  type NoteThreadItem,
  type PdfJsAnnotData,
  type SavedNoteAnnot,
} from '../../../../../../../pdf/src/renderer/note-threads'
import { visiblePageList } from '../../edit/saveRequest'
import type { EditSnapshot } from '../../edit/types'
import type { PdfEngine } from '../../engine'
import type { PdfOpenedDocument } from '../../view'
import { pageThreads } from '../annot/noteOps'
import { readSavedPages } from '../ink/layer'

export interface AddedMarks {
  /** Anything but tape and memos. */
  readonly marks: boolean
  readonly tape: boolean
  /** Memos that say something. */
  readonly memos: boolean
}
export const NOTHING_ADDED: AddedMarks = { marks: false, tape: false, memos: false }

/** Links and form fields are carried over; memos count apart. */
const OTHER = new Set(['Link', 'Widget', 'Popup', 'Text'])

/** The bit of /F that hides an annotation from every reader. */
const HIDDEN = 2

interface SavedPage {
  /** Object ids ("12R") of the squares, some of which may be strips of tape. */
  readonly squares: readonly string[]
  readonly others: readonly string[]
  readonly notes: readonly SavedNoteAnnot[]
}
const EMPTY: SavedPage = { squares: [], others: [], notes: [] }

/** Read once for each document. */
const saved = new WeakMap<PdfOpenedDocument['proxy'], Map<number, Promise<SavedPage>>>()

async function readPage(proxy: PdfOpenedDocument['proxy'], pageIndex: number): Promise<SavedPage> {
  const page = await proxy.getPage(pageIndex + 1)
  const all = (await page.getAnnotations()) as (PdfJsAnnotData & { subtype?: string })[]
  const shown = all.filter(({ annotationFlags = 0 }) => !(annotationFlags & HIDDEN))
  const ids = (wanted: (subtype: string) => boolean) =>
    shown.filter(({ subtype = '' }) => wanted(subtype)).map(({ id }) => id)
  return {
    squares: ids((subtype) => subtype === 'Square'),
    others: ids((subtype) => subtype !== 'Square' && !OTHER.has(subtype)),
    notes: shown.flatMap((annot) => toSavedNote(annot, pageIndex) ?? []),
  }
}

function savedPage(proxy: PdfOpenedDocument['proxy'], pageIndex: number): Promise<SavedPage> {
  let pages = saved.get(proxy)
  if (!pages) saved.set(proxy, (pages = new Map()))
  let page = pages.get(pageIndex)
  // a page that cannot be read shows nothing
  if (!page) pages.set(pageIndex, (page = readPage(proxy, pageIndex).catch(() => EMPTY)))
  return page
}

const says = ({ contents, replies }: NoteThreadItem): boolean =>
  contents.trim() !== '' || replies.some(says)

/**
 * Tells what `pages` (from 1, as the person sees them) have on them, until `signal` stops it.
 * PDF.js does not know tape from other squares: where the file has some, `tell` is called again
 * once the engine has read them.
 */
export async function findAddedMarks(
  model: PdfOpenedDocument,
  engine: () => Pick<PdfEngine, 'readSavedAnnots'>,
  edits: EditSnapshot,
  pages: readonly number[],
  signal: AbortSignal,
  tell: (added: AddedMarks) => void,
): Promise<void> {
  const shown = visiblePageList(edits, model.pages.length)
  const chosen = new Set(pages.map((page) => shown[page - 1]!))
  const drawn = edits.drawings.filter(({ input }) => chosen.has(input.pageIndex))
  const has = (wanted: (kind: string) => boolean) => drawn.some(({ input }) => wanted(input.kind))
  const added = {
    marks:
      edits.markups.some(({ pageIndex }) => chosen.has(pageIndex)) ||
      has((kind) => !['link', 'note', 'tape'].includes(kind)),
    tape: has((kind) => kind === 'tape'),
    memos: false,
  }
  const gone = new Set(edits.annotDeletes.map(({ annot }) => `${annot.objNum}R`))
  const kept = (id: string) => !gone.has(id)
  const squares: string[] = []
  for (const pageIndex of chosen) {
    // a page added since is not in the file
    const page = pageIndex < model.pages.length ? await savedPage(model.proxy, pageIndex) : EMPTY
    if (signal.aborted) return
    added.marks ||= page.others.some(kept)
    added.memos ||= pageThreads(edits, pageIndex, page.notes).some(says)
    squares.push(...page.squares.filter(kept))
  }
  tell({ ...added })
  if (squares.length === 0 || (added.marks && added.tape)) return
  const read = await readSavedPages(model, (...args) => engine().readSavedAnnots(...args)).catch(
    () => [],
  )
  if (signal.aborted) return
  const tapes = new Set(
    read.flatMap(({ annots }) =>
      annots.flatMap((annot) => ('tape' in annot && annot.tape ? [`${annot.objNum}R`] : [])),
    ),
  )
  tell({
    ...added,
    marks: added.marks || squares.some((id) => !tapes.has(id)),
    tape: added.tape || squares.some((id) => tapes.has(id)),
  })
}
