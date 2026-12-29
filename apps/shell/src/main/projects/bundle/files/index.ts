/**
 * Reading a document of any kind the app can align as its paragraphs, cells and lines, and
 * making new bytes with only the named characters changed.
 */
import { editHangul5, readHangul5 } from './hangul5'
import { editHangulX, readHangulX } from './hangul-x'
import { editHtml, readHtml } from './html'
import { editMarkdown, editPlain, readMarkdown, readPlain } from './plain'
import { editSheet, readSheet } from './sheet'
import { editSlides, readSlides } from './slides'
import { editedText, readsAs } from './text-file'
import type {
  DocumentText,
  EditDocument,
  OpenRefusal,
  ReadDocument,
  TextEdit,
  TextUnit,
  TypedEdit,
} from './types'
import { hasText } from './unit-list'
import { editWord, readWord } from './word'
import { editXmind, readXmind } from './xmind'

interface Format {
  read(bytes: Uint8Array): DocumentText | { refused: OpenRefusal }
  edit(bytes: Uint8Array, edits: readonly TextEdit[], typed: readonly TypedEdit[]): Uint8Array
}

const HTML: Format = { read: readHtml, edit: editHtml }
const MARKDOWN: Format = { read: readMarkdown, edit: editMarkdown }
const SHEET: Format = { read: readSheet, edit: editSheet }

const FORMATS: ReadonlyMap<string, Format> = new Map([
  ['hwp', { read: readHangul5, edit: editHangul5 }],
  ['hwpx', { read: readHangulX, edit: editHangulX }],
  ['docx', { read: readWord, edit: editWord }],
  ['xlsx', SHEET],
  ['xlsm', SHEET],
  ['pptx', { read: readSlides, edit: editSlides }],
  ['md', MARKDOWN],
  ['markdown', MARKDOWN],
  ['txt', { read: readPlain, edit: editPlain }],
  ['html', HTML],
  ['htm', HTML],
  ['xmind', { read: readXmind, edit: editXmind }],
])

/** The kinds of files whose text can be changed; lowercase, without the dot */
export const ALIGNABLE_EXTS: ReadonlySet<string> = new Set(FORMATS.keys())

export const readDocument: ReadDocument = (ext, bytes) =>
  FORMATS.get(ext)?.read(bytes) ?? { refused: 'unsupported' }

/** What a cell holds once it was given a value; what was not given it keeps */
function valueOf({ typed }: TextUnit, { date, time, number }: TypedEdit): string | number {
  if (typed?.kind === 'number') return number ?? NaN
  const [day = '', clock = ''] = String(typed?.value).split(' ')
  if (typed?.kind === 'datetime') return `${date ?? day} ${time ?? clock}`
  return date ?? time ?? NaN
}

/** Throws unless the new text is the old one with these edits, and nothing else is different */
function checkEdits(
  was: DocumentText,
  now: DocumentText,
  edits: readonly TextEdit[],
  typed: readonly TypedEdit[],
): void {
  const ofUnit = new Map<string, TextEdit[]>()
  for (const edit of edits) {
    const own = ofUnit.get(edit.unitId)
    if (own) own.push(edit)
    else ofUnit.set(edit.unitId, [edit])
  }
  const values = new Map(typed.map((edit) => [edit.unitId, edit]))
  const wanted = was.units.flatMap((unit) => {
    const own = ofUnit.get(unit.id)
    const text = own ? editedText(unit.text, own) : unit.text
    // a unit that has no text any more is none
    return hasText(text) ? [{ unit, text, isEdited: own !== undefined }] : []
  })
  const isSame = ({ unit, text, isEdited }: (typeof wanted)[number], other: TextUnit): boolean => {
    const place = ({ where, editable, manual }: TextUnit) =>
      JSON.stringify([where.area, where.slide, where.sheet, where.cell, editable, manual])
    if (place(unit) !== place(other)) return false
    const value = values.get(unit.id)
    if (unit.typed?.kind !== other.typed?.kind) return false
    if (value) return other.typed?.value === valueOf(unit, value)
    if (unit.typed?.value !== other.typed?.value) return false
    return isEdited ? readsAs(other.text, text) : other.text === text
  }
  if (now.units.length !== wanted.length || now.tracked !== was.tracked) {
    throw new Error('the new file has other text')
  }
  const wrong = wanted.find((one, n) => !isSame(one, now.units[n]!))
  if (wrong) throw new Error(`unit ${wrong.unit.id} does not read as wanted`)
}

/**
 * The bytes are read again before they are given back. Each format checks what is its own
 * (records, tags, stored entries); here the text is compared, whatever the format.
 */
export const editDocument: EditDocument = (ext, bytes, edits, typed) => {
  const format = FORMATS.get(ext)
  if (!format) throw new Error(`.${ext} files are not changed`)
  if (edits.length === 0 && typed.length === 0) return bytes
  const written = format.edit(bytes, edits, typed)
  const was = format.read(bytes)
  const now = format.read(written)
  if ('refused' in was || 'refused' in now) throw new Error('the file cannot be read')
  checkEdits(was, now, edits, typed)
  return written
}
