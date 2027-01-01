/** Paragraphs and table rows added to and taken out of Word documents */
import { describe, expect, it } from 'vitest'
import { changedParts, partOf } from './helpers/bundle-files'
import { LinesFile, refusalOf } from './helpers/bundle-lines'
import { officeFile, para, run, textPara, wordPart } from './helpers/bundle-office'

const MAIN = 'word/document.xml'
const word = (inside: string, parts: Record<string, string> = {}) =>
  new LinesFile('docx', officeFile({ [MAIN]: wordPart('document', inside), ...parts }))
const main = (file: LinesFile) => partOf(file.bytes, MAIN)
const body = (file: LinesFile) => /<w:body>(.*)<w:sectPr\/><\/w:body>/s.exec(main(file))![1]

const styled = (style: string, ...runs: string[]) =>
  `<w:p w:rsidR="00A1"><w:pPr><w:pStyle w:val="${style}"/></w:pPr>${runs.join('')}</w:p>`
const cell = (inside: string, look = '') =>
  `<w:tc>${look && `<w:tcPr>${look}</w:tcPr>`}${inside}</w:tc>`
const row = (...cells: string[]) => `<w:tr>${cells.join('')}</w:tr>`
const table = (...rows: string[]) => `<w:tbl><w:tblPr/><w:tblGrid/>${rows.join('')}</w:tbl>`
const newRun = (text: string, look = '') =>
  `<w:r>${look}<w:t xml:space="preserve">${text}</w:t></w:r>`

describe('paragraphs of a Word document', () => {
  it('look like the one they come after, in any place', () => {
    const file = word(
      styled('Title', run('제목', 'b')) +
        styled('List', run('첫째', 'i'), run(' 굵게', 'b')) +
        textPara('끝'),
    )
    const after = file.add('첫째 굵게', '둘째', '셋째 <&"')
    expect(after.texts).toEqual(['제목', '첫째 굵게', '둘째', '셋째 <&"', '끝'])
    const like = (text: string) =>
      `<w:p><w:pPr><w:pStyle w:val="List"/></w:pPr>${newRun(text, '<w:rPr><w:i/></w:rPr>')}</w:p>`
    expect(main(after)).toBe(
      main(file).replace(
        textPara('끝'),
        `${like('둘째')}${like('셋째 &lt;&amp;"')}${textPara('끝')}`,
      ),
    )
    expect(changedParts(file.bytes, after.bytes)).toEqual([MAIN])
    expect(file.add('제목', '부제').texts[1]).toBe('부제')
    expect(file.add('끝', '진짜 끝').texts.at(-1)).toBe('진짜 끝')
    expect(file.add('끝', '한 줄\n두 줄\t탭').texts.at(-1)).toBe('한 줄\n두 줄\t탭')
  })

  it('take over nothing but the look', () => {
    const file = word(
      `<w:p w14:paraId="1F" xmlns:w14="urn:w14"><w:pPr><w:pageBreakBefore/><w:numPr><w:numId w:val="3"/></w:numPr><w:framePr w:dropCap="drop"/><w:rPr><w:b/></w:rPr></w:pPr><w:bookmarkStart w:id="1" w:name="a"/><w:commentRangeStart w:id="2"/><w:r><w:rPr><w:rStyle w:val="Ref"/></w:rPr><w:footnoteReference w:id="2"/></w:r><w:hyperlink r:id="rId9"><w:r><w:rPr><w:rStyle w:val="Hyperlink"/></w:rPr><w:t>링크</w:t></w:r></w:hyperlink><w:r><w:rPr><w:sz w:val="28"/></w:rPr><w:t> 글</w:t></w:r><w:r><w:drawing/></w:r><w:commentRangeEnd w:id="2"/><w:bookmarkEnd w:id="1"/></w:p>`,
    )
    const added = main(file.add('링크글', '새 글')).slice(main(file).indexOf('</w:p>') + 6)
    expect(added).toBe(
      `<w:p xmlns:w14="urn:w14"><w:pPr><w:numPr><w:numId w:val="3"/></w:numPr><w:rPr><w:b/></w:rPr></w:pPr>${newRun('새 글', '<w:rPr><w:sz w:val="28"/></w:rPr>')}</w:p><w:sectPr/></w:body></w:document>`,
    )
  })

  it('do not look like a link when the one before is only that', () => {
    const file = word(
      para(
        '<w:hyperlink r:id="rId9"><w:r><w:rPr><w:rStyle w:val="Hyperlink"/><w:sz w:val="20"/></w:rPr><w:t>링크</w:t></w:r></w:hyperlink>',
      ),
    )
    expect(body(file.add('링크', '글'))).toContain(
      newRun('글', '<w:rPr><w:sz w:val="20"/></w:rPr>'),
    )
  })

  it('stay in the section of the paragraph that ends it', () => {
    const section = '<w:sectPr><w:cols w:num="2"/></w:sectPr>'
    const file = word(
      `<w:p><w:pPr><w:jc w:val="center"/>${section}</w:pPr>${run('구역 끝')}</w:p>${textPara('다음 구역')}`,
    )
    expect(body(file.add('구역 끝', '하나', '둘'))).toBe(
      `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${run('구역 끝')}</w:p><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${newRun('하나')}</w:p><w:p><w:pPr><w:jc w:val="center"/>${section}</w:pPr>${newRun('둘')}</w:p>${textPara('다음 구역')}`,
    )
    expect(refusalOf(() => file.remove('구역 끝'))).toEqual([0, 'holds-objects'])
  })

  it('are taken out whole, first, last and several at once', () => {
    const file = word(
      textPara('하나') +
        `<w:p><w:bookmarkStart w:id="0" w:name="_GoBack"/>${run('둘')}<w:bookmarkEnd w:id="0"/></w:p>` +
        textPara('셋') +
        textPara('넷'),
    )
    expect(body(file.remove('하나', '넷'))).toBe(
      body(file)!.slice(textPara('하나').length, -textPara('넷').length),
    )
    expect(file.remove('둘').texts).toEqual(['하나', '셋', '넷'])
    expect(refusalOf(() => file.remove('하나', '둘', '셋', '넷'))).toEqual([3, 'last-paragraph'])
  })

  it('stay when something else is in them', () => {
    const things: Record<string, string> = {
      picture: '<w:r><w:drawing/></w:r>',
      note: '<w:r><w:footnoteReference w:id="2"/></w:r>',
      bookmark: '<w:bookmarkStart w:id="1" w:name="a"/>',
      comment: '<w:commentRangeStart w:id="1"/>',
      field: `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>PAGE</w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`,
      page: '<w:r><w:br w:type="page"/></w:r>',
      control: `<w:sdt><w:sdtContent>${run('칸')}</w:sdtContent></w:sdt>`,
    }
    for (const [name, thing] of Object.entries(things)) {
      const file = word(para(run('앞'), thing) + textPara('뒤'))
      const { id } = file.units[0]!
      expect([name, refusalOf(() => file.edit([{ kind: 'remove', unit: id }]))]).toEqual([
        name,
        [0, 'holds-objects'],
      ])
    }
  })

  it('hand the page break before them on', () => {
    const paged = (next: string, value = '') =>
      word(
        `<w:p><w:pPr><w:pageBreakBefore${value}/></w:pPr>${run('쪽')}</w:p>${textPara('둘')}${next}`,
      )
    const broken = '<w:pPr><w:pageBreakBefore/></w:pPr>'
    const plain = paged(textPara('끝'))
    expect(body(plain.remove('쪽'))).toBe(`<w:p>${broken}${run('둘')}</w:p>${textPara('끝')}`)
    expect(body(plain.remove('쪽', '둘'))).toBe(`<w:p>${broken}${run('끝')}</w:p>`)
    expect(body(paged(textPara('끝'), ' w:val="0"').remove('쪽'))).not.toContain('pageBreak')
    const looks: [string, string][] = [
      ['<w:p/>', `<w:p>${broken}</w:p>`],
      ['<w:p><w:pPr/></w:p>', `<w:p>${broken}</w:p>`],
      [
        '<w:p><w:pPr><w:keepNext></w:keepNext></w:pPr></w:p>',
        '<w:p><w:pPr><w:keepNext></w:keepNext><w:pageBreakBefore/></w:pPr></w:p>',
      ],
      [
        '<w:p><w:pPr><w:keepNext/></w:pPr></w:p>',
        '<w:p><w:pPr><w:keepNext/><w:pageBreakBefore/></w:pPr></w:p>',
      ],
      [
        '<w:p><w:pPr><w:pStyle w:val="A"/><w:keepNext/><w:jc w:val="center"/></w:pPr></w:p>',
        '<w:p><w:pPr><w:pStyle w:val="A"/><w:keepNext/><w:pageBreakBefore/><w:jc w:val="center"/></w:pPr></w:p>',
      ],
      ['<w:p><w:pPr><w:pageBreakBefore w:val="false"/></w:pPr></w:p>', `<w:p>${broken}</w:p>`],
    ]
    for (const [was, now] of looks) {
      expect(body(paged(was + textPara('끝')).remove('쪽', '둘'))).toBe(now + textPara('끝'))
    }
    // what takes the place of the paragraph begins the page, and only the first of it
    const swapped = plain.edit([
      { kind: 'remove', unit: plain.id('쪽') },
      { kind: 'add', after: plain.id('쪽'), texts: ['새 쪽', '그 뒤'] },
    ])
    expect(body(swapped)).toBe(
      `<w:p>${broken}${newRun('새 쪽')}</w:p><w:p><w:pPr></w:pPr>${newRun('그 뒤')}</w:p>${textPara('둘')}${textPara('끝')}`,
    )
    // a table cannot begin a page by itself
    const before = paged(table(row(cell(textPara('칸')))) + textPara('끝'))
    expect(refusalOf(() => before.remove('쪽', '둘'))).toEqual([0, 'holds-objects'])
  })

  it('stay between two tables and at the end of a cell', () => {
    const inner = table(row(cell(textPara('안'))))
    const file = word(
      `${inner}${textPara('사이')}${inner}${textPara('뒤')}${textPara('끝')}${table(row(cell(inner + textPara('칸 끝'))))}${textPara('맨 끝')}`,
    )
    expect(refusalOf(() => file.remove('사이'))).toEqual([0, 'last-paragraph'])
    expect(refusalOf(() => file.remove('칸 끝'))).toEqual([0, 'last-paragraph'])
    expect(refusalOf(() => file.remove('맨 끝'))).toEqual([0, 'last-paragraph'])
    expect(refusalOf(() => file.remove('뒤', '끝'))).toEqual([1, 'last-paragraph'])
    expect(refusalOf(() => file.remove('끝'))).toBeNull()
    // another one in its place is as good
    const swapped = file.edit([
      { kind: 'remove', unit: file.id('사이') },
      { kind: 'add', after: file.id('사이'), texts: ['새 사이'] },
    ])
    expect(swapped.texts).toEqual(file.texts.map((text) => (text === '사이' ? '새 사이' : text)))
  })

  it('come and go in headers, notes and text boxes', () => {
    const box = (inside: string) => `<w:txbxContent>${inside}</w:txbxContent>`
    const file = new LinesFile(
      'docx',
      officeFile({
        [MAIN]: wordPart(
          'document',
          `${para(`<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wps:txbx>${box(textPara('상자') + textPara('상자 둘'))}</wps:txbx></w:drawing></mc:Choice><mc:Fallback><w:pict><v:textbox>${box(textPara('상자') + textPara('상자 둘'))}</v:textbox></w:pict></mc:Fallback></mc:AlternateContent></w:r>`, run('본문'))}`,
        ),
        'word/header1.xml': wordPart('hdr', textPara('머리말')),
        'word/footnotes.xml': wordPart(
          'footnotes',
          `<w:footnote w:id="2">${para('<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r>', run('각주'))}${textPara('각주 둘')}</w:footnote>`,
        ),
        'word/comments.xml': wordPart(
          'comments',
          `<w:comment w:id="1">${textPara('메모')}</w:comment>`,
        ),
      }),
    )
    const after = file.edit([
      { kind: 'add', after: file.id('상자'), texts: ['새 상자 줄'] },
      { kind: 'remove', unit: file.id('상자 둘') },
      { kind: 'add', after: file.id('머리말'), texts: ['새 머리말'] },
      { kind: 'add', after: file.id('각주'), texts: ['새 각주 줄'] },
      { kind: 'remove', unit: file.id('각주 둘') },
    ])
    expect(after.texts).toEqual([
      '상자',
      '새 상자 줄',
      '본문',
      '머리말',
      '새 머리말',
      '각주',
      '새 각주 줄',
      '메모',
    ])
    // both drawings of the box hold the same
    expect(main(after).split('새 상자 줄')).toHaveLength(3)
    expect(main(after)).not.toContain('상자 둘')
    expect(partOf(after.bytes, 'word/footnotes.xml')).toContain(para(newRun('새 각주 줄')))
    expect(refusalOf(() => file.remove('머리말'))).toEqual([0, 'last-paragraph'])
    expect(refusalOf(() => file.remove('각주'))).toEqual([0, 'holds-objects'])
    expect(refusalOf(() => file.add('메모', '글'))).toEqual([0, 'unsupported'])
  })

  it('stay out of fields and controls that make their own text', () => {
    const mark = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
    const contents = word(
      para(
        mark('begin'),
        '<w:r><w:instrText>TOC</w:instrText></w:r>',
        mark('separate'),
        run('차례 1'),
      ) +
        textPara('차례 2') +
        para(run('차례 3'), mark('end')) +
        textPara('본문'),
    )
    expect(refusalOf(() => contents.add('차례 1', '글'))).toEqual([0, 'holds-objects'])
    expect(refusalOf(() => contents.remove('차례 2'))).toEqual([0, 'holds-objects'])
    expect(contents.add('차례 3', '글').texts).toEqual(['차례 1', '차례 2', '차례 3', '글', '본문'])
    const control = (kind: string) =>
      word(
        `<w:sdt><w:sdtPr>${kind}</w:sdtPr><w:sdtContent>${textPara('칸')}</w:sdtContent></w:sdt>${textPara('뒤')}`,
      )
    expect(refusalOf(() => control('<w:text/>').add('칸', '글'))).toEqual([0, 'holds-objects'])
    expect(control('<w:id w:val="1"/>').add('칸', '글').texts).toEqual(['칸', '글', '뒤'])
    expect(refusalOf(() => control('').remove('칸'))).toEqual([0, 'last-paragraph'])
  })
})

describe('rows of a Word table', () => {
  const HEADER = '<w:trPr><w:cnfStyle w:val="1"/><w:cantSplit/><w:tblHeader/></w:trPr>'
  const file = word(
    textPara('앞') +
      `<w:tbl><w:tblPr/><w:tblGrid/><w:tr w:rsidR="1">${HEADER}${cell(para(run('항목', 'b')), '<w:shd w:fill="EEEEEE"/>')}${cell(para(run('금액', 'b')))}</w:tr>${row(cell(textPara('식사'), '<w:gridSpan w:val="1"/>'), cell(textPara('10') + textPara('원')))}${row(cell('<w:p><w:pPr><w:rPr><w:i/></w:rPr></w:pPr></w:p>'), cell(textPara('합계')))}</w:tbl>` +
      textPara('뒤'),
  )

  it('are known by table, row and column, empty cells too', () => {
    expect(file.cells).toEqual([
      '1 1:1 항목',
      '1 1:2 금액',
      '1 2:1 식사',
      '1 2:2 10',
      '1 2:2 원',
      '1 3:1 - 합계',
      '1 3:2 합계',
    ])
  })

  it('are made like the one they follow', () => {
    const head = file.addRow('금액', '이름', '값')
    expect(main(head)).toContain(
      `</w:tr><w:tr><w:trPr><w:cantSplit/></w:trPr>${cell(para(newRun('이름', '<w:rPr><w:b/></w:rPr>')), '<w:shd w:fill="EEEEEE"/>')}${cell(para(newRun('값', '<w:rPr><w:b/></w:rPr>')))}</w:tr><w:tr>`,
    )
    expect(file.addRow('10', '교통').texts).toEqual([
      '앞',
      '항목',
      '금액',
      '식사',
      '10',
      '원',
      '교통',
      '합계',
      '뒤',
    ])
    const last = file.edit([
      { kind: 'add-row', like: file.id('합계'), cells: ['세금'] },
      { kind: 'add-row', like: file.lines.blanks[0]!.id, cells: ['', '총계'] },
    ])
    expect(last.cells.slice(-4)).toEqual([
      '1 4:1 세금',
      '1 4:2 - 총계',
      '1 5:1 - 총계',
      '1 5:2 총계',
    ])
    expect(refusalOf(() => file.addRow('합계', '가', '나', '다'))).toEqual([0, 'too-many-cells'])
    expect(refusalOf(() => file.addRow('앞', '가'))).toEqual([0, 'not-a-table'])
  })

  it('are taken out, but not all of them', () => {
    expect(file.removeRow('식사').texts).toEqual(['앞', '항목', '금액', '합계', '뒤'])
    expect(file.removeRow('항목', '합계').texts).toEqual(['앞', '식사', '10', '원', '뒤'])
    expect(refusalOf(() => file.removeRow('항목', '합계', '10'))).toEqual([2, 'last-row'])
    const swapped = file.edit([
      { kind: 'remove-row', of: file.id('10') },
      { kind: 'add-row', like: file.id('10'), cells: ['숙박', '20'] },
    ])
    expect(swapped.texts).toEqual(['앞', '항목', '금액', '숙박', '20', '합계', '뒤'])
  })

  describe('where a cell reaches over several', () => {
    const merge = (value = '') => `<w:vMerge${value}/>`
    const START = merge(' w:val="restart"')
    const merged = word(
      table(
        row(cell(textPara('머리'), '<w:gridSpan w:val="2"/>')),
        row(cell(para(run('묶음', 'b')), `<w:tcW w:w="9"/>${START}<w:shd/>`), cell(textPara('가'))),
        row(cell('<w:p/>', merge()), cell(textPara('나'))),
        row(cell('<w:p/>', merge(' w:val="continue"')), cell(textPara('다'))),
        row(cell(textPara('따로'), START), cell(textPara('라'))),
      ),
    )
    /** the first cell of each row: what begins, goes on, or is alone */
    const first = (file: LinesFile) =>
      [...main(file).matchAll(/<w:tr[ >].*?<w:tc>(.*?)<\/w:tc>/gs)]
        .map(([, inner]) => (/restart/.test(inner!) ? '+' : /vMerge/.test(inner!) ? '|' : '-'))
        .join('')

    it('they are part of it from its first row on to its last', () => {
      expect(first(merged)).toBe('-+||+')
      // nobody sees the cells under the merged one, so they are not empty ones
      expect(merged.lines.blanks).toEqual([])
      expect(merged.cells).toContain('1 3:2 나')
      for (const text of ['가', '나']) {
        const after = merged.addRow(text, '새')
        expect(first(after)).toBe('-+|||+')
        expect(after.cells.filter((one) => one.includes('묶음') || one.includes('새'))).toEqual([
          '1 2:1 묶음',
          `1 ${text === '가' ? 3 : 4}:2 새`,
        ])
        expect(refusalOf(() => merged.addRow(text, '새', '글'))).toEqual([0, 'too-many-cells'])
      }
      expect(main(merged.addRow('묶음', '새'))).toContain(
        row(
          cell(
            `<w:p><w:pPr><w:rPr><w:b/></w:rPr></w:pPr></w:p>`,
            `<w:tcW w:w="9"/>${merge()}<w:shd/>`,
          ),
          cell(para(newRun('새'))),
        ),
      )
    })

    it('one after its last row has a cell of its own like it', () => {
      const after = merged.addRow('다', '새 묶음', '새')
      expect(first(after)).toBe('-+||-+')
      expect(main(after)).toContain(
        row(
          cell(para(newRun('새 묶음', '<w:rPr><w:b/></w:rPr>')), '<w:tcW w:w="9"/><w:shd/>'),
          cell(para(newRun('새'))),
        ),
      )
      const both = merged.edit([
        { kind: 'add-row', like: merged.id('나'), cells: ['안'] },
        { kind: 'add-row', like: merged.id('다'), cells: ['', '밖'] },
        { kind: 'remove-row', of: merged.id('다') },
      ])
      expect(first(both)).toBe('-+||-+')
      expect(both.cells).toContain('1 5:1 - 밖')
    })

    it('all but the first can go, or all of them', () => {
      expect(first(merged.removeRow('나'))).toBe('-+|+')
      expect(first(merged.removeRow('다'))).toBe('-+|+')
      expect(merged.removeRow('나', '다').texts).toEqual(['머리', '묶음', '가', '따로', '라'])
      expect(refusalOf(() => merged.removeRow('다', '가'))).toEqual([1, 'merged-cells'])
      expect(merged.removeRow('가', '나', '다').texts).toEqual(['머리', '따로', '라'])
      expect(merged.removeRow('라').texts).not.toContain('따로')
      const other = word(table(row(cell(textPara('하나'), START)), row(cell('<w:p/>', merge()))))
      expect(refusalOf(() => other.addRow('하나'))).toEqual([0, 'merged-cells'])
    })
  })

  it('are not taken out with a picture or a table in them', () => {
    const inner = table(row(cell(textPara('안'))))
    const nested = word(
      table(row(cell(textPara('위'))), row(cell(inner + textPara('밖')))) + textPara('뒤'),
    )
    expect(refusalOf(() => nested.removeRow('밖'))).toEqual([0, 'holds-objects'])
    expect(nested.addRow('밖', '새').cells).toEqual([
      '1 1:1 위',
      '1 2:1 밖',
      '1 3:1 새',
      '2 1:1 안',
    ])
  })

  it('get a text in an empty cell, with the look it has there', () => {
    const [blank] = file.lines.blanks
    const after = file.edit([{ kind: 'fill', blank: blank!.id, text: '총액' }])
    expect(main(after)).toBe(
      main(file).replace(
        '<w:i/></w:rPr></w:pPr></w:p>',
        `<w:i/></w:rPr></w:pPr>${newRun('총액', '<w:rPr><w:i/></w:rPr>')}</w:p>`,
      ),
    )
    const bare = word(
      table(row(cell('<w:p w:rsidR="1"/>'), cell('<w:p><w:r><w:t> </w:t></w:r></w:p>'))),
    )
    const filled = bare.edit(
      bare.lines.blanks.map(({ id }, n) => ({ kind: 'fill', blank: id, text: `글 ${n}` })),
    )
    expect(filled.texts).toEqual(['글 0', '글 1'])
    expect(main(filled)).toContain(`<w:p w:rsidR="1">${newRun('글 0')}</w:p>`)
    const pictured = word(table(row(cell(para('<w:r><w:drawing/></w:r>')))))
    expect(pictured.lines.blanks).toEqual([])
  })
})

describe('changes of a Word document made at once', () => {
  it('go together with changes of the text', () => {
    const file = word(
      textPara('하나') +
        textPara('둘') +
        table(row(cell(textPara('칸')))) +
        textPara('셋') +
        textPara('넷'),
    )
    const after = file.edit(
      [
        { kind: 'add', after: file.id('하나'), texts: ['하나 뒤'] },
        { kind: 'add-row', like: file.id('칸'), cells: ['새 칸'] },
        { kind: 'remove', unit: file.id('넷') },
        { kind: 'add', after: file.id('하나'), texts: ['그 뒤'] },
      ],
      [file.retext('하나', '1'), file.retext('칸', '바뀐 칸'), file.retext('넷', '없어질 글')],
    )
    expect(after.texts).toEqual(['1', '하나 뒤', '그 뒤', '둘', '바뀐 칸', '새 칸', '셋'])
  })

  it('leave a file alone when there are none, and say no to units that are not there', () => {
    const file = word(textPara('하나'))
    expect(file.edit([]).bytes).toBe(file.bytes)
    expect(() => file.edit([{ kind: 'remove', unit: '99' }])).toThrow('no unit 99')
    expect(() => file.edit([{ kind: 'fill', blank: 'blank-1', text: '' }])).toThrow('no empty cell')
  })

  it('work whatever prefix the file has for its names', () => {
    const own = wordPart('document', textPara('하나'))
      .replace(/<(\/?)w:/g, '<$1x:')
      .replace('xmlns:w=', 'xmlns:x=')
    const file = new LinesFile('docx', officeFile({ [MAIN]: own }))
    expect(main(file.add('하나', '둘'))).toContain(
      '<x:p><x:r><x:t xml:space="preserve">둘</x:t></x:r></x:p>',
    )
  })
})
