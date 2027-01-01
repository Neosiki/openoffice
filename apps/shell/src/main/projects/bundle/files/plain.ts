/**
 * Markdown and text files: a line is a unit, and new bytes have only the named characters
 * changed. In Markdown an address or a tag stands in the unit's text as so many
 * placeholders, which keeps positions true and keeps a value from being read across it.
 */
import { markdownMarks, type MarkdownMarks, type Stretch } from './markdown-marks'
import { checkTexts, type FileText } from './parts'
import { changeUnits, decodeText, notWritable, readWith, spliced } from './text-file'
import type { DocumentText, OpenRefusal, PlaceWhere, TextEdit, TypedEdit } from './types'
import { UnitList, unitSource } from './unit-list'
import type { Run } from './units'

const PLACEHOLDER = '\ufffc'
const LINES = /[^\r\n]+/g

const BODY: PlaceWhere = { area: 'body' }
const CODE: PlaceWhere = { area: 'code' }

/** The stretches in order, each with whether it is code */
const inOrder = ({ masked, code }: MarkdownMarks) =>
  [
    ...masked.map((stretch) => ({ ...stretch, isCode: false })),
    ...code.map((stretch) => ({ ...stretch, isCode: true })),
  ].sort((a, b) => a.start - b.start)

function readLines(source: string, marks: MarkdownMarks): FileText {
  const list = new UnitList()
  const stretches = inOrder(marks)
  let next = 0
  for (const { index: start, 0: line } of source.matchAll(LINES)) {
    const end = start + line.length
    const runs: Run[] = []
    const code: Stretch[] = []
    const put = (from: number, to: number) => {
      if (from < to) runs.push({ part: '', start: from, end: to, text: source.slice(from, to) })
    }
    let at = start
    while (next < stretches.length && stretches[next]!.end <= start) next++
    for (let n = next; n < stretches.length && stretches[n]!.start < end; n++) {
      const from = Math.max(stretches[n]!.start, start)
      const to = Math.min(stretches[n]!.end, end)
      put(at, from)
      runs.push({ fixed: PLACEHOLDER.repeat(to - from) })
      if (stretches[n]!.isCode) code.push({ start: from, end: to })
      at = to
    }
    put(at, end)
    if (runs.some((run) => 'part' in run)) list.add(unitSource(runs, { where: BODY }))
    for (const { start: from, end: to } of code) list.addNote(source.slice(from, to), CODE, 'code')
  }
  return { sources: list.done(), tracked: false }
}

const NOTHING: MarkdownMarks = { masked: [], code: [] }

/** Reads and changes files of lines; `marksIn`: what in a source is not text */
function lineFormat(marksIn: (source: string) => MarkdownMarks) {
  const readText = (bytes: Uint8Array) => {
    const { text, encode } = decodeText(bytes)
    const { sources, tracked } = readLines(text, marksIn(text))
    if (!encode) notWritable(sources)
    return { text, encode, sources, tracked }
  }
  return {
    source: readText,
    read: (bytes: Uint8Array): DocumentText | { refused: OpenRefusal } => readWith(bytes, readText),

    /** Throws when an edit cannot be made or the new text does not pass the checks */
    edit: (
      bytes: Uint8Array,
      edits: readonly TextEdit[],
      typed: readonly TypedEdit[],
    ): Uint8Array => {
      if (typed.length > 0) throw new Error('a text has no typed cells')
      const { text, encode, sources } = readText(bytes)
      const { changes, wanted } = changeUnits(sources, edits)
      const now = spliced(
        text,
        [...changes].flatMap(([{ start }, own]) =>
          own.map(({ from, to, text: put }) => ({
            start: start + from,
            end: start + to,
            text: put,
          })),
        ),
      )
      if (now === text || !encode) return bytes
      const written = encode(now)
      checkTexts({ was: sources, now: readText(written).sources, wanted })
      return written
    },
  }
}

export const {
  source: markdownSource,
  read: readMarkdown,
  edit: editMarkdown,
} = lineFormat(markdownMarks)
export const { read: readPlain, edit: editPlain } = lineFormat(() => NOTHING)
