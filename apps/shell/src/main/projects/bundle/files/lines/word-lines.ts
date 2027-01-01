/** Paragraphs and table rows of a Word document (.docx) */
import type { OfficeFile } from '../ooxml'
import type { Splice } from '../text-file'
import { storiesOf, WORD } from '../word'
import type { Grid, Reach } from './xml-grid'
import {
  around,
  attr,
  childOf,
  closeTag,
  escaped,
  firstInside,
  inside,
  numberAttr,
  openTag,
  openTagWith,
  prefixOf,
  rawOf,
  rawWithout,
  type Elem,
} from './xml-outline'
import type { LineRules } from './xml-rules'

/** What a control says of itself when its content is not made of lines: a choice, a date, data */
const FIXED_CONTROLS = new Set([
  'w:text',
  'w:date',
  'w:comboBox',
  'w:dropDownList',
  'w:picture',
  'w:dataBinding',
  'w15:dataBinding',
  'w:showingPlcHdr',
])

/** Everything a paragraph or row can have in it and still be nothing but text */
const PLAIN = new Set([
  'w:p',
  'w:r',
  'w:t',
  'w:tab',
  'w:ptab',
  'w:br',
  'w:cr',
  'w:sym',
  'w:noBreakHyphen',
  'w:softHyphen',
  'w:lastRenderedPageBreak',
  'w:proofErr',
  'w:hyperlink',
  'w:tc',
])
/** How something looks; what is in these is no content */
const LOOKS = new Set(['w:pPr', 'w:rPr', 'w:trPr', 'w:tcPr', 'w:tblPrEx'])

const CHANGES = ['w:rPrChange', 'w:pPrChange', 'w:trPrChange', 'w:tcPrChange', 'w:tblPrExChange']
const NOT_IN_COPIES = new Set([
  ...CHANGES,
  'w:ins',
  'w:del',
  'w:moveFrom',
  'w:moveTo',
  'w:cellIns',
  'w:cellDel',
  'w:cellMerge',
  'w:sectPr',
  'w:pageBreakBefore',
  // which part of the table style applies: Word works it out
  'w:cnfStyle',
  'w:tblHeader',
  'w:vMerge',
])
/** What makes a run look like a link */
const LINK_LOOK = new Set(['w:rStyle', 'w:color', 'w:u'])
/** Where the search for the runs of a paragraph ends */
const OWN = new Set(['w:pPr', 'w:rPr', 'w:p', 'mc:AlternateContent'])

const VERTICAL_MERGE = /<(?:[\w.-]+:)?vMerge\b[^>]*?(?:\/>|>\s*<\/[^>]*>)/

const isOn = (xml: string, element: Elem) =>
  !/^(?:0|false|off)$/i.test(attr(xml, element, 'val') ?? '1')

const copyOf = (xml: string, properties: Elem) =>
  rawWithout(xml, properties, ({ name }) => NOT_IN_COPIES.has(name))

/** The look of the first text of a paragraph as `w:rPr`, '' for that of its style */
function textLook(xml: string, paragraph: Elem): string {
  let fields = 0
  const runs: { run: Elem; isLink: boolean }[] = []
  for (const element of inside(paragraph, OWN)) {
    if (element.name === 'w:fldChar') {
      const type = attr(xml, element, 'fldCharType')
      if (type === 'begin') fields++
      if (type === 'end') fields--
    }
    if (element.name !== 'w:r') continue
    const hasText = element.children.some(
      ({ name, opened, closes }) => name === 'w:t' && /\S/.test(xml.slice(opened, closes)),
    )
    const isLink = fields > 0 || element.parent?.name === 'w:hyperlink'
    if (hasText) runs.push({ run: element, isLink })
  }
  const first = runs.find(({ isLink }) => !isLink) ?? runs[0]
  if (first) {
    const look = childOf(first.run, 'w:rPr')
    if (!look) return ''
    if (!first.isLink) return copyOf(xml, look)
    return rawWithout(xml, look, ({ name }) => NOT_IN_COPIES.has(name) || LINK_LOOK.has(name))
  }
  // no text yet: what the empty run says, or the mark at the end, holds for what is typed
  const empty = childOf(paragraph, 'w:r')
  const look = childOf(empty, 'w:rPr') ?? childOf(childOf(paragraph, 'w:pPr'), 'w:rPr')
  return look ? copyOf(xml, look) : ''
}

/** A run with this text; tabs and line breaks are elements */
function runOf(w: string, look: string, text: string): string {
  const pieces = text.split(/([\t\n])/).map((piece) => {
    if (piece === '\t') return `<${w}tab/>`
    if (piece === '\n') return `<${w}br/>`
    return piece && `<${w}t xml:space="preserve">${escaped(piece)}</${w}t>`
  })
  return `<${w}r>${look}${pieces.join('')}</${w}r>`
}

const PAGE_BREAK = 'w:pageBreakBefore'
/** The properties that come before a page break in the format */
const BEFORE_BREAK =
  /^<[^>]*>(?:\s*<(?:[\w.-]+:)?(?:pStyle|keepNext|keepLines)\b[^>]*?(?:\/>|>\s*<\/[^>]*>))*/

interface NewText {
  text: string
  /** the settings of the section it is to end, as they are written */
  section?: string
  breaks?: boolean
}

function paragraphLike(
  xml: string,
  like: Elem | undefined,
  w: string,
  { text, section = '', breaks = false }: NewText,
): string {
  if (!like) return `<${w}p>${text && runOf(w, '', text)}</${w}p>`
  const look = textLook(xml, like)
  const properties = childOf(like, 'w:pPr')
  // without text the mark at the end keeps the look for what is typed there later
  const mark = text || !look ? '' : look
  const drops = (child: Elem) =>
    NOT_IN_COPIES.has(child.name) ||
    (mark !== '' && child.name === 'w:rPr') ||
    // one large letter beside the lines, not a frame of lines
    (child.name === 'w:framePr' && attr(xml, child, 'dropCap') !== undefined)
  let looks = properties ? rawWithout(xml, properties, drops) : ''
  if (mark || section || breaks) {
    const end = /<\/[^<>]*>$/.exec(looks)?.[0]
    let begun = end ? looks.slice(0, -end.length) : `<${w}pPr>`
    if (breaks) begun = begun.replace(BEFORE_BREAK, (some) => `${some}<${w}pageBreakBefore/>`)
    looks = `${begun}${mark}${section}</${w}pPr>`
  }
  const tag = openTag(xml, like, (name, was) => (name.startsWith('xmlns') ? was : null))
  return `${tag}${looks}${text && runOf(w, look, text)}${closeTag(xml, like)}`
}

/** A page break before a paragraph that is there already */
function breakBefore(xml: string, paragraph: Elem): Splice {
  const w = prefixOf(xml, paragraph)
  const mark = `<${w}pageBreakBefore/>`
  const whole = `<${w}pPr>${mark}</${w}pPr>`
  if (paragraph.opened === paragraph.end) {
    const text = `${openTag(xml, paragraph)}${whole}${closeTag(xml, paragraph)}`
    return { start: paragraph.start, end: paragraph.end, text }
  }
  const properties = childOf(paragraph, 'w:pPr')
  if (!properties) return { start: paragraph.opened, end: paragraph.opened, text: whole }
  if (properties.opened === properties.end) {
    return { start: properties.start, end: properties.end, text: whole }
  }
  // one that is switched off
  const own = childOf(properties, PAGE_BREAK)
  if (own) return { start: own.start, end: own.end, text: mark }
  const before = BEFORE_BREAK.exec(rawOf(xml, properties))![0]
  const start = properties.start + before.length
  return { start, end: start, text: mark }
}

/** Only the mark of where the document was left last begins and ends in it */
function hasOwnBookmarks(xml: string, element: Elem, marks: readonly Elem[]): boolean {
  const ids = (name: string) =>
    marks.filter((mark) => mark.name === name).map((mark) => attr(xml, mark, 'id'))
  const begun = marks.filter(({ name }) => name === 'w:bookmarkStart')
  return (
    begun.every((mark) => attr(xml, mark, 'name') === '_GoBack') &&
    ids('w:bookmarkStart').sort().join() === ids('w:bookmarkEnd').sort().join()
  )
}

function isPlain(xml: string, element: Elem): boolean {
  const marks: Elem[] = []
  for (const child of inside(element, LOOKS)) {
    const { name } = child
    if (name === 'w:pPr') {
      if (childOf(child, 'w:sectPr')) return false
    } else if (name === 'w:br') {
      if (/^(?:page|column)$/.test(attr(xml, child, 'type') ?? '')) return false
    } else if (name === 'w:bookmarkStart' || name === 'w:bookmarkEnd') marks.push(child)
    else if (!PLAIN.has(name) && !LOOKS.has(name)) return false
  }
  return hasOwnBookmarks(xml, element, marks)
}

const continues = (xml: string, cell: Elem) => {
  const merge = childOf(cell, 'w:vMerge')
  return merge !== undefined && attr(xml, merge, 'val') !== 'restart'
}

/** Children of an element, also those inside of controls */
function own(element: Elem, name: string): Elem[] {
  return element.children.flatMap((child) => {
    if (child.name === name) return [child]
    return /^w:(?:sdt|sdtContent|customXml)$/.test(child.name) ? own(child, name) : []
  })
}

/** By the column of the grid a cell begins at: one that goes on is that of the row above */
function gridOf(xml: string, table: Elem): Grid {
  let above = new Map<number, Reach>()
  const rows = own(table, 'w:tr').map((row, n) => {
    const reaches = new Map<number, Reach>()
    let column = numberAttr(xml, childOf(row, 'w:gridBefore'), 'val', 0)
    const cells = own(row, 'w:tc').map((cell, at) => {
      const from = continues(xml, cell) ? above.get(column) : undefined
      const reach = from ?? { origin: cell, first: n, last: n }
      reach.last = n
      if (childOf(cell, 'w:vMerge')) reaches.set(column, reach)
      column += numberAttr(xml, childOf(cell, 'w:gridSpan'), 'val', 1)
      return { cell, column: at + 1, isCovered: from !== undefined, reach }
    })
    above = reaches
    return { row, cells }
  })
  return { table, rows }
}

/** A cell of a new row; `goesOn`: the merged cell above takes it in */
function cellLike(xml: string, like: Elem, w: string, text: string, goesOn: boolean): string {
  const properties = childOf(like, 'w:tcPr')
  const drops = ({ name }: Elem) => NOT_IN_COPIES.has(name) && !(goesOn && name === 'w:vMerge')
  let look = properties ? rawWithout(xml, properties, drops) : ''
  if (goesOn) look = look.replace(VERTICAL_MERGE, `<${w}vMerge/>`)
  const first = firstInside(like, 'w:p', 'w:tbl')
  const paragraph = paragraphLike(xml, first, w, { text })
  return `${openTagWith(xml, like, { id: null })}${look}${paragraph}${closeTag(xml, like)}`
}

export const WORD_LINES: LineRules<OfficeFile> = {
  format: WORD,
  stories: (file) =>
    storiesOf(file)
      .filter(([, area]) => area !== 'comment' && area !== 'other')
      .map(([part, area]) => ({ part, where: { area } })),
  paragraph: 'w:p',
  table: 'w:tbl',
  row: 'w:tr',
  cell: 'w:tc',
  boxes: new Set(['w:txbxContent']),
  apart: new Set(['w:txbxContent', 'w:footnote', 'w:endnote']),
  ways: new Set(['mc:Choice', 'mc:Fallback']),
  objects: new Set([
    'w:drawing',
    'w:pict',
    'w:object',
    'm:oMath',
    'w:fldChar',
    'w:fldSimple',
    'w:sdt',
    'w:footnoteReference',
    'w:endnoteReference',
  ]),
  others: [
    'mc:AlternateContent',
    'w:sdtContent',
    'w:customXml',
    'w:vMerge',
    'w:gridSpan',
    'w:gridBefore',
    PAGE_BREAK,
    ...FIXED_CONTROLS,
  ],

  placeOf: (element, story) =>
    story.area === 'body' && element.name === 'w:tc' ? { area: 'table' } : story,
  gridOf,
  fieldMarks: (xml) => (element) => {
    if (element.name !== 'w:fldChar') return null
    const type = attr(xml, element, 'fldCharType')
    if (type === 'begin') return { begins: '' }
    return type === 'end' ? { ends: '' } : null
  },
  isShut(element) {
    let control = around(element, new Set(['w:sdt']))
    while (control) {
      if (control.children.some(({ name }) => FIXED_CONTROLS.has(name))) return true
      control = around(control, new Set(['w:sdt']))
    }
    return false
  },

  isPlain,
  breaks: {
    of(xml, paragraph) {
      const own = childOf(paragraph, PAGE_BREAK)
      return own && isOn(xml, own) ? [PAGE_BREAK] : []
    },
    before: breakBefore,
  },
  paragraphsLike(xml, like, texts, breaks) {
    const w = prefixOf(xml, like)
    // a section ends with its last paragraph, so the last of the new ones takes that on
    const section = childOf(childOf(like, 'w:pPr'), 'w:sectPr')
    const made = texts.map((text, n) =>
      paragraphLike(xml, like, w, {
        text,
        section: section && n === texts.length - 1 ? rawOf(xml, section) : '',
        breaks: n === 0 && breaks.length > 0,
      }),
    )
    return { xml: made.join(''), drops: section ? [section] : [] }
  },
  filled(xml, paragraph, text) {
    const w = prefixOf(xml, paragraph)
    const runs = paragraph.children.filter(({ name }) => name === 'w:r')
    if (!runs.every((run) => isPlain(xml, run))) return null
    const properties = childOf(paragraph, 'w:pPr')
    const others = paragraph.children.filter((one) => one !== properties && !runs.includes(one))
    return [
      openTag(xml, paragraph),
      properties ? rawOf(xml, properties) : '',
      text && runOf(w, textLook(xml, paragraph), text),
      ...others.map((one) => rawOf(xml, one)),
      closeTag(xml, paragraph),
    ].join('')
  },
  rowLike(xml, like, cells, { detailOf }) {
    const w = prefixOf(xml, like)
    const looks = like.children
      .filter(({ name }) => name === 'w:tblPrEx' || name === 'w:trPr')
      .map((one) => copyOf(xml, one))
    const made = cells.map(({ seen: { cell, reach }, text }) =>
      text === null
        ? cellLike(xml, detailOf(cell), w, '', true)
        : cellLike(xml, detailOf(reach.origin), w, text, false),
    )
    const tag = openTag(xml, like, (name, was) => (name.startsWith('xmlns') ? was : null))
    return `${tag}${looks.join('')}${made.join('')}${closeTag(xml, like)}`
  },
}
