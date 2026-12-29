/**
 * Word files read as paragraphs and changed in place: a value planted wherever Word keeps
 * text is found, changed without touching a tag, and what cannot change is said to be so.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseDocx } from '@genoffice/docx-engine'
import { describe, expect, it } from 'vitest'
import { editWord, readWord } from '../src/main/projects/bundle/files/word'
import { changeValue, editsOf, expectSameTags, placesOf, textOfFile } from './helpers/bundle-edits'
import { changedParts, packZip, partOf } from './helpers/bundle-files'
import {
  chartPart,
  diagramData,
  diagramDrawing,
  officeFile,
  para,
  run,
  textPara,
  wordPart,
  type Rel,
} from './helpers/bundle-office'

const word = { read: readWord, edit: editWord }
const WAS = '3월 13일'
const NOW = '3월 21일'

const cell = (...inside: string[]) => `<w:tc><w:tcPr/>${inside.join('')}</w:tc>`
const row = (...cells: string[]) => `<w:tr>${cells.join('')}</w:tr>`
const table = (...rows: string[]) => `<w:tbl><w:tblPr/>${rows.join('')}</w:tbl>`

const mark = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
const code = (text: string) => `<w:r><w:instrText xml:space="preserve">${text}</w:instrText></w:r>`
const field = (instruction: string, ...result: string[]) =>
  mark('begin') + code(instruction) + mark('separate') + result.join('') + mark('end')

const boxed = (text: string) => `<w:txbxContent>${textPara(text)}</w:txbxContent>`
const textBox = (text: string, older = text) =>
  `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wps:wsp><wps:txbx>${boxed(text)}</wps:txbx></wps:wsp></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape><v:textbox>${boxed(older)}</v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r>`

/** a document of this body */
const document = (body: string, parts: Record<string, string> = {}, rels: Rel[] = []) =>
  officeFile(
    { 'word/document.xml': wordPart('document', body), ...parts },
    { 'word/document.xml': rels },
  )

const read = (bytes: Uint8Array) => textOfFile(word, bytes)
const texts = (bytes: Uint8Array) => read(bytes).units.map((unit) => unit.text)

/** a value in every place a Word file keeps text */
const everywhere = () =>
  document(
    [
      textPara(`일시: 2027년 ${WAS}(토) 오후 2시`),
      para(run('신청은 3월 '), run('13', 'b'), run('일까지 받습니다.')),
      para(
        run('접수 3월'),
        '<w:bookmarkStart w:id="1" w:name="mark1"/>',
        run(' 1', 'i'),
        '<w:bookmarkEnd w:id="1"/>',
        run('3일'),
      ),
      para('<w:hyperlink r:id="rLink">', run(`${WAS} 안내 보기`), '</w:hyperlink>'),
      table(
        row(cell(textPara('구분')), cell(textPara('내용'))),
        row(cell(textPara('날짜')), cell(textPara(`2027년 ${WAS}`))),
        row(
          cell(textPara('비고')),
          cell(table(row(cell(textPara('안쪽')), cell(textPara(`안쪽 ${WAS}`)))), '<w:p/>'),
        ),
      ),
      para(textBox(`글상자 ${WAS}`), run('글상자가 든 문단')),
      para(
        run('행사일 '),
        `<w:sdt><w:sdtPr><w:alias w:val="행사일"/><w:text/></w:sdtPr><w:sdtContent>${run(`칸 ${WAS}`)}</w:sdtContent></w:sdt>`,
      ),
      `<w:sdt><w:sdtPr><w:docPartObj/></w:sdtPr><w:sdtContent>${textPara(`묶음 ${WAS}`)}</w:sdtContent></w:sdt>`,
      '<w:p><w:r><w:drawing/></w:r></w:p>',
    ].join(''),
    {
      'word/header1.xml': wordPart(
        'hdr',
        textPara(`머리말 ${WAS}`) + table(row(cell(textPara(`머리말 표 ${WAS}`)))),
      ),
      'word/footer1.xml': wordPart('ftr', textPara(`꼬리말 ${WAS}`)),
      'word/footnotes.xml': wordPart(
        'footnotes',
        `<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:id="1">${para('<w:r><w:footnoteRef/></w:r>', run(` 각주 ${WAS}`))}</w:footnote>`,
      ),
      'word/endnotes.xml': wordPart(
        'endnotes',
        `<w:endnote w:id="1">${textPara(`미주 ${WAS}`)}</w:endnote>`,
      ),
      'word/comments.xml': wordPart(
        'comments',
        `<w:comment w:id="0" w:author="${WAS}">${textPara(`메모 ${WAS}`)}</w:comment>`,
      ),
      'word/charts/chart1.xml': chartPart({
        title: ['3월 ', '13', '일 예산'],
        name: ['Sheet1!$B$1', `예산 ${WAS}`],
        headings: ['Sheet1!$A$2:$A$3', WAS, '합계'],
        numbers: ['Sheet1!$B$2:$B$3', 'yyyy"년" m"월" d"일"', '46459', '46460'],
      }),
      'word/diagrams/data1.xml': diagramData('rShapes', `도식 ${WAS}`, '둘째'),
      'word/diagrams/drawing1.xml': diagramDrawing(`도식 ${WAS}`, '둘째'),
      'word/settings.xml': wordPart('settings', '<w:zoom w:percent="100"/>'),
      'docProps/core.xml': `<x>${WAS}</x>`,
    },
    [
      ['rLink', 'hyperlink', 'https://example.com/3월 13일'],
      ['rHead', 'header', 'header1.xml'],
      ['rChart', 'chart', 'charts/chart1.xml'],
      ['rData', 'diagramData', 'diagrams/data1.xml'],
      ['rShapes', 'diagramDrawing', 'diagrams/drawing1.xml'],
    ],
  )

const EDITABLE = [
  `body: 일시: 2027년 ${WAS}(토) 오후 2시`,
  `body: 신청은 ${WAS}까지 받습니다.`,
  `body: 접수 ${WAS}`,
  `body: ${WAS} 안내 보기`,
  `table: 2027년 ${WAS}`,
  `table: 안쪽 ${WAS}`,
  `textbox: 글상자 ${WAS}`,
  `body: 행사일 칸 ${WAS}`,
  `body: 묶음 ${WAS}`,
  `header: 머리말 ${WAS}`,
  `header: 머리말 표 ${WAS}`,
  `footer: 꼬리말 ${WAS}`,
  `footnote:  각주 ${WAS}`,
  `endnote: 미주 ${WAS}`,
  `comment: 메모 ${WAS}`,
  `chart: ${WAS} 예산`,
  `textbox: 도식 ${WAS}`,
]
const SHOWN = [`chart: 예산 ${WAS} [chart-data]`, `chart: ${WAS} [chart-data]`]

describe('a value anywhere in a Word file', () => {
  it('is found once in each place, with where it stands', () => {
    const document = read(everywhere())
    expect(placesOf(document, WAS).sort()).toEqual([...EDITABLE, ...SHOWN].sort())
    // a number of the chart that shows a date reads as one
    expect(placesOf(document, '2027-03-13')).toEqual(['chart: 2027-03-13 [chart-data]'])
    expect(document.hash).toMatch(/^[0-9a-f]{64}$/)
    expect(document.tracked).toBe(false)
  })

  it('is changed in every place that can change, and nothing but its characters is', () => {
    const before = everywhere()
    const after = changeValue(word, before, WAS, NOW)
    expect(placesOf(read(after), NOW).sort()).toEqual(
      EDITABLE.map((place) => place.replace(WAS, NOW)).sort(),
    )
    expect(placesOf(read(after), WAS).sort()).toEqual([...SHOWN].sort())
    const changed = changedParts(before, after)
    expect(changed).toEqual([
      'word/document.xml',
      'word/header1.xml',
      'word/footer1.xml',
      'word/footnotes.xml',
      'word/endnotes.xml',
      'word/comments.xml',
      'word/charts/chart1.xml',
      'word/diagrams/data1.xml',
      'word/diagrams/drawing1.xml',
    ])
    expectSameTags(before, after, changed)
    // both pictures of the text box, and the attributes left alone
    expect(partOf(after, 'word/document.xml').split(`글상자 ${NOW}`)).toHaveLength(3)
    expect(partOf(after, 'word/comments.xml')).toContain(`w:author="${WAS}"`)
  })

  it('is changed in one place without any other text moving', () => {
    const before = everywhere()
    const { units } = read(before)
    for (const unit of units.filter(({ text, editable }) => editable && text.includes(WAS))) {
      const after = editWord(before, editsOf([unit], WAS, NOW), [])
      const now = read(after).units
      expect(now.map((other) => other.id)).toEqual(units.map((other) => other.id))
      expect(now.filter((other, n) => other.text !== units[n]!.text)).toEqual([
        { ...unit, text: unit.text.replace(WAS, NOW) },
      ])
    }
  })

  it('keeps the look of each part of a value split over runs', () => {
    const after = partOf(changeValue(word, everywhere(), WAS, NOW), 'word/document.xml')
    expect(after).toContain(para(run('신청은 3월 '), run('21', 'b'), run('일까지 받습니다.')))
    expect(after).toContain(
      `${run('접수 3월')}<w:bookmarkStart w:id="1" w:name="mark1"/>${run(' 2', 'i')}<w:bookmarkEnd w:id="1"/>${run('1일')}`,
    )
  })

  it('has the first text of its table row beside it', () => {
    const labels = Object.fromEntries(
      read(everywhere()).units.map(({ text, rowLabel }) => [text, rowLabel]),
    )
    expect(labels[`2027년 ${WAS}`]).toBe('날짜')
    expect(labels['날짜']).toBeUndefined()
    expect(labels[`안쪽 ${WAS}`]).toBe('안쪽')
    // a table in a cell without a name of its own is named by the row around it
    expect(labels['안쪽']).toBe('비고')
    expect(labels[`글상자 ${WAS}`]).toBeUndefined()
  })
})

describe('text Word treats in a way of its own', () => {
  it('leaves out what a tracked change deleted or moved away', () => {
    const file = document(
      para(
        run('남은 글 '),
        `<w:del w:id="1" w:author="가"><w:r><w:delText>지운 ${WAS}</w:delText></w:r></w:del>`,
        `<w:moveFrom w:id="2" w:author="가">${run(`옮긴 ${WAS}`)}</w:moveFrom>`,
        `<w:ins w:id="3" w:author="가">${run(`넣은 ${WAS}`)}</w:ins>`,
      ),
    )
    expect(texts(file)).toEqual([`남은 글 넣은 ${WAS}`])
    expect(read(file).tracked).toBe(true)
    const after = changeValue(word, file, WAS, NOW)
    expect(partOf(after, 'word/document.xml')).toContain(`<w:delText>지운 ${WAS}</w:delText>`)
  })

  it('says a document is tracked for any record left, or when tracking is on', () => {
    const settings = (inside: string) =>
      read(document(textPara('글'), { 'word/settings.xml': wordPart('settings', inside) })).tracked
    expect(settings('<w:trackRevisions/>')).toBe(true)
    expect(settings('<w:trackRevisions w:val="0"/>')).toBe(false)
    expect(settings('<w:documentProtection w:edit="trackedChanges" w:enforcement="1"/>')).toBe(true)
    expect(settings('<w:documentProtection w:edit="readOnly" w:enforcement="1"/>')).toBe(false)
    const body = (xml: string) => read(document(para(xml, run('글')))).tracked
    expect(body('<w:pPr><w:rPr><w:ins w:id="1" w:author="가"/></w:rPr></w:pPr>')).toBe(true)
    expect(body('<w:pPr><w:pPrChange w:id="1" w:author="가"><w:pPr/></w:pPrChange></w:pPr>')).toBe(
      true,
    )
    expect(body('')).toBe(false)
  })

  it('does not change the result of a field Word fills itself', () => {
    const file = document(
      [
        para(run('오늘: '), field(' DATE \\@ "yyyy년 M월 d일" ', run(`2027년 ${WAS}`))),
        // the instruction may be cut anywhere
        para(
          mark('begin'),
          code(' SAVE'),
          code('DATE '),
          mark('separate'),
          run(`저장 ${WAS}`),
          mark('end'),
        ),
        para('<w:fldSimple w:instr=" CREATEDATE ">', run(`만든 날 ${WAS}`), '</w:fldSimple>'),
        para(run('쪽 '), field('PAGE', run('13')), run(' / '), field('NUMPAGES', run('20'))),
        para(field(`IF 1 = 1 "${WAS}" ""`, run(`셈 ${WAS}`))),
      ].join(''),
    )
    expect(placesOf(read(file), WAS)).toEqual([
      `body: 2027년 ${WAS} [auto-date]`,
      `body: 저장 ${WAS} [auto-date]`,
      `body: 만든 날 ${WAS} [auto-date]`,
      `field: IF 1 = 1 "${WAS}" "" [field]`,
      `body: 셈 ${WAS} [field]`,
    ])
    expect(texts(file)).toContain('쪽  / ')
    expect(read(file).units.find(({ text }) => text === '13')?.manual).toBe('field')
  })

  it('changes the text of links, references and a table of contents', () => {
    const file = document(
      [
        para(field(` HYPERLINK "https://example.com/${WAS}" `, run(`${WAS} 안내`))),
        para(field('REF 행사일 \\h', run('3월 '), run('13', 'b'), run('일'))),
        // a table of contents runs over paragraphs, with a page number field in each line
        para(
          mark('begin'),
          code('TOC \\o "1-3"'),
          mark('separate'),
          run(`1. ${WAS} 행사`),
          '<w:r><w:tab/></w:r>',
          field('PAGEREF _Toc1 \\h', run('7')),
        ),
        para(run(`2. ${WAS} 정리`), mark('end')),
        textPara(`뒤 문단 ${WAS}`),
      ].join(''),
    )
    const all = [
      `body: ${WAS} 안내`,
      `body: ${WAS}`,
      `body: 1. ${WAS} 행사\t`,
      `body: 2. ${WAS} 정리`,
      `body: 뒤 문단 ${WAS}`,
    ]
    expect(placesOf(read(file), WAS)).toEqual(all)
    const after = changeValue(word, file, WAS, NOW)
    expect(placesOf(read(after), NOW)).toEqual(all.map((place) => place.replace(WAS, NOW)))
    expect(partOf(after, 'word/document.xml')).toContain(`https://example.com/${WAS}`)
  })

  it('does not change what comes back: a control bound to data, its choices, a watermark', () => {
    const file = document(
      [
        para(
          `<w:sdt><w:sdtPr><w:dataBinding w:xpath="/a" w:storeItemID="{1}"/><w:date/></w:sdtPr><w:sdtContent>${run(`묶인 ${WAS}`)}</w:sdtContent></w:sdt>`,
          run(`뒤 ${WAS}`),
        ),
        para(
          `<w:sdt><w:sdtPr><w:dropDownList><w:listItem w:displayText="고를 ${WAS}" w:value="1"/></w:dropDownList></w:sdtPr><w:sdtContent>${run(`고른 ${WAS}`)}</w:sdtContent></w:sdt>`,
        ),
      ].join(''),
      {
        'word/header1.xml': wordPart(
          'hdr',
          para(`<w:r><w:pict><v:shape><v:textpath string="초안 ${WAS}"/></v:shape></w:pict></w:r>`),
        ),
      },
    )
    expect(placesOf(read(file), WAS)).toEqual([
      `body: 뒤 ${WAS}`,
      `body: 묶인 ${WAS} [field]`,
      `field: 고를 ${WAS} [field]`,
      `body: 고른 ${WAS}`,
      `header: 초안 ${WAS} [field]`,
    ])
  })

  it('reads tabs, breaks and hyphens as characters and keeps them', () => {
    const file = document(
      para(
        '<w:pPr><w:tabs><w:tab w:val="left" w:pos="800"/></w:tabs></w:pPr>',
        '<w:r><w:t>2027년</w:t><w:br/><w:t>3월</w:t><w:tab/><w:t>13일</w:t></w:r>',
        '<w:r><w:t xml:space="preserve"> 2027</w:t><w:noBreakHyphen/><w:t>03</w:t><w:noBreakHyphen/><w:t>13</w:t></w:r>',
      ),
    )
    expect(texts(file)).toEqual(['2027년\n3월\t13일 2027-03-13'])
    const { units } = read(file)
    const after = editWord(
      file,
      [
        ...editsOf(units, '2027년\n3월\t13일', '2027년\n3월\t21일'),
        ...editsOf(units, '2027-03-13', '2027-03-21'),
      ],
      [],
    )
    expect(texts(after)).toEqual(['2027년\n3월\t21일 2027-03-21'])
    expectSameTags(file, after, ['word/document.xml'])
  })

  it('reads a ruby, an equation and the text of an emoji where they are', () => {
    const file = document(
      [
        para(
          run('제목 '),
          `<w:r><w:ruby><w:rubyPr/><w:rt>${run('위 글')}</w:rt><w:rubyBase>${run('아래')}</w:rubyBase></w:ruby></w:r>`,
          run(' 끝'),
        ),
        para(run('식 '), '<m:oMath><m:r><m:t>x=13</m:t></m:r></m:oMath>', run(' 뒤')),
        para(
          run('좋아요 '),
          '<w:r><mc:AlternateContent><mc:Choice Requires="w16se"><x:symEx xmlns:x="urn:x"/></mc:Choice><mc:Fallback><w:t>😀</w:t></mc:Fallback></mc:AlternateContent></w:r>',
          run(' 3'),
        ),
      ].join(''),
    )
    expect(read(file).units.map(({ text, manual }) => [text, manual])).toEqual([
      ['위 글', undefined],
      ['제목 아래 끝', undefined],
      ['식  뒤', undefined],
      ['x=13', 'formula'],
      ['좋아요 😀 3', undefined],
    ])
  })

  it('keeps apart a text box whose older picture says something else', () => {
    const file = document(para(textBox(`새 ${WAS}`, `옛 ${WAS}`)))
    expect(placesOf(read(file), WAS)).toEqual([`textbox: 새 ${WAS}`, `textbox: 옛 ${WAS}`])
    expect(texts(changeValue(word, file, WAS, NOW))).toEqual([`새 ${NOW}`, `옛 ${NOW}`])
  })
})

describe('the characters of a Word file', () => {
  it('keeps entities, spaces and CDATA of what does not change', () => {
    const inside =
      '<w:r><w:t xml:space="preserve"> Q&amp;A &#8220;3월 13일&#8221; &lt;R&amp;D&gt; </w:t></w:r><w:r><w:t><![CDATA[a & b 3월 13일]]></w:t></w:r>'
    const file = document(para(inside))
    expect(texts(file)).toEqual([` Q&A “${WAS}” <R&D> a & b ${WAS}`])
    const after = changeValue(word, file, WAS, NOW)
    expect(partOf(after, 'word/document.xml')).toContain(inside.replaceAll('13', '21'))
  })

  it('escapes a new text and reads it back as given', () => {
    const file = document(textPara('장소: 시민회관입니다'))
    const after = changeValue(word, file, '시민회관', '문화센터 <3층> & "별관" 😀')
    expect(texts(after)).toEqual(['장소: 문화센터 <3층> & "별관" 😀입니다'])
    expect(partOf(after, 'word/document.xml')).toContain('문화센터 &lt;3층&gt; &amp; "별관" 😀')
  })

  it('does not count the spaces Word drops, and does not write one where it would be dropped', () => {
    const file = document('<w:p><w:r><w:t> 대강당 </w:t></w:r><w:r><w:t>앞문</w:t></w:r></w:p>')
    expect(texts(file)).toEqual(['대강당앞문'])
    const after = changeValue(word, file, '대강당앞문', '회의 실장')
    expect(texts(after)).toEqual(['회의 실장'])
    expect(partOf(after, 'word/document.xml')).toContain(
      '<w:t> 회의 실장 </w:t></w:r><w:r><w:t></w:t>',
    )
  })

  it('reads a file whose prefixes are not the usual ones', () => {
    const plain = wordPart('document', textPara(`이름공간 ${WAS}`))
    const other = plain.replaceAll('w:', 'ns0:').replace('xmlns:w=', 'xmlns:ns0=')
    const file = officeFile({ 'word/document.xml': other })
    expect(texts(changeValue(word, file, WAS, NOW))).toEqual([`이름공간 ${NOW}`])
  })

  it('takes several edits of one paragraph at once and refuses ones that overlap', () => {
    const file = document(para(run('3월 13일 14:00~'), run('17:00', 'b')))
    const { id } = read(file).units[0]!
    const after = editWord(
      file,
      [
        { unitId: id, start: 7, end: 12, text: '13:30' },
        { unitId: id, start: 13, end: 18, text: '16:30' },
        { unitId: id, start: 3, end: 5, text: '21' },
      ],
      [],
    )
    expect(texts(after)).toEqual(['3월 21일 13:30~16:30'])
    const overlapping = [
      { unitId: id, start: 0, end: 6, text: 'a' },
      { unitId: id, start: 3, end: 8, text: 'b' },
    ]
    expect(() => editWord(file, overlapping, [])).toThrow()
    expect(() => editWord(file, [{ unitId: 'none', start: 0, end: 1, text: '' }], [])).toThrow()
    expect(() => editWord(file, [], [{ unitId: id, number: 1 }])).toThrow()
  })

  it('refuses to change a unit that is only shown', () => {
    const file = document(para(field('DATE', run(WAS))))
    expect(() => editWord(file, editsOf(read(file).units, WAS, NOW), [])).toThrow()
  })

  it('gives back the same bytes for no edits', () => {
    const file = everywhere()
    expect(Buffer.from(editWord(file, [], [])).equals(Buffer.from(file))).toBe(true)
  })
})

describe('a long text', () => {
  it('takes a time in proportion to its length, in one run or in many', () => {
    const long = `${'가나다라 '.repeat(200_000)}${WAS}`
    const pieces = run('3월 ').repeat(25_000) + run('13') + run('일')
    for (const file of [document(textPara(long)), document(para(pieces))]) {
      const began = performance.now()
      const { units } = read(file)
      expect(performance.now() - began).toBeLessThan(1000)
      expect(units).toHaveLength(1)
      const after = editWord(file, editsOf(units, WAS, NOW), [])
      expect(read(after).units[0]!.text.endsWith(NOW)).toBe(true)
    }
  })

  it('is not read when it is only there to keep the app busy', () => {
    expect(readWord(document(para(mark('begin').repeat(5000))))).toEqual({ refused: 'damaged' })
  })
})

describe('a Word file that is not to be read', () => {
  const refused = (bytes: Uint8Array) => {
    const result = readWord(bytes)
    return 'refused' in result ? result.refused : null
  }
  const fixtures = join(__dirname, '../../docs/tests/encrypted-fixtures')

  it('is refused with the reason', () => {
    for (const name of ['office-agile-password.docx', 'office-standard-password.docx']) {
      expect(refused(readFileSync(join(fixtures, name))), name).toBe('password')
    }
    expect(refused(readFileSync(join(fixtures, 'office-agile-plain.docx')))).toBeNull()
    expect(refused(readFileSync(join(__dirname, '../../hwp/tests/fixtures/memo.hwp')))).toBe(
      'unsupported',
    )
    const signed = officeFile({ 'word/document.xml': wordPart('document', textPara('글')) }, {}, [
      { name: '_xmlsignatures/origin.sigs', data: '' },
      { name: '_xmlsignatures/sig1.xml', data: '<Signature/>' },
    ])
    expect(refused(signed)).toBe('signed')
    expect(refused(document('<w:altChunk r:id="rChunk"/>'))).toBe('unsupported')
    expect(refused(Buffer.from('<html>saved as .docx</html>'))).toBe('damaged')
    expect(refused(new Uint8Array())).toBe('damaged')
    expect(refused(packZip([{ name: 'a.txt', data: 'a' }]))).toBe('damaged')
    expect(refused(officeFile({ 'word/document.xml': '<w:document><w:body>' }))).toBe('damaged')
  })

  it('is never an exception, wherever the file is cut or wrong', () => {
    const whole = document(textPara(WAS))
    for (let at = 0; at < whole.length; at += 3) {
      expect(() => readWord(whole.subarray(0, at))).not.toThrow()
      const broken = whole.slice()
      broken[at] = broken[at]! ^ 0x55
      expect(() => readWord(broken)).not.toThrow()
    }
  })
})

describe('the Word files of this repository', () => {
  const folder = join(__dirname, '../../docs/tests/pagination-corpus/docx')
  const files = readdirSync(folder).filter((name) => name.endsWith('.docx'))

  it('read, take one changed character and open again in the document engine', async () => {
    expect(files.length).toBeGreaterThan(20)
    for (const name of files) {
      const before = new Uint8Array(readFileSync(join(folder, name)))
      const { units } = read(before)
      expect(units.length, name).toBeGreaterThan(0)
      const unit = units.filter(({ editable }) => editable).at(-1)!
      const at = unit.text.search(/\S/)
      const after = editWord(before, [{ unitId: unit.id, start: at, end: at + 1, text: '★' }], [])
      const now = read(after).units
      expect(now, name).toHaveLength(units.length)
      expect(now.filter((other, n) => other.text !== units[n]!.text).map(({ id }) => id)).toEqual([
        unit.id,
      ])
      expect(changedParts(before, after), name).toHaveLength(1)
      const { blocks, footnotes } = await parseDocx(after)
      expect(JSON.stringify([blocks, footnotes]), name).toContain('★')
    }
  })
})
