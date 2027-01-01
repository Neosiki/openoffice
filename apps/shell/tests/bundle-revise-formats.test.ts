/** Texts changed in files of every kind an AI may change, with all that is around the words */
import { describe, expect, it } from 'vitest'
import { LINE_FORMATS } from '../src/main/projects/bundle/files/lines'
import { readDocument } from '../src/main/projects/bundle/files'
import { pointsFurther } from '../src/main/projects/bundle/revise/outside'
import { revise } from '../src/main/projects/bundle/revise/revise'
import type { Change, DocumentView } from '../src/main/projects/bundle/revise/types'
import { viewOf } from '../src/main/projects/bundle/revise/view'
import { changedParts, partOf } from './helpers/bundle-files'
import { fixture, hangul5, para as hangulPara, recordsIn } from './helpers/bundle-hangul5'
import {
  drawn,
  officeFile,
  para,
  run,
  textPara,
  wordPart,
  XML,
  xmlns,
  type Rel,
} from './helpers/bundle-office'
import { hangulX, workbook } from './helpers/bundle-reader'

const view = async (ext: string, bytes: Uint8Array): Promise<DocumentView> => {
  const read = await viewOf(ext, bytes)
  if ('refused' in read) throw new Error(read.refused)
  return read
}
const texts = (ext: string, bytes: Uint8Array): string[] => {
  const read = readDocument(ext, bytes)
  if ('refused' in read) throw new Error(read.refused)
  return read.units.map(({ text }) => text)
}
/** The new texts by the old ones, all of them at once */
async function changed(
  ext: string,
  base: Uint8Array,
  news: Readonly<Record<string, string>>,
  now = base,
) {
  const { lines } = await view(ext, base)
  const changes = Object.entries(news).map(([was, text]): Change => {
    const line = lines.find((one) => one.text === was)
    if (!line) throw new Error(`no line "${was}" in ${JSON.stringify(lines)}`)
    return { at: line.at, text }
  })
  const result = await revise({ ext, base, now, changes })
  if (result.status !== 'ok') throw new Error(JSON.stringify(result))
  return result
}
const reason = async (ext: string, base: Uint8Array, change: Change): Promise<string> => {
  const result = await revise({ ext, base, now: base, changes: [change] })
  if (result.status !== 'invalid') throw new Error(JSON.stringify({ ...result, after: null }))
  return result.why[0]!.reason
}

const word = (body: string, parts: Record<string, string> = {}, rels: Rel[] = []) =>
  officeFile(
    { 'word/document.xml': wordPart('document', body), ...parts },
    { 'word/document.xml': rels },
  )

describe('a Word file', () => {
  const link = (text: string) => `<w:hyperlink r:id="rL">${run(text)}</w:hyperlink>`

  it('keeps bold words, links and notes around the changed ones', async () => {
    const base = word(
      para(
        run('점심은 '),
        run('도시락', 'b'),
        run('으로 하고 '),
        link('안내문'),
        run('을 봅니다', 'i'),
      ) + textPara('끝'),
      {
        'word/footnotes.xml': wordPart(
          'footnotes',
          `<w:footnote w:id="1">${textPara('각주 13일')}</w:footnote>`,
        ),
      },
      [['rL', 'hyperlink', 'https://example.com/']],
    )
    const { after, made } = await changed('docx', base, {
      '점심은 도시락으로 하고 안내문을 봅니다': '점심은 뷔페로 하고 새 안내문을 꼭 봅니다',
      '각주 13일': '각주 21일',
    })
    const xml = partOf(after, 'word/document.xml')
    expect(xml).toContain(`<w:rPr><w:b/></w:rPr><w:t xml:space="preserve">뷔페</w:t>`)
    expect(xml).toMatch(/<w:hyperlink r:id="rL">.*>안내문<.*<\/w:hyperlink>/)
    expect(xml).toContain('<w:i/></w:rPr><w:t xml:space="preserve">을 꼭 봅니다<')
    expect(changedParts(base, after)).toEqual(['word/document.xml', 'word/footnotes.xml'])
    expect(made.map(({ where }) => where.area)).toEqual(['body', 'footnote'])
  })

  it('takes a blank between two runs that keep none at their edges', async () => {
    const bare = (text: string) => `<w:r><w:t>${text}</w:t></w:r>`
    const base = word(para(bare('문화'), bare('센터')))
    const { after } = await changed('docx', base, { 문화센터: '문화 센터' })
    expect(texts('docx', after)).toEqual(['문화 센터'])
    const bracket = word(para(bare('('), bare('안내)')) + textPara('본문'))
    const both = await changed('docx', bracket, { '(안내)': '(새 안내)', 본문: '새 본문' })
    expect(texts('docx', both.after)).toEqual(['(새 안내)', '새 본문'])
  })

  it('shows dates, memos and chart titles as fixed', async () => {
    const field = (kind: string, text: string) =>
      `<w:fldSimple w:instr="${kind}">${run(text)}</w:fldSimple>`
    const base = word(para(field('DATE', '3월 13일')) + textPara('본문'), {
      'word/comments.xml': wordPart(
        'comments',
        `<w:comment w:id="1">${textPara('메모')}</w:comment>`,
      ),
    })
    const { lines } = await view('docx', base)
    expect(lines.map(({ text, fixed }) => [text, fixed])).toEqual([
      ['3월 13일', 'auto-date'],
      ['본문', undefined],
      ['메모', 'format'],
    ])
    expect(await reason('docx', base, { at: 1, text: '3월 21일' })).toContain('date')
    expect(await reason('docx', base, { at: 3, text: '새 메모' })).toContain('memo')
  })

  it('is refused with tracked changes or hidden text, in either version', async () => {
    const plain = word(textPara('본문'))
    const tracked = word(textPara('본문') + para(`<w:ins w:id="1">${run('더함')}</w:ins>`))
    const label = '[민감정보 가리기] 이름'
    const hiding = hangulX(['본문'], label)
    expect(await viewOf('docx', tracked)).toEqual({ refused: 'tracked' })
    expect(await viewOf('hwpx', hiding)).toEqual({ refused: 'hides' })
    const changes: Change[] = [{ at: 1, text: '새 본문' }]
    for (const [base, now] of [
      [plain, tracked],
      [tracked, plain],
    ] as const) {
      const result = await revise({ ext: 'docx', base, now, changes })
      expect(result).toEqual({ status: 'refused', why: 'tracked' })
    }
    const result = await revise({ ext: 'hwpx', base: hangulX(['본문']), now: hiding, changes })
    expect(result).toEqual({ status: 'refused', why: 'hides' })
  })
})

describe('a Hangul file', () => {
  it('in the zipped form', async () => {
    const lines = ['점심은 도시락으로 합니다', '시민회관', '끝']
    const now = hangulX(['사람이 쓴 문단', lines[0]!, '문화센터', '끝'])
    const { after, made, left } = await changed(
      'hwpx',
      hangulX(lines),
      { [lines[0]!]: '점심은 뷔페로 합니다', 시민회관: '대강당' },
      now,
    )
    expect(texts('hwpx', after)).toEqual([
      '사람이 쓴 문단',
      '점심은 뷔페로 합니다',
      '문화센터',
      '끝',
    ])
    expect(made).toHaveLength(1)
    const take = { at: 3, text: '대강당' }
    expect(left).toEqual([{ where: { area: 'body' }, now: '문화센터', wanted: '대강당', take }])
  })

  it('in the binary form', async () => {
    const base = hangul5([hangulPara('점심은 도시락으로 합니다'), hangulPara('끝')])
    const { after } = await changed('hwp', base, {
      '점심은 도시락으로 합니다': '점심은 뷔페로 합니다',
    })
    expect(texts('hwp', after)).toEqual(['점심은 뷔페로 합니다', '끝'])
    // the line positions stored for the old text are gone, and nothing else
    const tags = (bytes: Uint8Array) => recordsIn(bytes).map(({ tag }) => tag)
    expect(tags(after)).toEqual(tags(base).toSpliced(3, 1))
  })

  it('that Hangul itself wrote', async () => {
    const base = fixture('table-structure.hwp')
    const { lines } = await view('hwp', base)
    const line = lines.find(({ text, fixed }) => !fixed && text.length > 0)!
    const result = await revise({
      ext: 'hwp',
      base,
      now: base,
      changes: [{ at: line.at, text: `${line.text} 더한 말` }],
    })
    if (result.status !== 'ok') throw new Error(JSON.stringify(result))
    expect((await view('hwp', result.after)).lines[line.at - 1]!.text).toBe(`${line.text} 더한 말`)
  })
})

it('a presentation, by its slides', async () => {
  const slide = (...lines: string[]) =>
    `${XML}<p:sld${xmlns('p', 'a')}><p:cSld><p:spTree><p:sp><p:txBody>${lines.map((line) => drawn(line)).join('')}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`
  const deck = (...slides: string[][]) =>
    officeFile(
      {
        'ppt/presentation.xml': `${XML}<p:presentation${xmlns('p', 'r')}><p:sldIdLst>${slides.map((_lines, n) => `<p:sldId id="${256 + n}" r:id="r${n}"/>`).join('')}</p:sldIdLst></p:presentation>`,
        ...Object.fromEntries(
          slides.map((lines, n) => [`ppt/slides/slide${n + 1}.xml`, slide(...lines)]),
        ),
      },
      {
        'ppt/presentation.xml': slides.map((_lines, n): Rel => [
          `r${n}`,
          'slide',
          `slides/slide${n + 1}.xml`,
        ]),
      },
    )
  const base = deck(['일정', '3월 13일'], ['장소', '시민회관'])
  // a slide in front moves the number of every other one
  const now = deck(['사람이 넣은 쪽'], ['일정', '3월 13일'], ['장소', '시민회관'])
  const { after, made } = await changed('pptx', base, { 시민회관: '문화센터' }, now)
  expect(texts('pptx', after)).toEqual(['사람이 넣은 쪽', '일정', '3월 13일', '장소', '문화센터'])
  expect(made[0]!.where).toEqual({ area: 'slide', slide: 3 })
})

describe('a Markdown file', () => {
  const base = Buffer.from(
    '# 계획\n\n점심은 **도시락**이고 [안내](https://example.com/a?b=1)를 봅니다.\n- 문의: `코드` 참고\n',
  )

  it('keeps addresses, which the AI sees as one sign', async () => {
    const { lines } = await view('md', base)
    expect(lines[1]!.text).toBe('점심은 **도시락**이고 [안내](\ufffc)를 봅니다.')
    const { after, made } = await changed('md', base, {
      [lines[1]!.text]: '점심은 **뷔페**이고 새 [안내](\ufffc)를 봅니다.',
    })
    expect(Buffer.from(after).toString()).toBe(
      '# 계획\n\n점심은 **뷔페**이고 새 [안내](https://example.com/a?b=1)를 봅니다.\n- 문의: `코드` 참고\n',
    )
    expect(made).toHaveLength(1)
  })

  it('takes no new address, and loses none', async () => {
    const { lines } = await view('md', base)
    const { at } = lines[1]!
    expect(await reason('md', base, { at, text: '점심은 뷔페입니다.' })).toContain('\ufffc')
    expect(await reason('md', base, { at: 1, text: '# 계획 \ufffc' })).toContain('cannot be added')
    for (const text of [
      '# 계획 ![그림](https://example.com/x.png)',
      '# 계획 https://example.com/',
      '# 계획 <img src="//example.com/x">',
      '# `계획`',
    ]) {
      expect(await reason('md', base, { at: 1, text }), text).toContain('cannot write')
    }
  })

  it('names the change that does not fit among others that do', async () => {
    const { lines } = await view('md', base)
    const result = await revise({
      ext: 'md',
      base,
      now: base,
      changes: [
        { at: 1, text: '# 새 계획' },
        { at: 1, text: '# 실행 계획' },
        { at: 2, text: lines[1]!.text.replace('안내', 'www.example.com') },
        { at: 3, text: '- 문의: <b>전화</b> \ufffc 참고' },
      ],
    })
    if (result.status !== 'invalid') throw new Error(result.status)
    expect(result.why.map(({ change }) => change)).toEqual([2, 3])
  })
})

describe('a workbook', () => {
  const base = workbook({ 표: { A1: '점심', B1: '도시락', A2: '금액', B2: 5000 } })

  it('has its texts changed and says how its numbers are', async () => {
    const { after, made } = await changed('xlsx', base, { 도시락: '뷔페' })
    expect(texts('xlsx', after)).toContain('뷔페')
    expect(made[0]).toMatchObject({
      where: { area: 'cell', sheet: '표', cell: 'B1' },
      mark: { now: '뷔페', sheet: '표', cell: 'B1' },
    })
    const { lines } = await view('xlsx', base)
    const { at } = lines.find(({ text }) => text === '5000')!
    const number = await revise({ ext: 'xlsx', base, now: base, changes: [{ at, text: '6000' }] })
    expect(number).toMatchObject({ status: 'ok', made: [{ was: '5000', now: '6000' }] })
  })

  it('has no lines that are added by their number', async () => {
    expect(LINE_FORMATS.has('xlsx')).toBe(false)
    for (const change of [{ after: 2, add: ['가'] }, { remove: 2 }, { removeRow: 2 }] as Change[]) {
      expect(await reason('xlsx', base, change)).toContain('neither added nor removed')
    }
  })

  it('needs the command for a formula', async () => {
    const changes: Change[] = [{ sheet: '표', cell: 'B3', value: '=B2*2' }]
    expect(await revise({ ext: 'xlsx', base, now: base, changes })).toEqual({
      status: 'check-failed',
      why: 'the command is needed',
    })
  })
})

describe('what points outside of a file', () => {
  const plain = word(textPara('본문'))

  it('may stay or go, but not be more', () => {
    const one = word(textPara('본문'), {}, [['rL', 'hyperlink', 'https://example.com/']])
    const two = word(textPara('본문'), {}, [
      ['rL', 'hyperlink', 'https://example.com/'],
      ['rM', 'image', 'https://example.com/'],
    ])
    expect(pointsFurther('docx', plain, plain)).toBe(false)
    expect(pointsFurther('docx', plain, one)).toBe(true)
    expect(pointsFurther('docx', one, two)).toBe(true)
    expect(pointsFurther('docx', two, one)).toBe(false)
  })

  it('is a field of Word or Hangul, too', () => {
    const field = word(para('<w:r><w:instrText> INCLUDEPICTURE "x" </w:instrText></w:r>'))
    const page = word(para('<w:r><w:instrText> PAGE </w:instrText></w:r>'))
    expect(pointsFurther('docx', plain, field)).toBe(true)
    expect(pointsFurther('docx', plain, page)).toBe(false)
  })

  it('is an address in Markdown, and no path beside the file', () => {
    const md = (text: string) => Buffer.from(text)
    expect(pointsFurther('md', md('가'), md('![](//a.example/x.png)'))).toBe(true)
    expect(pointsFurther('md', md('가'), md('<a@b.example>'))).toBe(true)
    expect(pointsFurther('md', md('가'), md('![](그림/x.png)'))).toBe(false)
  })
})
