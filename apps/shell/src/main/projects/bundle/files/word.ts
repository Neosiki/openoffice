/**
 * Word documents (.docx): every paragraph with text in it, and new bytes with only the
 * named characters changed. The document engine is not involved.
 */
import { readCharts, shownPoints } from './chart'
import { OfficeFile, readDiagrams } from './ooxml'
import { editFile, readFile, type FileText, type TextFormat } from './parts'
import { readStory, type Story } from './story'
import type { DocumentText, OpenRefusal, PlaceArea, TextEdit, TypedEdit } from './types'
import { UnitList } from './unit-list'
import { scanXml } from './xml-text'
import { FileRefusal } from './zip'

/** The parts that hold text, by the ending of their content type, in the order they are read */
const STORIES: readonly [RegExp, PlaceArea][] = [
  [/wordprocessingml\.header\+xml$/, 'header'],
  [/wordprocessingml\.footer\+xml$/, 'footer'],
  [/wordprocessingml\.footnotes\+xml$/, 'footnote'],
  [/wordprocessingml\.endnotes\+xml$/, 'endnote'],
  [/wordprocessingml\.comments\+xml$/, 'comment'],
  // building blocks: a placeholder text comes back when its control is emptied
  [/wordprocessingml\.document\.glossary\+xml$/, 'other'],
]
const MAIN =
  /(?:wordprocessingml\.(?:document|template)|ms-word\.(?:document|template)\.macroEnabled\w*)\.main\+xml$/
const SETTINGS = /wordprocessingml\.settings\+xml$/

const isOn = (value: string | undefined) => !/^(?:0|false|off)$/i.test(value ?? '1')

/** Whether Word records what is changed in this document */
function tracksChanges(file: OfficeFile): boolean {
  let tracks = false
  for (const part of file.partsOf(SETTINGS)) {
    if (part.includes('/glossary/')) continue
    scanXml(file.xml(part), {
      elements: {
        'w:trackRevisions': { open: (tag) => (tracks ||= isOn(tag.attr('w:val'))) },
        'w:documentProtection': {
          open: (tag) =>
            (tracks ||=
              tag.attr('w:edit') === 'trackedChanges' && isOn(tag.attr('w:enforcement') ?? '0')),
        },
      },
    })
  }
  return tracks
}

/** The parts with paragraphs in them, in the order they are read */
export function storiesOf(file: OfficeFile): [part: string, area: PlaceArea][] {
  const [main] = file.partsOf(MAIN)
  if (!main) throw new FileRefusal('damaged', 'no Word document in it')
  return [
    [main, 'body'],
    ...STORIES.flatMap(([type, area]) =>
      file.partsOf(type).map((part): [string, PlaceArea] => [part, area]),
    ),
  ]
}

function readDocument(file: OfficeFile): FileText {
  const stories = storiesOf(file)
  const list = new UnitList()
  const read: Story[] = []
  for (const [part, area] of stories) {
    read.push(readStory(part, file.xml(part), { area }, list, { keepsName: area !== 'body' }))
  }
  for (const [part] of stories) {
    readCharts(file, part, { area: 'chart' }, list, shownPoints({ area: 'chart' }))
    readDiagrams(file, part, { area: 'textbox' }, list, { keepsName: true })
  }
  if (read.some((story) => story.hasForeignText)) {
    throw new FileRefusal('unsupported', 'text of another file is taken in as it is')
  }
  return { sources: list.done(), tracked: tracksChanges(file) || read.some((s) => s.tracked) }
}

export const WORD: TextFormat<OfficeFile> = {
  open: (bytes) => new OfficeFile(bytes),
  read: readDocument,
}

export function readWord(bytes: Uint8Array): DocumentText | { refused: OpenRefusal } {
  return readFile(bytes, WORD)
}

/** Throws when an edit cannot be made or the new bytes do not pass the checks */
export function editWord(
  bytes: Uint8Array,
  edits: readonly TextEdit[],
  typed: readonly TypedEdit[],
): Uint8Array {
  if (typed.length > 0) throw new Error('a Word document has no typed cells')
  return editFile(bytes, edits, WORD)
}
