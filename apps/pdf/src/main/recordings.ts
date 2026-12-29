/**
 * Sound recordings kept in the document: each is an embedded file (so every viewer lists it with
 * the attachments and can take it out), and the catalog's /GenOfficeRecordings says which files
 * they are, their names and lengths. Ink refers to them by id (/GenOfficeInk /Rec, /At).
 */
import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFString,
  decodePDFRawStream,
  type PDFDocument,
} from 'pdf-lib'
import { GENOFFICE_INK_KEYS, type RecordingEdits, type RecordingInfo } from '../shared/ipc'
import { pdfDateString, pdfTextOf } from './annot-write'
import { addEmbeddedFile, removeEmbeddedFile } from './pdf-attachments'

const RECORDINGS = PDFName.of(GENOFFICE_INK_KEYS.recordings)
const name = (key: string) => PDFName.of(key)

/** A recording in the file; `label` is its name among the attachments */
export interface SavedRecording extends RecordingInfo {
  label: string
  mime: string
  size: number
}

interface Row {
  dict: PDFDict
  saved: SavedRecording
  sound: PDFRawStream
}

/** Epoch ms of a PDF date string; 0 when it cannot be read */
function msOf(date: string | undefined): number {
  const m = /^D:(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(?:([+-])(\d\d)'(\d\d)'?|Z)?/.exec(date ?? '')
  if (!m) return 0
  const [, y, mo, d, h, mi, s, sign, oh, om] = m
  const utc = Date.UTC(+y!, +mo! - 1, +d!, +h!, +mi!, +s!)
  const offset = sign ? (sign === '+' ? 1 : -1) * (+oh! * 60 + +om!) * 60_000 : 0
  return utc - offset
}

function rowsOf(doc: PDFDocument): Row[] {
  const list = doc.catalog.lookup(RECORDINGS)
  if (!(list instanceof PDFArray)) return []
  const out: Row[] = []
  for (let i = 0; i < list.size(); i++) {
    const dict = list.lookup(i)
    if (!(dict instanceof PDFDict)) continue
    const text = (key: string) => pdfTextOf(doc.context.lookup(dict.get(name(key))))
    const id = text('Id')
    const label = text('Label')
    const spec = dict.lookup(name('File'))
    const ef = spec instanceof PDFDict ? spec.lookup(name('EF')) : undefined
    const sound = ef instanceof PDFDict ? ef.lookup(name('F')) : undefined
    if (!id || !label || !(sound instanceof PDFRawStream)) continue
    const ms = dict.lookup(name('Ms'))
    const mime = sound.dict.lookup(name('Subtype'))
    const size = sound.dict.lookupMaybe(name('Params'), PDFDict)?.lookup(name('Size'))
    out.push({
      dict,
      sound,
      saved: {
        id,
        label,
        name: text('Name') ?? label,
        createdMs: msOf(text('Created')),
        durationMs: ms instanceof PDFNumber ? ms.asNumber() : 0,
        mime: mime instanceof PDFName ? mime.decodeText() : 'application/octet-stream',
        size: size instanceof PDFNumber ? size.asNumber() : sound.contents.length,
      },
    })
  }
  return out
}

export const readRecordings = (doc: PDFDocument): SavedRecording[] =>
  rowsOf(doc).map((row) => row.saved)

export function readRecordingSound(doc: PDFDocument, id: string): Uint8Array | null {
  const row = rowsOf(doc).find((r) => r.saved.id === id)
  return row ? decodePDFRawStream(row.sound).decode() : null
}

/** An attachment name nobody has: "sound.opus", "sound 2.opus", … */
function freeLabel(fileName: string, taken: ReadonlySet<string>): string {
  if (!taken.has(fileName)) return fileName
  const dot = fileName.lastIndexOf('.')
  const [stem, ext] = dot > 0 ? [fileName.slice(0, dot), fileName.slice(dot)] : [fileName, '']
  for (let n = 2; ; n++) if (!taken.has(`${stem} ${n}${ext}`)) return `${stem} ${n}${ext}`
}

export function applyRecordingEdits(doc: PDFDocument, edits: RecordingEdits): void {
  const rows = rowsOf(doc)
  const gone = new Set(edits.remove ?? [])
  const kept = rows.filter((row) => !gone.has(row.saved.id))
  for (const row of rows) {
    const spec = row.dict.get(name('File'))
    if (gone.has(row.saved.id) && spec instanceof PDFRef)
      removeEmbeddedFile(doc, row.saved.label, spec)
  }
  for (const { id, name: to } of edits.rename ?? []) {
    kept.find((row) => row.saved.id === id)?.dict.set(name('Name'), PDFHexString.fromText(to))
  }
  const list = kept.map((row) => row.dict)
  const ids = new Set(kept.map((row) => row.saved.id))
  for (const add of edits.add ?? []) {
    // the same recording twice (a save repeated after it went through): the one there stays
    if (ids.has(add.id)) continue
    ids.add(add.id)
    const { label, filespec } = addEmbeddedFile(doc, {
      name: (taken) => freeLabel(add.fileName, taken),
      bytes: add.bytes,
      mime: add.mime,
      description: add.name,
    })
    const dict = doc.context.obj({ V: 1, Ms: Math.max(0, Math.round(add.durationMs)) })
    dict.set(name('Id'), PDFHexString.fromText(add.id))
    dict.set(name('Label'), PDFHexString.fromText(label))
    dict.set(name('Name'), PDFHexString.fromText(add.name))
    dict.set(name('Created'), PDFString.of(pdfDateString(add.createdMs)))
    dict.set(name('File'), filespec)
    list.push(dict)
  }
  if (list.length === 0) doc.catalog.delete(RECORDINGS)
  else doc.catalog.set(RECORDINGS, doc.context.obj(list))
}

/**
 * A recording taken out by hand among the attachments: what the document says of it goes too.
 * Before that edit, which takes the file itself out of the list; its sound is deleted here, as the
 * list alone would leave it in the file.
 */
export function dropRecordingsNamed(doc: PDFDocument, names: readonly string[]): void {
  const taken = new Set(names)
  const rows = rowsOf(doc)
  const kept = rows.filter((row) => !taken.has(row.saved.label))
  if (kept.length === rows.length) return
  for (const row of rows) {
    const spec = row.dict.get(name('File'))
    const file = spec && doc.context.lookup(spec)
    const ef = file instanceof PDFDict ? file.lookup(name('EF')) : undefined
    const sound = ef instanceof PDFDict ? ef.get(name('F')) : undefined
    if (taken.has(row.saved.label) && sound instanceof PDFRef) doc.context.delete(sound)
  }
  if (kept.length === 0) doc.catalog.delete(RECORDINGS)
  else doc.catalog.set(RECORDINGS, doc.context.obj(kept.map((row) => row.dict)))
}

/** Attachment names of the recordings, for code that lists the other attachments */
export const recordingLabels = (doc: PDFDocument): Set<string> =>
  new Set(rowsOf(doc).map((row) => row.saved.label))
