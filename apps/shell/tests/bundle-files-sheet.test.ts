/**
 * Excel workbooks read as cells and changed in place: shared, inline and rich text, dates
 * and times that are numbers, header lines, comments, drawings and charts. What a formula
 * says and what names a sheet or a table column is only shown.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { editSheet, readSheet } from '../src/main/projects/bundle/files/sheet'
import type { TextUnit, TypedEdit } from '../src/main/projects/bundle/files/types'
import { changeValue, editsOf, expectSameTags, placesOf, textOfFile } from './helpers/bundle-edits'
import { changedParts, partOf } from './helpers/bundle-files'
import {
  chartPart,
  diagramData,
  diagramDrawing,
  drawn,
  officeFile,
  XML,
  xmlns,
  type Rel,
} from './helpers/bundle-office'

const sheet = { read: readSheet, edit: editSheet }
const WAS = '3월 13일'
const NOW = '3월 21일'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

/** the styles a cell can have here: general, short date, `yyyy"년" m"월" d"일"`, h:mm, both, text, a price */
const STYLES = `${XML}<styleSheet xmlns="${MAIN}"><numFmts count="2"><numFmt numFmtId="176" formatCode="yyyy&quot;년&quot;\\ m&quot;월&quot;\\ d&quot;일&quot;"/><numFmt numFmtId="177" formatCode="#,##0&quot;원&quot;;[Red]\\-#,##0"/></numFmts><cellStyleXfs count="1"><xf numFmtId="0"/></cellStyleXfs><cellXfs count="7"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="176"/><xf numFmtId="20"/><xf numFmtId="22"/><xf numFmtId="49"/><xf numFmtId="177"/></cellXfs></styleSheet>`
const DATE = 1
const LONG_DATE = 2
const TIME = 3
const BOTH = 4
const PRICE = 6

const row = (n: number, ...cells: string[]) => `<row r="${n}">${cells.join('')}</row>`
const shared = (ref: string, index: number) => `<c r="${ref}" t="s"><v>${index}</v></c>`
const number = (ref: string, value: number | string, style?: number) =>
  `<c r="${ref}"${style === undefined ? '' : ` s="${style}"`}><v>${value}</v></c>`
const formula = (ref: string, text: string, value = '0', type = '') =>
  `<c r="${ref}"${type}><f>${text}</f><v>${value}</v></c>`

interface Book {
  /** what is in each sheet: rows, and what comes after `sheetData` */
  sheets: Record<string, [rows: string, after?: string]>
  strings?: string[]
  /** elements of the workbook after its sheets */
  after?: string
  properties?: string
  parts?: Record<string, string>
  rels?: Record<string, Rel[]>
  styles?: string
  counts?: string
}

function book({
  sheets,
  strings = [],
  after = '',
  properties = '',
  parts = {},
  rels = {},
  styles = STYLES,
  counts,
}: Book) {
  const names = Object.keys(sheets)
  const file = (n: number) => `worksheets/sheet${n + 1}.xml`
  const uses = names.reduce((sum, name) => sum + (sheets[name]![0].match(/t="s"/g)?.length ?? 0), 0)
  return officeFile(
    {
      'xl/workbook.xml': `${XML}<workbook xmlns="${MAIN}" xmlns:r="${REL}">${properties}<sheets>${names
        .map((name, n) => `<sheet name="${name}" sheetId="${n + 1}" r:id="rId${n + 1}"/>`)
        .join('')}</sheets>${after}</workbook>`,
      ...Object.fromEntries(
        names.map((name, n) => [
          `xl/${file(n)}`,
          `${XML}<worksheet xmlns="${MAIN}" xmlns:r="${REL}"><sheetData>${sheets[name]![0]}</sheetData>${sheets[name]![1] ?? ''}</worksheet>`,
        ]),
      ),
      ...(strings.length > 0 && {
        'xl/sharedStrings.xml': `${XML}<sst xmlns="${MAIN}"${counts ?? ` count="${uses}" uniqueCount="${strings.length}"`}>${strings.join('')}</sst>`,
      }),
      'xl/styles.xml': styles,
      ...parts,
    },
    {
      'xl/workbook.xml': [
        ...names.map((_name, n): Rel => [`rId${n + 1}`, 'worksheet', file(n)]),
        ...(strings.length > 0 ? [['rIdS', 'sharedStrings', 'sharedStrings.xml'] as Rel] : []),
        ['rIdT', 'styles', 'styles.xml'],
      ],
      ...rels,
    },
  )
}

const si = (text: string) => `<si><t>${text}</t></si>`
const read = (bytes: Uint8Array) => textOfFile(sheet, bytes)
const at = (bytes: Uint8Array, cell: string, name = '집계') =>
  read(bytes).units.find(({ where }) => where.sheet === name && where.cell === cell)!
const typed = (bytes: Uint8Array, unit: TextUnit, edit: Omit<TypedEdit, 'unitId'>) =>
  editSheet(bytes, [], [{ unitId: unit.id, ...edit }])

const drawing = (...shapes: string[]) =>
  `${XML}<xdr:wsDr${xmlns('xdr', 'a', 'r', 'mc')}>${shapes
    .map((shape) => `<xdr:twoCellAnchor>${shape}<xdr:clientData/></xdr:twoCellAnchor>`)
    .join('')}</xdr:wsDr>`
const box = (paragraph: string, link = '') =>
  `<xdr:sp macro="" textlink="${link}"><xdr:nvSpPr/><xdr:txBody><a:bodyPr/>${paragraph}</xdr:txBody></xdr:sp>`

const everywhere = () =>
  book({
    sheets: {
      집계: [
        row(1, shared('A1', 0), shared('B1', 1), number('C1', 46459, LONG_DATE)) +
          row(2, `<c r="A2" t="inlineStr"><is><t>칸 안 ${WAS}</t></is></c>`, shared('B2', 2)) +
          row(
            3,
            shared('A3', 1),
            formula('B3', `"기준일 "&amp;"${WAS}"`, `기준일 ${WAS}`, ' t="str"'),
          ) +
          row(
            4,
            `<c r="A4" t="str"><v>식 없는 글 ${WAS}</v></c>`,
            formula('B4', 'SUM(C1:C2)', '1'),
          ),
        `<dataValidations count="1"><dataValidation type="list" sqref="D2:D9" prompt="${WAS}에서 고르기"><formula1>"${WAS},3월 14일"</formula1></dataValidation></dataValidations>` +
          `<headerFooter><oddHeader>&amp;C&amp;"맑은 고딕,굵게"&amp;14머리말 3월 &amp;B13일&amp;R&amp;P쪽 &amp;D</oddHeader><evenFooter>왼쪽 아닌 가운데 R&amp;&amp;D ${WAS}</evenFooter></headerFooter>` +
          '<drawing r:id="rD"/>',
      ],
      [WAS]: [row(1, formula('A1', `'${WAS}'!B1`, '7'))],
    },
    strings: [
      si('행사일'),
      si(`대관 ${WAS}`),
      '<si><r><rPr><b/></rPr><t xml:space="preserve">3월 </t></r><r><t>13</t></r><r><rPr><b/></rPr><t xml:space="preserve">일 행사 </t></r></si>',
    ],
    after: `<definedNames><definedName name="기준_${WAS.replace(' ', '')}">'${WAS}'!$B$1</definedName><definedName name="안내">"${WAS}"</definedName></definedNames>`,
    parts: {
      'xl/comments1.xml': `${XML}<comments xmlns="${MAIN}"><authors><author>${WAS}</author></authors><commentList><comment ref="A1" authorId="0"><text><r><rPr><b/></rPr><t>가:</t></r><r><t xml:space="preserve">\n메모 ${WAS}</t></r></text></comment></commentList></comments>`,
      'xl/drawings/drawing1.xml': drawing(box(drawn('글상자 ', '3', '월 ', '13', '일'))),
      'xl/charts/chart1.xml': chartPart({
        title: [`${WAS} 예산`],
        name: ['집계!$B$1', `대관 ${WAS}`],
        headings: [`(집계!$A$1,집계!$A$3)`, '행사일', `대관 ${WAS}`],
        numbers: ['집계!$C$1:$C$2', 'yyyy-mm-dd', '46459', '5'],
      }),
      'xl/diagrams/data1.xml': diagramData('rShapes', `도식 ${WAS}`),
      'xl/diagrams/drawing1.xml': diagramDrawing(`도식 ${WAS}`),
      'xl/calcChain.xml': `${XML}<calcChain xmlns="${MAIN}"><c r="B3" i="1"/></calcChain>`,
    },
    rels: {
      'xl/worksheets/sheet1.xml': [
        ['rC', 'comments', '../comments1.xml'],
        ['rD', 'drawing', '../drawings/drawing1.xml'],
      ],
      'xl/drawings/drawing1.xml': [
        ['r1', 'chart', '../charts/chart1.xml'],
        ['rData', 'diagramData', '../diagrams/data1.xml'],
        ['rShapes', 'diagramDrawing', '../diagrams/drawing1.xml'],
      ],
    },
  })

const EDITABLE = [
  `cell 집계 B1: 대관 ${WAS}`,
  `cell 집계 A2: 칸 안 ${WAS}`,
  `cell 집계 B2: ${WAS} 행사 `,
  `cell 집계 A3: 대관 ${WAS}`,
  `cell 집계 A4: 식 없는 글 ${WAS}`,
  `sheet-header 집계: 머리말 ${WAS}`,
  `sheet-header 집계: 왼쪽 아닌 가운데 R&D ${WAS}`,
  `comment 집계 A1: 가:\n메모 ${WAS}`,
  `textbox 집계: 글상자 ${WAS}`,
  `chart 집계: ${WAS} 예산`,
  `textbox 집계: 도식 ${WAS}`,
]
const SHOWN = [
  `sheet-name ${WAS}: ${WAS} [sheet-name]`,
  `formula 집계 B3: ="기준일 "&"${WAS}" [formula]`,
  `formula 집계 D2: "${WAS},3월 14일" [formula]`,
  `field 집계 D2: ${WAS}에서 고르기 [field]`,
  `formula: 안내 = "${WAS}" [formula]`,
]

describe('a value anywhere in a workbook', () => {
  it('is found once in each place, with its sheet and cell', () => {
    const file = read(everywhere())
    expect(placesOf(file, WAS).sort()).toEqual([...EDITABLE, ...SHOWN].sort())
    expect(file.tracked).toBe(false)
    expect(placesOf(file, '2027-03-13')).toEqual(['cell 집계 C1: 2027-03-13'])
  })

  it('is changed in every place that can change, and in what the chart remembers of the cells', () => {
    const before = everywhere()
    const after = changeValue(sheet, before, WAS, NOW)
    expect(placesOf(read(after), NOW).sort()).toEqual(
      EDITABLE.map((place) => place.replace(WAS, NOW)).sort(),
    )
    expect(placesOf(read(after), WAS).sort()).toEqual([...SHOWN].sort())
    const changed = changedParts(before, after)
    expect(changed).toEqual([
      'xl/workbook.xml',
      'xl/worksheets/sheet1.xml',
      'xl/sharedStrings.xml',
      'xl/comments1.xml',
      'xl/drawings/drawing1.xml',
      'xl/charts/chart1.xml',
      'xl/diagrams/data1.xml',
      'xl/diagrams/drawing1.xml',
    ])
    expectSameTags(before, after, changed.slice(1))
    const chart = partOf(after, 'xl/charts/chart1.xml')
    expect(chart.split(`<c:v>대관 ${NOW}</c:v>`)).toHaveLength(3)
    expect(partOf(after, 'xl/worksheets/sheet1.xml')).toContain(
      `<oddHeader>&amp;C&amp;"맑은 고딕,굵게"&amp;14머리말 3월 &amp;B21일&amp;R&amp;P쪽 &amp;D</oddHeader>`,
    )
  })

  it('has the first text left of a cell beside it', () => {
    const labels = Object.fromEntries(
      read(everywhere()).units.map(({ where, rowLabel }) => [where.cell, rowLabel]),
    )
    expect(labels.B1).toBe('행사일')
    expect(labels.B2).toBe(`칸 안 ${WAS}`)
    expect(at(everywhere(), 'C1').rowLabel).toBe('행사일')
    expect(at(everywhere(), 'A2').rowLabel).toBeUndefined()
  })
})

describe('one text shared by several cells', () => {
  const three = (counts?: string) =>
    book({
      sheets: {
        집계: [row(1, shared('A1', 0), shared('B1', 1)) + row(2, shared('A2', 0)), ''],
        둘째: [row(1, shared('A1', 0))],
      },
      strings: [
        `<si><r><t>${WAS}</t></r><r><rPr><i/></rPr><t xml:space="preserve"> 대관</t></r></si>`,
        si('다른 글'),
      ],
      counts,
    })

  it('is a place in each of them, and changes only in the ones picked', () => {
    const before = three()
    const { units } = read(before)
    expect(placesOf(read(before), WAS)).toEqual([
      `cell 집계 A1: ${WAS} 대관`,
      `cell 집계 A2: ${WAS} 대관`,
      `cell 둘째 A1: ${WAS} 대관`,
    ])
    const picked = units.filter(({ where }) => where.cell === 'A1')
    const after = editSheet(before, editsOf(picked, WAS, NOW), [])
    expect(placesOf(read(after), '대관')).toEqual([
      `cell 집계 A1: ${NOW} 대관`,
      `cell 집계 A2: ${WAS} 대관`,
      `cell 둘째 A1: ${NOW} 대관`,
    ])
    const strings = partOf(after, 'xl/sharedStrings.xml')
    expect(strings).toContain('count="4" uniqueCount="3"')
    expect(strings).toContain(
      `<si><t>다른 글</t></si><si><r><t>${NOW}</t></r><r><rPr><i/></rPr><t xml:space="preserve"> 대관</t></r></si></sst>`,
    )
    expect(partOf(after, 'xl/worksheets/sheet1.xml')).toContain(
      row(1, shared('A1', 2), shared('B1', 1)) + row(2, shared('A2', 0)),
    )
    expect(partOf(after, 'xl/worksheets/sheet2.xml')).toContain(shared('A1', 2))
    expectSameTags(before, after, ['xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml'])
  })

  it('changes in place when all of them are picked', () => {
    const before = three()
    const after = changeValue(sheet, before, WAS, NOW)
    expect(changedParts(before, after)).toEqual(['xl/sharedStrings.xml'])
    expectSameTags(before, after, ['xl/sharedStrings.xml'])
  })

  it('can become different texts in different cells', () => {
    const before = three()
    const [one, two, other] = read(before).units.filter(({ text }) => text.includes(WAS))
    const after = editSheet(
      before,
      [...editsOf([one!, other!], WAS, NOW), ...editsOf([two!], WAS, '4월 1일')],
      [],
    )
    expect(placesOf(read(after), '대관')).toEqual([
      `cell 집계 A1: ${NOW} 대관`,
      `cell 집계 A2: 4월 1일 대관`,
      `cell 둘째 A1: ${NOW} 대관`,
    ])
    // the old text is in the file no more
    expect(partOf(after, 'xl/sharedStrings.xml')).not.toContain(WAS)
    expect(partOf(after, 'xl/sharedStrings.xml')).toContain('count="4" uniqueCount="3"')
  })

  it('copes with a list that does not say how long it is', () => {
    const before = three(' ')
    const [one] = read(before).units.filter(({ text }) => text.includes(WAS))
    const after = editSheet(before, editsOf([one!], WAS, NOW), [])
    expect(partOf(after, 'xl/sharedStrings.xml')).toContain(`<sst xmlns="${MAIN}" >`)
    expect(at(after, 'A1').text).toBe(`${NOW} 대관`)
  })

  it('loses the reading written over it, which would be the old one', () => {
    const file = book({
      sheets: { 집계: [row(1, shared('A1', 0), shared('B1', 0))] },
      strings: [
        `<si><t>会場 ${WAS}</t><rPh sb="0" eb="2"><t>かいじょう</t></rPh><phoneticPr fontId="1"/></si>`,
      ],
    })
    expect(read(file).units.map(({ text }) => text)).toContain(`会場 ${WAS}`)
    const [one] = read(file).units.filter(({ text }) => text.includes(WAS))
    expect(
      partOf(editSheet(file, editsOf([one!], WAS, NOW), []), 'xl/sharedStrings.xml'),
    ).toContain(`<phoneticPr fontId="1"/></si><si><t>会場 ${NOW}</t></si></sst>`)
    expect(partOf(changeValue(sheet, file, WAS, NOW), 'xl/sharedStrings.xml')).toContain(
      `><si><t>会場 ${NOW}</t></si></sst>`,
    )
  })
})

describe('dates, times and numbers of a sheet', () => {
  const dates = (properties = '', shift = 0) =>
    book({
      sheets: {
        집계: [
          row(
            1,
            shared('A1', 0),
            number('B1', 46459 - shift, DATE),
            number('C1', 46459 - shift, LONG_DATE),
          ) +
            row(
              2,
              number('B2', '0.58333333333333337', TIME),
              number('C2', `${46459 - shift}.583333333336`, BOTH),
            ) +
            row(
              3,
              number('B3', 46459),
              number('C3', 1250000),
              number('D3', 1250000, PRICE),
              number('E3', '-1.5'),
            ) +
            row(
              4,
              `<c r="B4" t="d" s="1"><v>2027-03-13T00:00:00</v></c>`,
              formula('C4', 'DATE(2027,3,13)', '46459'),
              '<c r="D4" t="b"><v>1</v></c><c r="E4" t="e"><v>#N/A</v></c><c r="F4"/>',
            ),
        ],
      },
      strings: [si('행사일')],
      properties,
    })

  it('read as what they show, with their value', () => {
    const file = dates()
    const cells = read(file).units.map(({ where, text, typed: value }) => [where.cell, text, value])
    expect(cells).toEqual([
      [undefined, '집계', undefined],
      ['A1', '행사일', undefined],
      ['B1', '2027-03-13', { kind: 'date', value: '2027-03-13' }],
      ['C1', '2027-03-13', { kind: 'date', value: '2027-03-13' }],
      ['B2', '14:00', { kind: 'time', value: '14:00' }],
      ['C2', '2027-03-13 14:00', { kind: 'datetime', value: '2027-03-13 14:00' }],
      ['B3', '46459', { kind: 'number', value: 46459 }],
      ['C3', '1250000', { kind: 'number', value: 1250000 }],
      ['D3', '1250000', { kind: 'number', value: 1250000 }],
      ['E3', '-1.5', { kind: 'number', value: -1.5 }],
      ['B4', '2027-03-13', { kind: 'date', value: '2027-03-13' }],
      ['C4', '=DATE(2027-03-13)', undefined],
    ])
    expect(at(file, 'C4')).toMatchObject({ editable: false, manual: 'formula' })
    expect(at(file, 'B1')).toMatchObject({ editable: true, rowLabel: '행사일' })
  })

  it('take a new date, time or number and keep the rest of their value', () => {
    const file = dates()
    const cellOf = (bytes: Uint8Array, ref: string) =>
      new RegExp(`<c r="${ref}"[^>]*><v>([^<]*)</v>`).exec(
        partOf(bytes, 'xl/worksheets/sheet1.xml'),
      )![1]
    const set = (ref: string, edit: Omit<TypedEdit, 'unitId'>) => {
      const after = typed(file, at(file, ref), edit)
      expectSameTags(file, after, ['xl/worksheets/sheet1.xml'])
      expect(changedParts(file, after)).toEqual(['xl/workbook.xml', 'xl/worksheets/sheet1.xml'])
      return [cellOf(after, ref), at(after, ref).text]
    }
    expect(set('B1', { date: '2027-03-21' })).toEqual(['46467', '2027-03-21'])
    expect(set('B2', { time: '13:30' })).toEqual(['0.5625', '13:30'])
    expect(set('C2', { date: '2027-03-21' })[1]).toBe('2027-03-21 14:00')
    expect(set('C2', { time: '13:30' })).toEqual(['46459.5625', '2027-03-13 13:30'])
    expect(set('C2', { date: '2027-03-21', time: '09:05' })[1]).toBe('2027-03-21 09:05')
    expect(set('C3', { number: 1180000 })).toEqual(['1180000', '1180000'])
    expect(set('B4', { date: '2027-03-21' })).toEqual(['2027-03-21T00:00:00', '2027-03-21'])
  })

  it('count from 1904 when the workbook does', () => {
    const file = dates('<workbookPr date1904="1"/>', 1462)
    expect(at(file, 'B1').text).toBe('2027-03-13')
    expect(at(file, 'C2').text).toBe('2027-03-13 14:00')
    const after = typed(file, at(file, 'B1'), { date: '2027-03-21' })
    expect(at(after, 'B1').text).toBe('2027-03-21')
    expect(partOf(after, 'xl/worksheets/sheet1.xml')).toContain(number('B1', 46467 - 1462, DATE))
  })

  it('refuse what they are not', () => {
    const file = dates()
    const on = (ref: string, edit: Omit<TypedEdit, 'unitId'>) => () =>
      typed(file, at(file, ref), edit)
    expect(on('B1', { number: 3 })).toThrow()
    expect(on('B1', { time: '10:00' })).toThrow()
    expect(on('B2', { date: '2027-03-21' })).toThrow()
    expect(on('C3', { date: '2027-03-21' })).toThrow()
    expect(on('C3', { number: Number.NaN })).toThrow()
    expect(on('B1', { date: '2027-02-30' })).toThrow()
    expect(on('B2', { time: '24:00' })).toThrow()
    expect(on('A1', { date: '2027-03-21' })).toThrow()
    expect(on('B1', {})).toThrow()
    expect(on('C4', { date: '2027-03-21' })).toThrow()
    const b1 = at(file, 'B1')
    expect(() => editSheet(file, editsOf([b1], '2027-03-13', '2027-03-21'), [])).toThrow()
    expect(() =>
      editSheet(
        file,
        [],
        [
          { unitId: b1.id, date: '2027-03-21' },
          { unitId: b1.id, date: '2027-03-22' },
        ],
      ),
    ).toThrow()
  })

  it('change in the chart that shows them too', () => {
    const file = everywhere()
    const after = typed(file, at(file, 'C1'), { date: '2027-03-21' })
    expect(partOf(after, 'xl/charts/chart1.xml')).toContain('<c:pt idx="0"><c:v>46467</c:v></c:pt>')
    expect(changedParts(file, after)).toEqual([
      'xl/workbook.xml',
      'xl/worksheets/sheet1.xml',
      'xl/charts/chart1.xml',
    ])
  })
})

describe('the number formats that show a date or a time', () => {
  const kindOf = (format: string | number, value = 46459.75) => {
    const own = typeof format === 'string'
    const code = own ? format.replaceAll('&', '&amp;').replaceAll('"', '&quot;') : ''
    const styles = `${XML}<styleSheet xmlns="${MAIN}">${own ? `<numFmts><numFmt numFmtId="200" formatCode="${code}"/></numFmts>` : ''}<cellXfs><xf numFmtId="${own ? 200 : format}"/></cellXfs></styleSheet>`
    const file = book({ sheets: { 집계: [row(1, number('A1', value, 0))] }, styles })
    return at(file, 'A1').typed!.kind
  }

  it('are told from the ones that show a number', () => {
    for (const format of [14, 15, 16, 17, 27, 31, 36, 50, 57, 58])
      expect(kindOf(format), `${format}`).toBe('date')
    for (const format of [18, 19, 20, 21, 32, 33]) expect(kindOf(format), `${format}`).toBe('time')
    expect(kindOf(22)).toBe('datetime')
    for (const format of [0, 1, 2, 3, 4, 9, 10, 11, 12, 13, 37, 40, 44, 45, 46, 47, 48, 49]) {
      expect(kindOf(format), `${format}`).toBe('number')
    }
    // these two are a date in Korean and Japanese and a time in Chinese
    expect(kindOf(34)).toBe('date')
    expect(kindOf(34, 0.75)).toBe('time')
  })

  it('are read from their codes', () => {
    const kinds: Record<string, string[]> = {
      date: [
        'yyyy-mm-dd',
        'm/d/yyyy',
        'yyyy"년" m"월" d"일"',
        'yyyy\\. m\\. d\\.;@',
        'mmm-yy',
        '[$-412]yyyy"년" m"월" d"일" dddd;@',
        'm"월" d"일"(aaa)',
        '[$-411]ge.m.d',
        'mmmm',
        'dd"."mm"."yyyy',
        '[$-F800]dddd\\,\\ mmmm\\ dd\\,\\ yyyy',
      ],
      time: [
        'h:mm',
        'hh:mm:ss',
        '[$-412]AM/PM h:mm',
        'h"시" mm"분"',
        '[$-ko-KR]AM/PM h:mm;@',
        'h AM/PM',
      ],
      datetime: [
        'yyyy-mm-dd h:mm',
        'm/d/yy h:mm AM/PM',
        'yyyy"년" m"월" d"일" h"시" mm"분"',
        'd mmm hh:mm:ss',
      ],
      number: [
        'General',
        '0.00',
        '#,##0"원"',
        '#,##0"원 (3월 기준 day)"',
        '[Red]#,##0',
        '0.00E+00',
        '[h]:mm',
        '[mm]:ss',
        'mm:ss',
        '@',
        '_-* #,##0_-;-* #,##0_-;_-* "-"_-;_-@_-',
        '\\d\\a\\y 0',
        '"yyyy"0',
      ],
    }
    for (const [kind, codes] of Object.entries(kinds)) {
      for (const code of codes) expect(kindOf(code), code).toBe(kind)
    }
  })

  it('do not make a date of a number that is none', () => {
    expect(kindOf(14, -3)).toBe('number')
    expect(kindOf(14, 0)).toBe('number')
    expect(kindOf(14, 60)).toBe('number')
    expect(kindOf(14, 3_000_000)).toBe('number')
    expect(kindOf(22, 0.5)).toBe('time')
  })
})

describe('what a workbook works out', () => {
  const calculated = (after: string, formulas = true, prefix = '') => {
    const file = book({
      sheets: { 집계: [row(1, shared('A1', 0), formulas ? formula('B1', 'A1') : number('B1', 1))] },
      strings: [si(WAS)],
      after,
    })
    void prefix
    const changed = changeValue(sheet, file, WAS, NOW)
    return /<sheets>.*<\/sheets>(.*)<\/workbook>/.exec(partOf(changed, 'xl/workbook.xml'))![1]
  }

  it('is worked out anew when the file is opened', () => {
    expect(calculated('<calcPr calcId="191029"/>')).toBe(
      '<calcPr calcId="191029" fullCalcOnLoad="1"/>',
    )
    expect(calculated('<calcPr calcId="1" fullCalcOnLoad="0"/>')).toBe(
      '<calcPr calcId="1" fullCalcOnLoad="1"/>',
    )
    expect(calculated('<calcPr fullCalcOnLoad="true"/>')).toBe('<calcPr fullCalcOnLoad="true"/>')
    expect(calculated('<calcPr calcId="1"></calcPr>')).toBe(
      '<calcPr calcId="1" fullCalcOnLoad="1"></calcPr>',
    )
    expect(calculated('')).toBe('<calcPr fullCalcOnLoad="1"/>')
    // the order of what follows the sheets is fixed
    expect(calculated('<definedNames/><pivotCaches/>')).toBe(
      '<definedNames/><calcPr fullCalcOnLoad="1"/><pivotCaches/>',
    )
  })

  it('leaves a workbook without formulas alone', () => {
    expect(calculated('<calcPr calcId="1"/>', false)).toBe('<calcPr calcId="1"/>')
    expect(calculated('', false)).toBe('')
  })

  it('shows the words of a formula, and not the names of sheets and columns in it', () => {
    const texts = (text: string) =>
      read(book({ sheets: { 집계: [row(1, formula('A1', text))] } }))
        .units.filter(({ where }) => where.area === 'formula')
        .map((unit) => unit.text)
    expect(texts(`IF(A1="${WAS}",1,0)`)).toEqual([`=IF(A1="${WAS}",1,0)`])
    expect(texts(`'${WAS}'!B6&amp;표1[${WAS}]&amp;"끝"`)).toEqual(['=B6&표1[]&"끝"'])
    expect(texts(`'${WAS}'!B6+1`)).toEqual([])
    expect(texts('A1&amp;" "')).toEqual([])
    expect(texts('"큰 ""따옴표"" 안"')).toEqual(['="큰 ""따옴표"" 안"'])
    expect(texts('MYDATE(2027,3,13)+TIME(14, 0, 0)')).toEqual(['=MYDATE(2027,3,13)+TIME(14:00)'])
    expect(texts('DATE(A1,3,13)')).toEqual([])
    expect(texts('DATE(2027,13,40)')).toEqual([])
  })
})

describe('the heading of a table', () => {
  it('is only shown: the table names its columns by the same words', () => {
    const file = book({
      sheets: {
        집계: [
          row(1, shared('A1', 0), shared('B1', 1)) + row(2, shared('A2', 1)),
          '<tableParts count="1"><tablePart r:id="rT"/></tableParts>',
        ],
      },
      strings: [si('항목'), si(WAS)],
      parts: {
        'xl/tables/table1.xml': `${XML}<table xmlns="${MAIN}" id="1" name="표1" ref="A1:B3"><tableColumns count="2"><tableColumn id="1" name="항목"/><tableColumn id="2" name="${WAS}"/></tableColumns></table>`,
      },
      rels: { 'xl/worksheets/sheet1.xml': [['rT', 'table', '../tables/table1.xml']] },
    })
    expect(placesOf(read(file), WAS)).toEqual([
      `cell 집계 B1: ${WAS} [field]`,
      `cell 집계 A2: ${WAS}`,
    ])
    // the text it shares with a cell that changes stays as it is
    const after = changeValue(sheet, file, WAS, NOW)
    expect(placesOf(read(after), '일')).toEqual([
      `cell 집계 B1: ${WAS} [field]`,
      `cell 집계 A2: ${NOW}`,
    ])
  })
})

describe('comments with replies', () => {
  const THREADS = 'http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments'
  const file = (mentions = '') =>
    book({
      sheets: { 집계: [row(1, number('A1', 1))] },
      parts: {
        'xl/threadedComments/threadedComment1.xml': `${XML}<ThreadedComments xmlns="${THREADS}"><threadedComment ref="A1" id="{1}"><text>@가 확인 ${WAS} 맞나요?</text>${mentions}</threadedComment><threadedComment ref="A1" id="{2}" parentId="{1}"><text>네, ${WAS} &amp; 오후</text></threadedComment></ThreadedComments>`,
        'xl/comments1.xml': `${XML}<comments xmlns="${MAIN}"><authors><author>tc={1}</author></authors><commentList><comment ref="A1" authorId="0"><text><t xml:space="preserve">[Threaded comment]\n\nComment:\n    @가 확인 ${WAS} 맞나요?\nReply:\n    네, ${WAS} &amp; 오후</t></text></comment></commentList></comments>`,
      },
      rels: {
        'xl/worksheets/sheet1.xml': [
          ['rC', 'comments', '../comments1.xml'],
          ['rT', 'threadedComment', '../threadedComments/threadedComment1.xml'],
        ],
      },
    })

  it('are read once each, and change in the copy for older programs too', () => {
    const before = file()
    expect(placesOf(read(before), WAS)).toEqual([
      `comment 집계 A1: @가 확인 ${WAS} 맞나요?`,
      `comment 집계 A1: 네, ${WAS} & 오후`,
    ])
    const after = changeValue(sheet, before, WAS, NOW)
    expect(partOf(after, 'xl/comments1.xml')).toContain(
      `    @가 확인 ${NOW} 맞나요?\nReply:\n    네, ${NOW} &amp; 오후</t>`,
    )
    expect(changedParts(before, after)).toHaveLength(2)
  })

  it('keep the part a mention counts its place in', () => {
    const before = file(
      '<mentions><mention mentionpersonId="{3}" startIndex="0" length="2"/></mentions>',
    )
    expect(
      read(before)
        .units.filter(({ where }) => where.area === 'comment')
        .map(({ text, manual }) => [text, manual]),
    ).toEqual([
      ['@가', 'field'],
      [` 확인 ${WAS} 맞나요?`, undefined],
      [`네, ${WAS} & 오후`, undefined],
    ])
    expect(partOf(changeValue(sheet, before, WAS, NOW), 'xl/comments1.xml')).not.toContain(WAS)
  })
})

describe('text a drawing takes from a cell', () => {
  it('changes with the cell', () => {
    const linked = '<a:p><a:fld id="{1}" type="TxLink"><a:t>대관 3월 13일</a:t></a:fld></a:p>'
    const file = book({
      sheets: { 집계: [row(1, shared('A1', 0)), '<drawing r:id="rD"/>'] },
      strings: [si(`대관 ${WAS}`)],
      parts: { 'xl/drawings/drawing1.xml': drawing(box(linked, '집계!$A$1')) },
      rels: { 'xl/worksheets/sheet1.xml': [['rD', 'drawing', '../drawings/drawing1.xml']] },
    })
    expect(placesOf(read(file), WAS)).toEqual([`cell 집계 A1: 대관 ${WAS}`])
    const after = changeValue(sheet, file, WAS, NOW)
    expect(partOf(after, 'xl/drawings/drawing1.xml')).toContain(`<a:t>대관 ${NOW}</a:t>`)
  })

  it('is only shown when the cell is in another file', () => {
    const file = book({
      sheets: { 집계: [row(1, number('A1', 1)), '<drawing r:id="rD"/>'] },
      parts: {
        'xl/drawings/drawing1.xml': drawing(),
        'xl/charts/chart1.xml': chartPart({
          title: ['제목'],
          name: ["'[1]다른 파일'!$B$1", WAS],
          headings: ['집계!$A$1', '지난 글 3월 13일'],
          numbers: ['집계!$B$1', 'General', '1'],
        }),
      },
      rels: {
        'xl/worksheets/sheet1.xml': [['rD', 'drawing', '../drawings/drawing1.xml']],
        'xl/drawings/drawing1.xml': [['r1', 'chart', '../charts/chart1.xml']],
      },
    })
    // what is out of step with its cell comes from there again when the file is opened
    expect(placesOf(read(file), WAS)).toEqual([`chart 집계: ${WAS} [chart-data]`])
  })
})

describe('the ways a workbook can be written', () => {
  it('without cell addresses, with a prefix, and with characters XML cannot hold', () => {
    const file = officeFile(
      {
        'xl/workbook.xml': `<x:workbook xmlns:x="${MAIN}" xmlns:r="${REL}"><x:sheets><x:sheet name="집계" sheetId="1" r:id="r1"/></x:sheets></x:workbook>`,
        'xl/worksheets/sheet1.xml': `<x:worksheet xmlns:x="${MAIN}"><x:sheetData><x:row><x:c t="s"><x:v>0</x:v></x:c><x:c t="inlineStr"><x:is><x:t>가_x000D_\n나 ${WAS}</x:t></x:is></x:c></x:row><x:row r="5"><x:c><x:v>7</x:v></x:c><x:c r="D5" t="s"><x:v>0</x:v></x:c><x:c t="s"><x:v>9</x:v></x:c><x:c><x:f>A1</x:f></x:c></x:row></x:sheetData></x:worksheet>`,
        'xl/sharedStrings.xml': `<x:sst xmlns:x="${MAIN}"><x:si><x:t> 떨어져 나가는 빈칸 </x:t></x:si></x:sst>`,
      },
      {
        'xl/workbook.xml': [
          ['r1', 'worksheet', 'worksheets/sheet1.xml'],
          ['r2', 'sharedStrings', 'sharedStrings.xml'],
        ],
      },
    )
    expect(read(file).units.map(({ where, text }) => [where.cell, text])).toEqual([
      [undefined, '집계'],
      ['A1', '떨어져 나가는 빈칸'],
      ['B1', `가\r\n나 ${WAS}`],
      ['A5', '7'],
      ['D5', '떨어져 나가는 빈칸'],
    ])
    const after = changeValue(sheet, file, WAS, NOW)
    expect(partOf(after, 'xl/worksheets/sheet1.xml')).toContain(`가_x000D_\n나 ${NOW}`)
    expect(partOf(after, 'xl/workbook.xml')).toContain('</x:sheets><x:calcPr fullCalcOnLoad="1"/>')
  })

  it('with a number right after a font size, which would grow into it', () => {
    const file = book({
      sheets: {
        집계: [
          row(1, number('A1', 1)),
          '<headerFooter><oddHeader>&amp;L&amp;14시민회관&amp;KFF0000 앞</oddHeader></headerFooter>',
        ],
      },
    })
    const after = changeValue(sheet, file, '시민회관', '3층 회의실')
    expect(partOf(after, 'xl/worksheets/sheet1.xml')).toContain(
      '<oddHeader>&amp;L&amp;14 3층 회의실&amp;KFF0000 앞</oddHeader>',
    )
  })
})

describe('a workbook that is not to be read', () => {
  const refused = (bytes: Uint8Array) => {
    const result = readSheet(bytes)
    return 'refused' in result ? result.refused : null
  }

  it('is refused with the reason, never an exception', () => {
    const crypto = join(
      __dirname,
      '../../mobile/src-tauri/src/sheets/engine-lib/tests/fixtures/crypto',
    )
    expect(refused(readFileSync(join(crypto, 'example_password.xlsx')))).toBe('password')
    expect(refused(readFileSync(join(crypto, 'small.pc-standard.xlsx')))).toBe('password')
    expect(refused(readFileSync(join(crypto, 'example_password.plain.xlsx')))).toBeNull()
    expect(refused(readFileSync(join(crypto, 'plain.xls')))).toBe('unsupported')
    const whole = everywhere()
    for (let end = 0; end < whole.length; end += 211) {
      expect(() => readSheet(whole.subarray(0, end))).not.toThrow()
      const broken = whole.slice()
      broken[end] = broken[end]! ^ 0x55
      expect(() => readSheet(broken)).not.toThrow()
    }
  })
})
