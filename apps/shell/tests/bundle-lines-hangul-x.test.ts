/** Paragraphs and table rows added to and taken out of Hangul documents in the zipped form */
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import init, { HwpDocument } from '@rhwp/core'
import { beforeAll, describe, expect, it } from 'vitest'
import { changedParts, packZip, partOf, zipRecords } from './helpers/bundle-files'
import { LinesFile, refusalOf } from './helpers/bundle-lines'

const SECTION = 'Contents/section0.xml'
const lines = '<hp:linesegarray><hp:lineseg textpos="0" vertsize="1000"/></hp:linesegarray>'
const run = (inside: string, look = 0) => `<hp:run charPrIDRef="${look}">${inside}</hp:run>`
const t = (text: string) => `<hp:t>${text}</hp:t>`
const p = (inside: string, { id = '0', shape = 0, breaks = '0', cache = lines } = {}) =>
  `<hp:p id="${id}" paraPrIDRef="${shape}" styleIDRef="0" pageBreak="${breaks}" columnBreak="0" merged="0">${inside}${cache}</hp:p>`
const textP = (text: string) => p(run(t(text)))
const ctrl = (inside: string) => `<hp:ctrl>${inside}</hp:ctrl>`
const list = (inside: string) => `<hp:subList id="" vertAlign="CENTER">${inside}</hp:subList>`

interface CellShape {
  at: [column: number, row: number]
  span?: [columns: number, rows: number]
  height?: number
  name?: string
  header?: number
}
const cell = (
  inside: string,
  { at, span = [1, 1], height = 300, name = '', header = 0 }: CellShape,
) =>
  `<hp:tc name="${name}" header="${header}" borderFillIDRef="3">${list(inside)}<hp:cellAddr colAddr="${at[0]}" rowAddr="${at[1]}"/><hp:cellSpan colSpan="${span[0]}" rowSpan="${span[1]}"/><hp:cellSz width="100" height="${height}"/><hp:cellMargin left="1"/></hp:tc>`
const row = (...cells: string[]) => `<hp:tr>${cells.join('')}</hp:tr>`
const table = (height: number, rows: string[], zones = '') =>
  `<hp:tbl id="5" repeatHeader="1" rowCnt="${rows.length}" colCnt="2"><hp:sz width="200" height="${height}"/><hp:inMargin left="1"/>${zones}${rows.join('')}</hp:tbl>`

const section = (...paragraphs: string[]) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?><hs:sec xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section">${paragraphs.join('')}</hs:sec>`
const hangul = (paragraphs: string, preview = '') =>
  new LinesFile(
    'hwpx',
    packZip([
      { name: 'mimetype', data: 'application/hwp+zip', stored: true },
      { name: 'Contents/header.xml', data: '<hh:head xmlns:hh="urn:h"/>' },
      { name: SECTION, data: section(paragraphs) },
      { name: 'Preview/PrvText.txt', data: preview },
    ]),
  )
const main = (file: LinesFile) => partOf(file.bytes, SECTION)
const body = (file: LinesFile) => /<hs:sec[^>]*>(.*)<\/hs:sec>/s.exec(main(file))![1]
/** a paragraph as it is made: without stored lines */
const made = (text: string, look = 0, options = {}) =>
  p(run(text && t(text), look), { cache: '', ...options })

describe('paragraphs of a Hangul document', () => {
  it('look like the one they come after and have no lines stored', () => {
    const file = hangul(
      p(run('<hp:secPr id=""/>' + ctrl('<hp:colPr id=""/>')) + run(t('제목'), 7), { id: '31210' }) +
        p(run(t('첫째'), 4) + run(t(' 굵게'), 5), { shape: 9 }) +
        textP('끝'),
    )
    const after = file.add('첫째 굵게', '둘째', '셋째 <&')
    expect(body(after)).toBe(
      body(file)!.replace(
        textP('끝'),
        `${made('둘째', 4, { shape: 9 })}${made('셋째 &lt;&amp;', 4, { shape: 9 })}${textP('끝')}`,
      ),
    )
    // the settings of the section and the number of the paragraph stay with the first
    expect(body(file.add('제목', '부제'))).toContain(
      `${lines}</hp:p>${made('부제', 7, { id: '2147483648' })}`,
    )
    expect(file.add('끝', '한 줄\n두 줄\t탭').texts.at(-1)).toBe('한 줄\n두 줄\t탭')
    expect(zipRecords(after.bytes)[0]).toMatchObject({ name: 'mimetype', method: 0 })
    expect(changedParts(file.bytes, after.bytes)).toEqual([SECTION])
  })

  it('are taken out, and stay when something else is in them', () => {
    const file = hangul(textP('하나') + textP('둘') + textP('셋'), '하나\r\n둘\r\n셋\r\n')
    const after = file.remove('하나', '셋')
    expect(body(after)).toBe(textP('둘'))
    // what has gone is not left in the preview either
    expect(partOf(after.bytes, 'Preview/PrvText.txt').trim()).toBe('둘')
    expect(refusalOf(() => file.remove('하나', '둘', '셋'))).toEqual([2, 'last-paragraph'])

    const things: Record<string, string> = {
      section: '<hp:secPr id=""/>',
      columns: ctrl('<hp:colPr id=""/>'),
      picture: '<hp:pic id="1"/>',
      note: ctrl(`<hp:footNote number="1">${list(textP('각주'))}</hp:footNote>`),
      bookmark: ctrl('<hp:bookmark name="a"/>'),
      field: `${ctrl('<hp:fieldBegin id="7" type="CLICK_HERE"/>')}${t('칸')}${ctrl('<hp:fieldEnd beginIDRef="7"/>')}`,
      table: table(300, [row(cell(textP('안'), { at: [0, 0] }))]),
    }
    for (const [name, thing] of Object.entries(things)) {
      const one = hangul(p(run(thing + t('글'))) + textP('뒤'))
      const unit = one.units.find(({ text }) => text.endsWith('글'))!.id
      expect([name, refusalOf(() => one.edit([{ kind: 'remove', unit }]))]).toEqual([
        name,
        [0, 'holds-objects'],
      ])
      const added = body(one.edit([{ kind: 'add', after: unit, texts: ['새 글'] }]))
      expect(added).toBe(body(one)!.replace(textP('뒤'), made('새 글') + textP('뒤')))
    }
  })

  it('hand the page break before them on', () => {
    const paged = hangul(p(run(t('쪽')), { breaks: '1' }) + textP('둘') + textP('끝'))
    expect(body(paged.add('쪽', '새 글'))).toContain(made('새 글'))
    expect(body(paged.remove('쪽'))).toBe(p(run(t('둘')), { breaks: '1' }) + textP('끝'))
    expect(body(paged.remove('쪽', '둘'))).toBe(p(run(t('끝')), { breaks: '1' }))
    const swapped = paged.edit([
      { kind: 'remove', unit: paged.id('쪽') },
      { kind: 'add', after: paged.id('쪽'), texts: ['새 쪽', '그 뒤'] },
    ])
    expect(body(swapped)).toBe(
      made('새 쪽', 0, { breaks: '1' }) + made('그 뒤') + textP('둘') + textP('끝'),
    )
    const column =
      '<hp:p id="0" columnBreak="1"><hp:run charPrIDRef="0"><hp:t>단</hp:t></hp:run></hp:p>'
    const bare = '<hp:p id="0"><hp:run charPrIDRef="0"><hp:t>뒤</hp:t></hp:run></hp:p>'
    expect(body(hangul(column + bare).remove('단'))).toBe(
      bare.replace('id="0"', 'id="0" columnBreak="1"'),
    )
  })

  it('come and go in cells, headers, notes and boxes, not in memos', () => {
    const file = hangul(
      p(
        run(
          ctrl(`<hp:header id="1">${list(textP('머리말'))}</hp:header>`) +
            ctrl(
              `<hp:footNote number="1">${list(textP('각주') + textP('각주 둘'))}</hp:footNote>`,
            ) +
            `<hp:rect id="2"><hp:drawText>${list(textP('상자'))}</hp:drawText></hp:rect>` +
            ctrl(`<hp:hiddenComment>${list(textP('숨은 설명'))}</hp:hiddenComment>`) +
            table(300, [row(cell(textP('칸'), { at: [0, 0] }))]) +
            t('본문'),
        ),
      ),
    )
    const after = file.edit([
      ...['머리말', '각주', '상자', '칸'].map((text) => ({
        kind: 'add' as const,
        after: file.id(text),
        texts: [`${text} 뒤`],
      })),
      { kind: 'remove', unit: file.id('각주 둘') },
    ])
    expect(after.texts).toEqual([
      '머리말',
      '머리말 뒤',
      '각주',
      '각주 뒤',
      '상자',
      '상자 뒤',
      '숨은 설명',
      '칸',
      '칸 뒤',
      '본문',
    ])
    expect(after.units.map(({ where }) => where.area).slice(0, 4)).toEqual([
      'header',
      'header',
      'footnote',
      'footnote',
    ])
    expect(refusalOf(() => file.add('숨은 설명', '글'))).toEqual([0, 'unsupported'])
    for (const text of ['머리말', '상자', '칸']) {
      expect(refusalOf(() => file.remove(text))).toEqual([0, 'last-paragraph'])
    }
  })
})

describe('rows of a Hangul table', () => {
  const zones = `<hp:cellzoneList><hp:cellzone startRowAddr="0" startColAddr="0" endRowAddr="0" endColAddr="1" borderFillIDRef="9"/><hp:cellzone startRowAddr="1" startColAddr="0" endRowAddr="2" endColAddr="1" borderFillIDRef="8"/></hp:cellzoneList>`
  const file = hangul(
    p(
      run(
        table(
          1000,
          [
            row(
              cell(p(run(t('항목'), 2)), { at: [0, 0], header: 1, name: '이름' }),
              cell(p(run(t('금액'), 2)), { at: [1, 0], header: 1 }),
            ),
            row(
              cell(textP('식사') + textP('점심'), { at: [0, 1], height: 400 }),
              cell(textP('10'), { at: [1, 1], height: 400 }),
            ),
            row(cell(p(run('', 6)), { at: [0, 2] }), cell(textP('합계'), { at: [1, 2] })),
          ],
          zones,
        ),
      ),
    ) + textP('뒤'),
  )
  const spots = (one: LinesFile) => ({
    count: /rowCnt="(\d+)"/.exec(main(one))![1],
    height: /<hp:sz width="200" height="(\d+)"/.exec(main(one))![1],
    rows: [...main(one).matchAll(/rowAddr="(\d+)"/g)].map(([, at]) => at).join(''),
    zones: [...main(one).matchAll(/startRowAddr="(\d+)".*?endRowAddr="(\d+)"/g)].map(
      ([, from, to]) => `${from}-${to}`,
    ),
  })

  it('are made like the one they follow, and the table counts them', () => {
    expect(spots(file)).toEqual({
      count: '3',
      height: '1000',
      rows: '001122',
      zones: ['0-0', '1-2'],
    })
    const after = file.addRow('10', '교통', '20')
    expect(spots(after)).toEqual({
      count: '4',
      height: '1400',
      rows: '00112233',
      zones: ['0-0', '1-3'],
    })
    expect(main(after)).toContain(
      `</hp:tr>${row(
        cell(made('교통'), { at: [0, 2], height: 400 }),
        cell(made('20'), { at: [1, 2], height: 400 }),
      )}<hp:tr>`,
    )
    // the paragraph with the table in it is as high as that was
    expect(main(after)).not.toContain(`</hp:tbl></hp:run>${lines}`)
    expect(after.texts).toEqual([
      '이름',
      '항목',
      '금액',
      '식사',
      '점심',
      '10',
      '교통',
      '20',
      '합계',
      '뒤',
    ])

    const head = file.addRow('금액', '가')
    expect(main(head)).toContain(
      row(cell(made('가', 2), { at: [0, 1] }), cell(made('', 2), { at: [1, 1] })),
    )
    expect(spots(head)).toMatchObject({ count: '4', rows: '00112233', zones: ['0-1', '2-3'] })
    expect(head.cells).toContain('1 2:2 - 식사')
    expect(refusalOf(() => file.addRow('10', '1', '2', '3'))).toEqual([0, 'too-many-cells'])
  })

  it('are taken out, first, last and with new ones in one go', () => {
    expect(spots(file.removeRow('식사'))).toEqual({
      count: '2',
      height: '600',
      rows: '0011',
      zones: ['0-0', '1-1'],
    })
    const last = file.removeRow('항목', '합계')
    expect(spots(last)).toEqual({ count: '1', height: '400', rows: '00', zones: ['0-0'] })
    expect(last.texts).toEqual(['식사', '점심', '10', '뒤'])
    expect(refusalOf(() => file.removeRow('항목', '합계', '식사'))).toEqual([2, 'last-row'])
    const both = file.edit([
      { kind: 'remove-row', of: file.id('항목') },
      { kind: 'add-row', like: file.id('합계'), cells: ['끝', '1'] },
      { kind: 'add-row', like: file.id('합계'), cells: ['진짜 끝', '2'] },
      { kind: 'add', after: file.id('점심'), texts: ['저녁'] },
    ])
    expect(both.cells).toEqual([
      '1 1:1 식사',
      '1 1:1 저녁',
      '1 1:1 점심',
      '1 1:2 10',
      '1 2:1 - 합계',
      '1 2:2 합계',
      '1 3:1 끝',
      '1 3:2 1',
      '1 4:1 진짜 끝',
      '1 4:2 2',
    ])
    expect(spots(both)).toMatchObject({ count: '4', height: '1300', rows: '00112233' })
  })

  describe('where a cell reaches over several', () => {
    const merged = hangul(
      p(
        run(
          table(1500, [
            row(cell(textP('머리'), { at: [0, 0], span: [2, 1] })),
            row(
              cell(p(run(t('묶음'), 7)), { at: [0, 1], span: [1, 3], height: 900 }),
              cell(textP('가'), { at: [1, 1] }),
            ),
            row(cell(textP('나'), { at: [1, 2], height: 200 })),
            row(cell(textP('다'), { at: [1, 3], height: 400 })),
            row(cell(textP('라'), { at: [0, 4] }), cell(textP('마'), { at: [1, 4] })),
          ]),
        ),
      ),
    )
    const cellOf = (one: LinesFile, text: string) => {
      const found = [...main(one).matchAll(/<hp:tc .*?<\/hp:tc>/gs)].find(([xml]) =>
        xml.includes(t(text)),
      )![0]
      const value = (name: string) => Number(new RegExp(`${name}="(\\d+)"`).exec(found)![1])
      return [value('rowAddr'), value('rowSpan'), value(' height')]
    }

    it('it grows and shrinks with the rows it reaches over', () => {
      // counted as it is seen: the merged cell is the first of all three
      expect(merged.cells).toEqual([
        '1 1:1 머리',
        '1 2:1 묶음',
        '1 2:2 가',
        '1 3:2 나',
        '1 4:2 다',
        '1 5:1 라',
        '1 5:2 마',
      ])
      expect(cellOf(merged, '묶음')).toEqual([1, 3, 900])
      const inside = merged.addRow('나', '새')
      expect(cellOf(inside, '묶음')).toEqual([1, 4, 1100])
      expect(main(inside)).toContain(row(cell(made('새'), { at: [1, 3], height: 200 })))
      expect(spots(inside)).toMatchObject({ count: '6', height: '1700', rows: '01123455' })
      expect(cellOf(merged.addRow('묶음', '새'), '묶음')).toEqual([1, 4, 1200])
      expect(refusalOf(() => merged.addRow('가', '새', '글'))).toEqual([0, 'too-many-cells'])

      expect(cellOf(merged.removeRow('나'), '묶음')).toEqual([1, 2, 700])
      const alone = merged.removeRow('나', '다')
      expect(cellOf(alone, '묶음')).toEqual([1, 1, 300])
      expect(spots(alone)).toMatchObject({ count: '3', height: '900', rows: '01122' })
      expect(refusalOf(() => merged.removeRow('묶음'))).toEqual([0, 'merged-cells'])
      expect(spots(merged.removeRow('가', '나', '다'))).toMatchObject({
        height: '600',
        rows: '011',
      })
      // a merged cell that moves down takes its address with it
      expect(cellOf(merged.addRow('머리', '새 머리'), '묶음')).toEqual([2, 3, 900])
    })

    it('a row after its last one has a cell of its own like it', () => {
      const after = merged.addRow('다', '새 묶음', '새')
      expect(cellOf(after, '묶음')).toEqual([1, 3, 900])
      expect(main(after)).toContain(
        row(
          cell(made('새 묶음', 7), { at: [0, 4], height: 400 }),
          cell(made('새'), { at: [1, 4], height: 400 }),
        ),
      )
      expect(merged.addRow('다', '', '새').cells).toContain('1 5:1 - 새')
    })
  })

  it('get a text in an empty cell, with the look it has there', () => {
    const [blank] = file.lines.blanks
    expect(blank).toMatchObject({ where: { area: 'table' }, before: file.id('합계') })
    const after = file.edit(
      [{ kind: 'fill', blank: blank!.id, text: '총액' }],
      [file.retext('합계', '30')],
    )
    expect(main(after)).toContain(cell(made('총액', 6), { at: [0, 2] }))
    expect(after.texts.slice(-3)).toEqual(['총액', '30', '뒤'])
  })

  it('go with the names of their cells, also without a text', () => {
    const named = hangul(
      p(
        run(
          table(600, [
            row(cell(textP('위'), { at: [0, 0] })),
            row(cell(p(run('')), { at: [0, 1], name: '칸 이름' })),
          ]),
        ),
      ),
    )
    const { id } = named.lines.blanks[0]!
    expect(named.texts).toContain('칸 이름')
    expect(named.edit([{ kind: 'remove-row', of: id }]).texts).toEqual(['위'])
    const swapped = named.edit([
      { kind: 'remove-row', of: id },
      { kind: 'add-row', like: id, cells: [] },
    ])
    expect(swapped.cells).toEqual(['1 1:1 위', '1 2:1 - end'])
  })

  it('leave a table inside of a cell in its place', () => {
    const inner = table(100, [row(cell(textP('안'), { at: [0, 0], height: 100 }))])
    const nested = hangul(
      p(
        run(
          table(600, [
            row(cell(textP('위'), { at: [0, 0] })),
            row(cell(p(run(inner)) + textP('밖'), { at: [0, 1] })),
          ]),
        ),
      ),
    )
    expect(refusalOf(() => nested.removeRow('밖'))).toEqual([0, 'holds-objects'])
    const after = nested.edit([
      { kind: 'add-row', like: nested.id('위'), cells: ['새'] },
      { kind: 'add-row', like: nested.id('안'), cells: ['안 둘'] },
    ])
    expect(after.cells).toEqual(['1 1:1 위', '1 2:1 새', '1 3:1 밖', '2 1:1 안', '2 2:1 안 둘'])
    expect([...main(after).matchAll(/rowAddr="(\d+)"/g)].map(([, at]) => at)).toEqual([
      '0',
      '1',
      '0',
      '1',
      '2',
    ])
  })
})

describe('the Hangul files of this repository', () => {
  const folder = join(__dirname, '../../hwp/tests/fixtures')
  const files = readdirSync(folder).filter((name) => name.endsWith('.hwpx'))
  beforeAll(async () => {
    const wasm = join(dirname(createRequire(import.meta.url).resolve('@rhwp/core')), 'rhwp_bg.wasm')
    await init({ module_or_path: readFileSync(wasm) })
  })

  it('take a paragraph and a row and open again in the Hangul engine', () => {
    let rows = 0
    for (const name of files) {
      const file = new LinesFile('hwpx', new Uint8Array(readFileSync(join(folder, name))))
      const unit = file.units.find(({ where }) => where.area === 'body')
      const cells = [...file.lines.tables.keys()]
      const edits = [
        ...(unit ? [{ kind: 'add' as const, after: unit.id, texts: ['★ 새 문단'] }] : []),
        ...cells
          .map((like) => ({ kind: 'add-row' as const, like, cells: ['★ 새 줄'] }))
          .filter((edit) => refusalOf(() => file.edit([edit])) === null)
          .slice(-1),
      ]
      if (unit && refusalOf(() => file.edit(edits.slice(0, 1))) !== null) edits.shift()
      if (edits.length === 0) continue
      const after = file.edit(edits)
      rows += edits.filter(({ kind }) => kind === 'add-row').length
      const document = new HwpDocument(after.bytes)
      expect(document.pageCount(), name).toBeGreaterThan(0)
      document.free()
    }
    expect(rows).toBeGreaterThan(5)
  })
})
