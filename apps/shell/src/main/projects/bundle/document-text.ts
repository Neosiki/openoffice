/** A document as units, whatever its format, and whether it hides something from AIs */
import { createHash } from 'node:crypto'
import { readHidingMemoLabel } from '@genoffice/agent-core/hiding-memo'
import { hidingMarksOf, parseFileToText } from '@genoffice/file-parse'
import { isSameVersion, readDocumentFile, versionOf, type Refused } from './document-file'
import { ALIGNABLE_EXTS, readDocument } from './files'
import type { DocumentText, TextUnit } from './files/types'
import { openZip } from './files/zip'
import type { BundleDocument, FileVersion } from './types'

export interface ReadText extends DocumentText {
  version: FileVersion
  hides: boolean
}

/** The text the search index has for this very version */
export interface IndexedText {
  version: FileVersion
  text: string
}

const HANGUL: ReadonlySet<string> = new Set(['hwp', 'hwpx'])

/**
 * Kinds of files the app does not change here, but whose own editor can hide something in
 * them: the text alone does not tell.
 */
const MAY_HIDE: ReadonlySet<string> = new Set(['doc', 'json'])

/** Whether text the index has says all there is to know, so that the file need not be opened */
export const isReadFromIndex = (ext: string): boolean =>
  !ALIGNABLE_EXTS.has(ext) && !MAY_HIDE.has(ext)

const LINE_BREAK = /\r\n|[\n\r\v\f\u2028\u2029]/

/** Lines as units that are only shown */
function lineUnits(text: string): TextUnit[] {
  return text.split(LINE_BREAK).flatMap((line, n) =>
    line.trim() === ''
      ? []
      : [
          {
            id: String(n),
            where: { area: 'body' },
            text: line,
            editable: false,
            manual: 'format',
          } satisfies TextUnit,
        ],
  )
}

/**
 * How much XML a file may hold for a worker to have the memory to read and to change it
 * (`HEAP_LIMIT_MB` in `worker-pool.ts`): a workbook of 1.6 million cells is just below.
 */
const MAX_XML_BYTES = 56 * 1024 * 1024
const ZIPPED: ReadonlySet<string> = new Set(['docx', 'xlsx', 'xlsm', 'pptx', 'hwpx'])

export function holdsTooMuch(ext: string, bytes: Uint8Array, most = MAX_XML_BYTES): boolean {
  if (!ZIPPED.has(ext)) return false
  try {
    const parts = openZip(bytes).entries.filter(({ name }) => /\.xml$/i.test(name))
    return parts.reduce((sum, { size }) => sum + size, 0) > most
  } catch {
    // its reader says what is wrong with it
    return false
  }
}

/** Whether it holds a mark that hides something from AIs, or nobody can say that it holds none */
export async function isHiding(ext: string, bytes: Uint8Array, text: DocumentText | null) {
  if (!HANGUL.has(ext)) return (await hidingMarksOf(`x.${ext}`, bytes)) !== 'none'
  // a Hangul file whose memos nobody could look at
  if (!text) return true
  return text.units.some(
    (unit) => unit.where.area === 'comment' && readHidingMemoLabel(unit.text) !== null,
  )
}

/**
 * This reader takes only files that keep to the rules, because it writes them again. The rest
 * of the app may still open such a file and give its text to an AI, less what a mark hides.
 */
async function damaged(ext: string, bytes: Uint8Array, version: FileVersion): Promise<Refused> {
  const isMarked = (await hidingMarksOf(`x.${ext}`, bytes)) === 'marked'
  return { refused: 'damaged', version, ...(isMarked && { hides: true }) }
}

/** Reads a document. Null: `isKnown` says that the caller has this version already */
export async function readText(
  { path, ext }: BundleDocument,
  { indexed, isKnown }: { indexed?: IndexedText; isKnown?: (version: FileVersion) => boolean } = {},
): Promise<ReadText | Refused | null> {
  if (indexed) {
    // nothing in the file can be changed, so nobody asks for its hash
    const units = lineUnits(indexed.text)
    return { version: indexed.version, hash: '', units, tracked: false, hides: false }
  }
  const file = await readDocumentFile(path, isKnown)
  if ('refused' in file) return file
  const { version, bytes } = file
  if (!bytes) return null
  if (holdsTooMuch(ext, bytes)) return { refused: 'too-large', version }

  const read = readDocument(ext, bytes)
  if (!('refused' in read)) return { ...read, version, hides: await isHiding(ext, bytes, read) }
  if (read.refused === 'damaged') return damaged(ext, bytes, version)
  if (read.refused !== 'unsupported') return { refused: read.refused, version }

  const parsed = await parseFileToText(path)
  const now = await versionOf(path)
  if ('refused' in now) return now
  // it reads the file by itself: the text of another version belongs to no hash here
  if (!isSameVersion(version, now)) return { refused: 'locked', version: now }
  if (!parsed.ok || parsed.text === undefined) {
    if (/password/i.test(parsed.error ?? '')) return { refused: 'password', version }
    if (parsed.kind === 'unsupported') return { refused: 'unsupported', version }
    return damaged(ext, bytes, version)
  }
  return {
    version,
    hash: createHash('sha256').update(bytes).digest('hex'),
    units: lineUnits(parsed.text),
    tracked: false,
    hides: await isHiding(ext, bytes, null),
  }
}
