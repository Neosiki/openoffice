/**
 * The comments of a sheet. One with replies is stored twice: as a thread, and as a plain
 * comment for older programs that quotes the whole thread.
 */
import type { OfficeFile } from './ooxml'
import { cutRuns } from './parts'
import type { PlaceWhere } from './types'
import { unitSource, type UnitList } from './unit-list'
import { Characters, textOf, type Piece, type Run, type UnitSource } from './units'
import { scanXml } from './xml-text'

/** What each thread says, one text after the other, by the id of its first comment */
function readThreads(file: OfficeFile, part: string, sheet: string): Map<string, UnitSource[]> {
  const xml = file.xml(part)
  const characters = new Characters(part, xml, 'cell')
  const threads = new Map<string, UnitSource[]>()
  let thread = ''
  let where: PlaceWhere = { area: 'comment', sheet }
  let runs: Piece[] = []
  let mentionsEnd = 0
  scanXml(xml, {
    text: characters.text,
    elements: {
      'tc:threadedComment': {
        open: (tag) => {
          thread = tag.attr('parentId') ?? tag.attr('id') ?? ''
          where = { area: 'comment', sheet, cell: tag.attr('ref') }
          runs = []
          mentionsEnd = 0
        },
        close: () => {
          const own = threads.get(thread) ?? []
          threads.set(thread, own)
          // a mention says where in the text it stands, so what comes before its end is kept
          const { length } = textOf(runs)
          const cut = Math.min(mentionsEnd, length)
          if (cut > 0) own.push(unitSource(cutRuns(file, runs, 0, cut), { where, manual: 'field' }))
          own.push(unitSource(cut > 0 ? cutRuns(file, runs, cut, length) : runs, { where }))
        },
      },
      'tc:text': characters.element((pieces) => (runs = pieces)),
      'tc:mention': {
        open: (tag) => {
          const end = Number(tag.attr('startIndex') ?? 0) + Number(tag.attr('length') ?? 0)
          mentionsEnd = Math.max(mentionsEnd, end)
        },
      },
    },
  })
  return threads
}

/** Whether a plain comment quotes all of a thread; each quoted text becomes a copy of its own */
function quotes(file: OfficeFile, runs: readonly Run[], thread: readonly UnitSource[]): boolean {
  const text = textOf(runs)
  const found: [number, number][] = []
  let from = 0
  for (const { unit } of thread) {
    const at = text.indexOf(unit.text, from)
    if (at < 0) return false
    from = at + unit.text.length
    found.push([at, from])
  }
  thread.forEach((source, n) => source.copies.push(cutRuns(file, runs, ...found[n]!)))
  return true
}

export function readComments(
  file: OfficeFile,
  sheetPart: string,
  sheet: string,
  list: UnitList,
): void {
  const threads = new Map(
    file
      .related(sheetPart, 'threadedComment')
      .flatMap((part) => [...readThreads(file, part, sheet)]),
  )
  const plain: UnitSource[] = []
  for (const part of file.related(sheetPart, 'comments')) {
    const xml = file.xml(part)
    const characters = new Characters(part, xml, 'cell')
    const authors: string[] = []
    let author = ''
    let where: PlaceWhere = { area: 'comment', sheet }
    let runs: Piece[] = []
    let reading = false
    scanXml(xml, {
      text: characters.text,
      elements: {
        's:author': characters.element((pieces) => authors.push(textOf(pieces))),
        's:comment': {
          open: (tag) => {
            author = authors[Number(tag.attr('authorId'))] ?? ''
            where = { area: 'comment', sheet, cell: tag.attr('ref') }
            runs = []
          },
          close: () => {
            const thread = author.startsWith('tc=') ? threads.get(author.slice(3)) : undefined
            if (!thread || !quotes(file, runs, thread)) plain.push(unitSource(runs, { where }))
          },
        },
        's:rPh': { open: () => (reading = true), close: () => (reading = false) },
        's:t': characters.element((pieces) => {
          if (!reading) for (const piece of pieces) runs.push(piece)
        }, true),
      },
    })
  }
  for (const thread of threads.values()) list.addAll(thread)
  list.addAll(plain)
}
