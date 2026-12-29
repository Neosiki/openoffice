/**
 * Reading a part that is made of paragraphs: Word's body, headers, notes and comments,
 * slides and their notes, and the text of drawings, diagrams and charts. All of them are
 * `w:p` or `a:p` with runs in them.
 */
import type { ManualReason, PlaceArea, PlaceWhere } from './types'
import { MAX_OPEN_HOLDS, Paragraph, Rows, type Hold, type UnitList } from './unit-list'
import { Characters, textOf, type Piece, type Run } from './units'
import { scanXml, type ElementHandler, type Tag, type XmlHandlers } from './xml-text'

/** Fields Word fills with today's date, or with a date it keeps itself */
const DATE_FIELDS = new Set(['DATE', 'TIME', 'SAVEDATE', 'PRINTDATE', 'CREATEDATE'])
/**
 * Fields whose result someone typed, or that repeat text of this same document: they are
 * changed as the text they repeat is, so that both still agree. Any other result is one
 * Word computes or fetches, and would come back.
 */
const TEXT_FIELDS = new Set(['HYPERLINK', 'REF', 'STYLEREF', 'TOC', 'TOA', 'INDEX', 'FORMTEXT'])
/** Field codes that hold addresses, which are not looked at */
const ADDRESS_FIELDS = new Set(['HYPERLINK', 'INCLUDEPICTURE', 'INCLUDETEXT', 'LINK', 'ADDIN'])

const fieldName = (code: string) => /^\s*([^\s\\"]*)/.exec(code)![1]!.toUpperCase()

function fieldReason(code: string): ManualReason | undefined {
  const name = fieldName(code)
  if (DATE_FIELDS.has(name)) return 'auto-date'
  return TEXT_FIELDS.has(name) ? undefined : 'field'
}

/** A field (or a control bound to data), from its beginning to its end */
interface Region extends Hold {
  /** the field's own words, while they are being read; not shown */
  code?: string
  /** the innermost field around the text whose words are being read */
  reader?: Region | null
  /** the innermost region around the text that keeps it from being changed */
  holder?: Region | null
}

/** Records of tracked changes whose text, if they have any, is in the document */
const REVISIONS = [
  'w:ins',
  'w:moveTo',
  'w:moveToRangeStart',
  'w:moveFromRangeStart',
  'w:cellIns',
  'w:cellDel',
  'w:cellMerge',
  'w:rPrChange',
  'w:pPrChange',
  'w:sectPrChange',
  'w:tblPrChange',
  'w:tblPrExChange',
  'w:tblGridChange',
  'w:trPrChange',
  'w:tcPrChange',
  'w:numberingChange',
  'w:customXmlInsRangeStart',
  'w:customXmlDelRangeStart',
]
/** Records whose text is not in the document any more */
const DELETIONS = ['w:del', 'w:moveFrom']

/** Elements of a run that stand for one character */
const CHARACTERS: Readonly<Record<string, string>> = {
  'w:tab': '\t',
  'w:ptab': '\t',
  'w:br': '\n',
  'w:cr': '\n',
  'w:noBreakHyphen': '-',
  'w:sym': ' ',
  'a:br': '\n',
}

export interface StoryOptions {
  /** the part's name says enough: a table or text box in a header is still "header" */
  keepsName?: boolean
  /** why the fields of a drawing are not changed, when it is always the same */
  fieldReason?: ManualReason
}

export class Story implements XmlHandlers {
  /** a tracked change is left in it */
  tracked = false
  /** it takes in a whole other file, whose text is not read */
  hasForeignText = false
  readonly elements: Record<string, ElementHandler>

  private readonly paragraphs: Paragraph[] = []
  private readonly rows = new Rows()
  private regions: Region[] = []
  private readonly controls: { bound: boolean }[] = []
  private readonly alternates: (Paragraph | undefined)[] = []
  private readonly leaving: (() => void)[] = []
  private deleted = 0
  private readonly characters: Characters

  constructor(
    part: string,
    xml: string,
    private where: PlaceWhere,
    /** where its units go; a reader may send some of them elsewhere for a while */
    public list: UnitList,
    private readonly options: StoryOptions = {},
  ) {
    this.characters = new Characters(part, xml)
    const inText = (pieces: Piece[]) => pieces.forEach((piece) => this.put(piece))
    const paragraph: ElementHandler = {
      open: () => this.paragraphs.push(new Paragraph()),
      close: () => this.finish(true),
    }
    const row: ElementHandler = {
      open: () => this.rows.openRow(),
      close: () => this.rows.closeRow(),
    }
    const cell: ElementHandler = {
      open: () => this.rows.openCell(),
      close: () => this.rows.closeCell(),
    }
    const branch: ElementHandler = {
      open: () => this.list.openBranch(),
      close: () => this.alternates.at(-1)?.closeBranch(),
    }
    const table: ElementHandler = {
      open: () => this.enter('table'),
      close: () => this.leaving.pop()?.(),
    }
    this.elements = {
      'w:p': paragraph,
      'a:p': paragraph,
      // the small text over a word is no part of the line it stands over
      'w:rt': { open: paragraph.open, close: () => this.finish(false) },
      'w:t': this.characters.element(inText, true),
      'a:t': this.textElement(inText),
      'm:t': this.textElement(inText),
      'w:instrText': this.textElement((pieces) => {
        const field = this.regions.at(-1)?.reader
        if (field) field.code += textOf(pieces)
      }),
      'w:fldChar': { open: (tag) => this.fieldMark(tag.attr('w:fldCharType')) },
      'w:fldSimple': this.region((tag) => {
        const code = tag.attr('w:instr') ?? ''
        this.addCode(code)
        return fieldReason(code)
      }),
      'a:fld': this.region(
        (tag) =>
          options.fieldReason ??
          (/^datetime/i.test(tag.attr('type') ?? '') ? 'auto-date' : 'field'),
      ),
      'm:oMath': this.region(() => 'formula'),
      'w:sdt': {
        open: () => this.controls.push({ bound: false }),
        close: () => this.controls.pop(),
      },
      'w:dataBinding': { open: () => this.bind() },
      'w15:dataBinding': { open: () => this.bind() },
      // Word fills a bound control from the data when it opens the file
      'w:sdtContent': this.region(() => (this.controls.at(-1)?.bound ? 'field' : undefined)),
      'w:listItem': {
        open: (tag) => this.addName(tag.attr('w:displayText') ?? tag.attr('w:value') ?? ''),
      },
      'v:textpath': {
        open: (tag) => this.list.addNote(tag.attr('string') ?? '', this.where, 'field'),
      },
      'w:tbl': table,
      'a:tbl': table,
      'w:tr': row,
      'a:tr': row,
      'w:tc': cell,
      'a:tc': cell,
      'w:txbxContent': {
        open: () => this.enter('textbox', true),
        close: () => this.leaving.pop()?.(),
      },
      'mc:AlternateContent': {
        open: () => {
          this.list.openAlternates()
          this.alternates.push(this.paragraphs.at(-1))
          this.alternates.at(-1)?.openAlternates()
        },
        close: () => {
          this.list.closeAlternates()
          this.alternates.pop()?.closeAlternates()
        },
      },
      'mc:Choice': branch,
      'mc:Fallback': branch,
      'w:altChunk': { open: () => (this.hasForeignText = true) },
    }
    for (const [name, text] of Object.entries(CHARACTERS)) {
      this.elements[name] = {
        // the same name is a tab stop in the settings of a paragraph
        open: (tag) => (tag.parent === 'w:r' || tag.parent === 'a:p') && this.put({ fixed: text }),
      }
    }
    for (const name of REVISIONS) this.elements[name] = { open: () => (this.tracked = true) }
    for (const name of DELETIONS) {
      this.elements[name] = {
        open: () => {
          this.tracked = true
          this.deleted++
        },
        close: () => this.deleted--,
      }
    }
  }

  get text(): Characters['text'] {
    return this.characters.text
  }

  textElement(done: (pieces: Piece[]) => void): ElementHandler {
    return this.characters.element(done)
  }

  put(run: Run): void {
    const region = this.regions.at(-1)
    if (this.deleted > 0 || region?.reader) return
    this.paragraphs.at(-1)?.put(run, region?.holder ?? null)
  }

  private finish(inLine: boolean): void {
    const text = this.paragraphs.pop()!.finish(this.list, this.where, this.rows.label)
    if (inLine) this.rows.read(text)
  }

  private enter(area: PlaceArea, apart = false): void {
    const { where, regions } = this
    const back = apart ? this.rows.leaveTable() : undefined
    this.leaving.push(() => {
      back?.()
      this.where = where
      this.regions = regions
    })
    if (!this.options.keepsName) this.where = { ...where, area }
    if (apart) this.regions = []
  }

  private region(reason: (tag: Tag) => ManualReason | undefined): ElementHandler {
    const open: Region[] = []
    return {
      open: (tag) => {
        const region: Region = { manual: reason(tag) }
        open.push(region)
        this.openRegion(region)
      },
      close: () => this.endRegion(open.pop()),
    }
  }

  private openRegion(region: Region): void {
    if (this.regions.length >= MAX_OPEN_HOLDS) throw new Error('too many open fields')
    this.regions.push(region)
    this.settle(this.regions.length - 1)
  }

  private endRegion(region: Region | undefined): void {
    const at = region ? this.regions.lastIndexOf(region) : -1
    if (at < 0) return
    this.regions.splice(at, 1)
    this.settle(at)
  }

  /** What the regions from this one on are, given what they stand in */
  private settle(from: number): void {
    for (let at = from; at < this.regions.length; at++) {
      const region = this.regions[at]!
      const around = this.regions[at - 1]
      region.reader = region.code === undefined ? (around?.reader ?? null) : region
      region.holder = region.manual ? region : (around?.holder ?? null)
    }
  }

  private readonly fields: Region[] = []

  /** `begin` code `separate` result `end`, in runs of their own and often paragraphs apart */
  private fieldMark(type: string | undefined): void {
    if (type === 'begin') {
      const field: Region = { code: '' }
      this.fields.push(field)
      this.openRegion(field)
      return
    }
    const field = type === 'end' ? this.fields.pop() : this.fields.at(-1)
    if (!field) return
    if (field.code !== undefined) {
      this.addCode(field.code)
      field.manual = fieldReason(field.code)
      field.code = undefined
      this.settle(this.regions.lastIndexOf(field))
    }
    if (type === 'end') this.endRegion(field)
  }

  /** Words written in the field itself (a prompt, an index entry) come back when it is updated */
  private addCode(code: string): void {
    if (this.deleted > 0 || ADDRESS_FIELDS.has(fieldName(code))) return
    // how a date or number is to look is no text
    const words = code.replace(/\\[@#]\s*"[^"]*"/g, '')
    if (/"|BUTTON/i.test(words) || (words.includes('=') && /\d/.test(words))) {
      this.addName(code.trim())
    }
  }

  /** Words of a field or control that are not in the text itself */
  private addName(text: string): void {
    this.list.addNote(text, { ...this.where, area: 'field' }, 'field')
  }

  private bind(): void {
    const control = this.controls.at(-1)
    if (control) control.bound = true
  }
}

/** Reads one part into the list */
export function readStory(
  part: string,
  xml: string,
  where: PlaceWhere,
  list: UnitList,
  options?: StoryOptions,
): Story {
  const story = new Story(part, xml, where, list, options)
  scanXml(xml, story)
  return story
}
