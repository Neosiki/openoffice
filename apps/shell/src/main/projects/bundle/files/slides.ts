/**
 * PowerPoint files (.pptx): the text of every slide shown, its notes, comments, diagrams
 * and charts, and of the masters behind them, and new bytes with only the named
 * characters changed. The slide engine is not involved.
 */
import { readCharts, shownPoints } from './chart'
import { OfficeFile, readDiagrams } from './ooxml'
import { editFile, readFile, type FileText, type TextFormat } from './parts'
import { readStory, Story } from './story'
import type { DocumentText, OpenRefusal, PlaceWhere, TextEdit, TypedEdit } from './types'
import { UnitList, unitSource } from './unit-list'
import { scanXml } from './xml-text'
import { FileRefusal } from './zip'

const MAIN =
  /(?:presentationml\.(?:presentation|slideshow|template)|ms-powerpoint\.(?:presentation|slideshow|template)\.macroEnabled)\.main\+xml$/
/** What is drawn behind the slides, notes pages and handouts */
const MASTERS = /presentationml\.(?:slideMaster|slideLayout|notesMaster|handoutMaster)\+xml$/

/** The slides in the order they are shown. One taken out of the show may lie in the file still. */
function shownSlides(file: OfficeFile, main: string): string[] {
  const ids: string[] = []
  scanXml(file.xml(main), {
    elements: { 'p:sldId': { open: (tag) => ids.push(tag.attr('r:id') ?? '') } },
  })
  const targets = new Map(file.relationsOf(main).map(({ id, target }) => [id, target]))
  return ids.flatMap((id) => targets.get(id) || [])
}

/** The slides shown and their notes, in the order they are read; a page used twice is read once */
export function pagesOf(file: OfficeFile): { part: string; where: PlaceWhere }[] {
  const [main] = file.partsOf(MAIN)
  if (!main) return []
  const pages = shownSlides(file, main).flatMap((part, n) => [
    { part, where: { area: 'slide', slide: n + 1 } as const },
    ...file
      .related(part, 'notesSlide')
      .map((notes) => ({ part: notes, where: { area: 'notes', slide: n + 1 } as const })),
  ])
  return pages.filter(({ part }, n) => pages.findIndex((page) => page.part === part) === n)
}

/** The comments of a slide: in the older form plain text, in the newer one paragraphs */
function readComments(part: string, xml: string, where: PlaceWhere, list: UnitList): void {
  const story = new Story(part, xml, where, list, { keepsName: true })
  story.elements['p:text'] = story.textElement((pieces) => list.add(unitSource(pieces, { where })))
  scanXml(xml, story)
}

function readPresentation(file: OfficeFile): FileText {
  const [main] = file.partsOf(MAIN)
  if (!main) throw new FileRefusal('damaged', 'no presentation in it')
  const list = new UnitList()
  /** a part with the charts and diagrams on it */
  const readPage = (part: string, where: PlaceWhere) => {
    if (!list.claim(part)) return
    readStory(part, file.xml(part), where, list, { keepsName: true })
    const chart: PlaceWhere = { ...where, area: 'chart' }
    readCharts(file, part, chart, list, shownPoints(chart))
    readDiagrams(file, part, where, list, { keepsName: true })
  }
  shownSlides(file, main).forEach((part, n) => {
    const slide = n + 1
    readPage(part, { area: 'slide', slide })
    for (const notes of file.related(part, 'notesSlide')) readPage(notes, { area: 'notes', slide })
    for (const comments of file.related(part, 'comments')) {
      if (!list.claim(comments)) continue
      readComments(comments, file.xml(comments), { area: 'comment', slide }, list)
    }
  })
  for (const part of file.partsOf(MASTERS)) readPage(part, { area: 'master' })
  return { sources: list.done(), tracked: false }
}

export const SLIDES: TextFormat<OfficeFile> = {
  open: (bytes) => new OfficeFile(bytes),
  read: readPresentation,
}

export function readSlides(bytes: Uint8Array): DocumentText | { refused: OpenRefusal } {
  return readFile(bytes, SLIDES)
}

/** Throws when an edit cannot be made or the new bytes do not pass the checks */
export function editSlides(
  bytes: Uint8Array,
  edits: readonly TextEdit[],
  typed: readonly TypedEdit[],
): Uint8Array {
  if (typed.length > 0) throw new Error('a PowerPoint file has no typed cells')
  return editFile(bytes, edits, SLIDES)
}
