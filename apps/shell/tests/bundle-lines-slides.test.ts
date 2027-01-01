/** Paragraphs and table rows added to and taken out of PowerPoint files */
import { openPptx } from '@genoffice/pptx-engine'
import { describe, expect, it } from 'vitest'
import { changedParts, partOf } from './helpers/bundle-files'
import { LinesFile, refusalOf } from './helpers/bundle-lines'
import { drawn, officeFile, XML, xmlns } from './helpers/bundle-office'

const SLIDE = 'ppt/slides/slide1.xml'
const NOTES = 'ppt/notesSlides/notesSlide1.xml'

const shape = (id: number, ...paragraphs: string[]) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="틀 ${id}"/></p:nvSpPr><p:txBody><a:bodyPr/><a:lstStyle/>${paragraphs.join('')}</p:txBody></p:sp>`
const cell = (inside: string, attributes = '') =>
  `<a:tc${attributes}><a:txBody><a:bodyPr/><a:lstStyle/>${inside}</a:txBody><a:tcPr anchor="ctr"/></a:tc>`
const row = (id: number, height: number, ...cells: string[]) =>
  `<a:tr h="${height}">${cells.join('')}<a:extLst><a:ext uri="{0D10}"><a16:rowId xmlns:a16="urn:a16" val="${id}"/></a:ext></a:extLst></a:tr>`
const frame = (height: number, ...rows: string[]) =>
  `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="9" name="표"/></p:nvGraphicFramePr><p:xfrm><a:off x="0" y="0"/><a:ext cx="100" cy="${height}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid/>${rows.join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
const page = (root: string, inside: string, after = '') =>
  `${XML}<p:${root}${xmlns('p', 'a', 'r', 'mc', 'm')}><p:cSld><p:spTree>${inside}</p:spTree></p:cSld>${after}</p:${root}>`

const deck = (slide: string, { after = '', notes = '' } = {}) =>
  new LinesFile(
    'pptx',
    officeFile(
      {
        'ppt/presentation.xml': `${XML}<p:presentation${xmlns('p', 'r', 'a')}><p:sldIdLst><p:sldId id="256" r:id="rA"/></p:sldIdLst></p:presentation>`,
        [SLIDE]: page('sld', slide, after),
        [NOTES]: page('notes', shape(3, notes)),
        'ppt/slideMasters/slideMaster1.xml': page('sldMaster', shape(2, drawn('마스터'))),
      },
      {
        'ppt/presentation.xml': [['rA', 'slide', 'slides/slide1.xml']],
        [SLIDE]: [
          ['rN', 'notesSlide', '../notesSlides/notesSlide1.xml'],
          ['rM', 'slideLayout', '../slideMasters/slideMaster1.xml'],
        ],
      },
    ),
  )
const main = (file: LinesFile) => partOf(file.bytes, SLIDE)

describe('paragraphs of a slide', () => {
  it('look like the one they come after, without its links and numbers', () => {
    const first =
      '<a:p><a:pPr lvl="1"><a:buChar char="•"/></a:pPr><a:r><a:rPr lang="ko-KR" b="1"><a:solidFill/><a:hlinkClick r:id="rId7"/></a:rPr><a:t>첫째</a:t></a:r><a:fld id="{1}" type="slidenum"><a:rPr/><a:t>3</a:t></a:fld><a:endParaRPr lang="ko-KR" sz="900"/></a:p>'
    const file = deck(shape(2, first, drawn('끝')))
    const after = file.add('첫째', '둘째\n다음 줄', '셋째')
    const look = 'lang="ko-KR" b="1"><a:solidFill/>'
    const made = (inside: string) =>
      `<a:p><a:pPr lvl="1"><a:buChar char="•"/></a:pPr>${inside}</a:p>`
    const run = (text: string) => `<a:r><a:rPr ${look}</a:rPr><a:t>${text}</a:t></a:r>`
    expect(main(after)).toBe(
      main(file).replace(
        drawn('끝'),
        `${made(`${run('둘째')}<a:br><a:rPr ${look}</a:rPr></a:br>${run('다음 줄')}`)}${made(run('셋째'))}${drawn('끝')}`,
      ),
    )
    expect(after.texts).toEqual(['첫째', '3', '둘째\n다음 줄', '셋째', '끝', '마스터'])
    expect(changedParts(file.bytes, after.bytes)).toEqual([SLIDE])
    expect(refusalOf(() => file.remove('첫째'))).toEqual([0, 'holds-objects'])
    expect(refusalOf(() => file.add('마스터', '글'))).toEqual([0, 'unsupported'])
  })

  it('come and go in the notes too, but one has to stay', () => {
    const file = deck(shape(2, drawn('하나'), drawn('둘'), drawn('셋')), { notes: drawn('할 말') })
    const after = file.edit([
      { kind: 'remove', unit: file.id('하나') },
      { kind: 'remove', unit: file.id('셋') },
      { kind: 'add', after: file.id('할 말'), texts: ['더 할 말'] },
    ])
    expect(after.texts).toEqual(['둘', '할 말', '더 할 말', '마스터'])
    expect(after.units[2]!.where).toEqual({ area: 'notes', slide: 1 })
    expect(refusalOf(() => file.remove('둘', '하나', '셋'))).toEqual([2, 'last-paragraph'])
    expect(refusalOf(() => file.remove('할 말'))).toEqual([0, 'last-paragraph'])
  })

  it('keep the animation that is theirs', () => {
    const target = (shapeId: number, from: number, to = from) =>
      `<p:spTgt spid="${shapeId}"><p:txEl><p:pRg st="${from}" end="${to}"/></p:txEl></p:spTgt>`
    const moves = [target(2, 1), target(2, 2), target(2, 0, 2), target(4, 1)]
    const file = deck(
      shape(2, drawn('하나'), drawn('둘'), drawn('셋')) + shape(4, drawn('넷'), drawn('다섯')),
      {
        after: `<p:timing>${moves.join('')}</p:timing>`,
      },
    )
    const ranges = (one: LinesFile) =>
      [...main(one).matchAll(/st="(\d+)" end="(\d+)"/g)].map(([, st, end]) => `${st}-${end}`)
    expect(ranges(file)).toEqual(['1-1', '2-2', '0-2', '1-1'])
    expect(ranges(file.add('하나', '새', '글'))).toEqual(['3-3', '4-4', '0-4', '1-1'])
    expect(ranges(file.add('셋', '새'))).toEqual(['1-1', '2-2', '0-3', '1-1'])
    expect(ranges(file.remove('하나'))).toEqual(['0-0', '1-1', '0-1', '1-1'])
    // an animation of nothing makes PowerPoint repair the file
    expect(refusalOf(() => file.remove('하나', '둘'))).toEqual([1, 'holds-objects'])
  })
})

describe('rows of a table on a slide', () => {
  const file = deck(
    frame(
      700,
      row(10, 300, cell(drawn('항목')), cell(drawn('금액'))),
      row(
        11,
        400,
        cell(drawn('식사')),
        cell('<a:p><a:pPr algn="r"/><a:endParaRPr lang="ko-KR" sz="1200"/></a:p>'),
      ),
    ) + shape(2, drawn('뒤')),
  )

  it('are made like the one they follow, with a number of their own', () => {
    const after = file.edit([
      { kind: 'add-row', like: file.id('식사'), cells: ['교통', '20'] },
      { kind: 'add-row', like: file.id('항목'), cells: ['이름'] },
    ])
    expect(after.cells).toEqual([
      '1 1:1 항목',
      '1 1:2 금액',
      '1 2:1 이름',
      '1 2:2 - 식사',
      '1 3:1 식사',
      '1 3:2 - 교통',
      '1 4:1 교통',
      '1 4:2 20',
    ])
    expect(main(after)).toContain('<a:ext cx="100" cy="1400"/>')
    expect([...main(after).matchAll(/rowId[^>]*val="(\d+)"/g)].map(([, id]) => id)).toEqual([
      '10',
      '12',
      '11',
      '13',
    ])
    // the empty cell says how a text in it looks
    expect(main(after)).toContain(
      cell('<a:p><a:pPr algn="r"/><a:r><a:rPr lang="ko-KR" sz="1200"/><a:t>20</a:t></a:r></a:p>'),
    )
  })

  it('are taken out, and the frame gets lower', () => {
    const after = file.removeRow('항목')
    expect(after.texts).toEqual(['식사', '뒤', '마스터'])
    expect(main(after)).toContain('cy="400"')
    expect(refusalOf(() => file.removeRow('항목', '식사'))).toEqual([1, 'last-row'])
  })

  it('get a text in an empty cell', () => {
    const after = file.edit([{ kind: 'fill', blank: file.lines.blanks[0]!.id, text: '30' }])
    expect(main(after)).toContain(
      '<a:p><a:pPr algn="r"/><a:r><a:rPr lang="ko-KR" sz="1200"/><a:t>30</a:t></a:r><a:endParaRPr lang="ko-KR" sz="1200"/></a:p>',
    )
  })

  describe('where a cell reaches over several', () => {
    const empty = '<a:p><a:endParaRPr/></a:p>'
    const merged = deck(
      frame(
        5,
        row(
          1,
          1,
          cell(drawn('넓은 칸'), ' gridSpan="2"'),
          cell(empty, ' hMerge="1"'),
          cell(drawn('셋')),
        ),
        row(
          2,
          1,
          cell(drawn('큰 칸'), ' rowSpan="3" gridSpan="2"'),
          cell(empty, ' rowSpan="3" hMerge="1"'),
          cell(drawn('가')),
        ),
        row(
          3,
          1,
          cell(empty, ' gridSpan="2" vMerge="1"'),
          cell(empty, ' hMerge="1" vMerge="1"'),
          cell(drawn('나')),
        ),
        row(
          4,
          1,
          cell(empty, ' gridSpan="2" vMerge="1"'),
          cell(empty, ' hMerge="1" vMerge="1"'),
          cell(drawn('다')),
        ),
      ),
    )
    /** the attributes of the cells, row by row */
    const shape = (one: LinesFile) =>
      [...main(one).matchAll(/<a:tr .*?<\/a:tr>/gs)].map(([xml]) =>
        [...xml.matchAll(/<a:tc( [^>]*)?>/g)]
          .map(([, own = '']) =>
            own
              .trim()
              .replace(/Merge="1"/g, '')
              .replaceAll('"', ''),
          )
          .join(', '),
      )

    it('only what is seen counts', () => {
      expect(merged.lines.blanks).toEqual([])
      expect(merged.cells).toEqual(expect.arrayContaining(['1 1:2 셋', '1 2:1 큰 칸', '1 4:2 다']))
      const after = merged.addRow('넓은 칸', '새', '글')
      expect(after.cells).toContain('1 2:2 글')
      expect(shape(after)[1]).toBe('gridSpan=2, h, ')
      expect(refusalOf(() => merged.addRow('셋', '1', '2', '3'))).toEqual([0, 'too-many-cells'])
    })

    it('it grows and shrinks with the rows it reaches over', () => {
      const after = merged.addRow('나', '새')
      expect(shape(after)).toEqual([
        'gridSpan=2, h, ',
        'rowSpan=4 gridSpan=2, rowSpan=4 h, ',
        'gridSpan=2 v, h v, ',
        'gridSpan=2 v, h v, ',
        'gridSpan=2 v, h v, ',
      ])
      expect(after.cells).toContain('1 4:2 새')
      expect(shape(merged.addRow('큰 칸', '새'))[2]).toBe('gridSpan=2 v, h v, ')
      expect(shape(merged.removeRow('나'))[1]).toBe('rowSpan=2 gridSpan=2, rowSpan=2 h, ')
      expect(shape(merged.removeRow('나', '다'))).toEqual(['gridSpan=2, h, ', 'gridSpan=2, h, '])
      expect(refusalOf(() => merged.removeRow('가'))).toEqual([0, 'merged-cells'])
      expect(merged.removeRow('가', '나', '다').cells).toHaveLength(2)
    })

    it('a row after its last one has a cell of its own like it', () => {
      const after = merged.addRow('다', '새 칸', '새')
      expect(shape(after)[1]).toBe('rowSpan=3 gridSpan=2, rowSpan=3 h, ')
      expect(shape(after)[4]).toBe('gridSpan=2, h, ')
      expect(after.cells).toContain('1 5:1 새 칸')
      expect(() => openPptx(after.bytes)).not.toThrow()
    })
  })

  it('open again in the slide engine', () => {
    const after = file.edit([
      { kind: 'add-row', like: file.id('식사'), cells: ['교통', '20'] },
      { kind: 'add', after: file.id('뒤'), texts: ['더'] },
    ])
    expect(() => openPptx(after.bytes)).not.toThrow()
  })
})
