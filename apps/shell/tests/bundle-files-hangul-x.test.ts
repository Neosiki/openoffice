/**
 * Hangul files in the zipped form (.hwpx) read as paragraphs and changed in place. The line
 * positions stored for a paragraph go with its old text, and so does the preview other
 * programs show without opening the file.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import init, { HwpDocument } from '@rhwp/core'
import { beforeAll, describe, expect, it } from 'vitest'
import { editHangulX, readHangulX } from '../src/main/projects/bundle/files/hangul-x'
import { changeValue, editsOf, placesOf, textOfFile } from './helpers/bundle-edits'
import {
  changedParts,
  markupOf,
  packZip,
  partOf,
  zipRecords,
  type PackedEntry,
} from './helpers/bundle-files'
import { chartPart } from './helpers/bundle-office'

const hangul = { read: readHangulX, edit: editHangulX }
const WAS = '3월 13일'
const NOW = '3월 21일'
const HP = 'http://www.hancom.co.kr/hwpml/2011/paragraph'

const lines =
  '<hp:linesegarray><hp:lineseg textpos="0" vertpos="0" horzsize="42520" flags="393216"/></hp:linesegarray>'
const run = (inside: string, look = 0) => `<hp:run charPrIDRef="${look}">${inside}</hp:run>`
const t = (text: string) => `<hp:t>${text}</hp:t>`
const para = (...inside: string[]) =>
  `<hp:p id="0" paraPrIDRef="0">${inside.join('')}${lines}</hp:p>`
const textPara = (text: string) => para(run(t(text)))
const list = (...paragraphs: string[]) =>
  `<hp:subList id="" vertAlign="TOP">${paragraphs.join('')}</hp:subList>`
const control = (inside: string) => `<hp:ctrl>${inside}</hp:ctrl>`
const cell = (...paragraphs: string[]) =>
  `<hp:tc name="" header="0">${list(...paragraphs)}<hp:cellAddr colAddr="0" rowAddr="0"/></hp:tc>`
const table = (...rows: string[][]) =>
  `<hp:tbl id="1" rowCnt="${rows.length}">${rows.map((cells) => `<hp:tr>${cells.join('')}</hp:tr>`).join('')}</hp:tbl>`
const box = (...paragraphs: string[]) =>
  `<hp:rect id="2"><hp:drawText lastWidth="1" name="">${list(...paragraphs)}</hp:drawText><hp:shapeComment>사각형 ${WAS}</hp:shapeComment></hp:rect>`
const field = (
  type: string,
  inside: string,
  { name = '', id = '7', parameters = '', about = '' } = {},
) =>
  `${control(`<hp:fieldBegin id="${id}" type="${type}" name="${name}">${parameters}${about}</hp:fieldBegin>`)}${inside}${control(`<hp:fieldEnd beginIDRef="${id}"/>`)}`
const command = (text: string) =>
  `<hp:parameters cnt="1"><hp:stringParam name="Command">${text}</hp:stringParam></hp:parameters>`

const section = (...paragraphs: string[]) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?><hs:sec xmlns:hp="${HP}" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section">${paragraphs.join('')}</hs:sec>`

function file(
  sections: string[],
  {
    head = '',
    preview = '',
    settings = '',
    more = [],
  }: { head?: string; preview?: string; settings?: string; more?: PackedEntry[] } = {},
) {
  return packZip([
    { name: 'mimetype', data: 'application/hwp+zip', stored: true },
    { name: 'version.xml', data: '<hv:HCFVersion xmlns:hv="urn:v"/>' },
    {
      name: 'Contents/header.xml',
      data: `<hh:head xmlns:hh="urn:h"><hh:refList>${head}<hh:styles><hh:style name="${WAS}"/></hh:styles></hh:refList></hh:head>`,
    },
    ...sections.map((data, n) => ({ name: `Contents/section${n}.xml`, data })),
    { name: 'BinData/image1.png', data: Uint8Array.from({ length: 300 }, (_, n) => (n * 7) % 256) },
    { name: 'Preview/PrvText.txt', data: preview },
    {
      name: 'settings.xml',
      data: `<ha:HWPApplicationSetting xmlns:ha="urn:a">${settings}</ha:HWPApplicationSetting>`,
    },
    { name: 'META-INF/manifest.xml', data: '<odf:manifest xmlns:odf="urn:o"/>' },
    ...more,
  ])
}

const read = (bytes: Uint8Array) => textOfFile(hangul, bytes)
const texts = (bytes: Uint8Array) => read(bytes).units.map((unit) => unit.text)

const everywhere = () =>
  file(
    [
      section(
        para(run('<hp:secPr id=""/>'), run(t(`일시: 2027년 ${WAS}(토)`))),
        para(run(t('신청은 3월 ')), run(t('13'), 1), run(t('일까지'))),
        para(
          run(
            control(
              `<hp:header id="1" applyPageType="BOTH">${list(textPara(`머리말 ${WAS}`))}</hp:header>`,
            ) +
              control(
                `<hp:footer id="2" applyPageType="BOTH">${list(textPara(`꼬리말 ${WAS}`))}</hp:footer>`,
              ) +
              t('각주가 달린 문단') +
              control(`<hp:footNote number="1">${list(textPara(`각주 ${WAS}`))}</hp:footNote>`) +
              control(`<hp:endNote number="1">${list(textPara(`미주 ${WAS}`))}</hp:endNote>`),
          ),
        ),
        para(
          run(
            table(
              [cell(textPara('날짜')), cell(textPara(`2027년 ${WAS}`))],
              [
                cell(textPara('비고')),
                cell(para(run(table([cell(textPara('안쪽')), cell(textPara(`안쪽 ${WAS}`))])))),
              ],
            ),
          ),
        ),
        para(run(box(textPara(`글상자 ${WAS}`)) + t('글상자가 든 문단'))),
        para(
          run(
            field('MEMO', t(`메모가 달린 ${WAS}`), {
              parameters: command(`MEMO/${WAS}`),
              about: list(textPara(`메모 ${WAS}`)),
            }),
          ),
        ),
        para(
          run(
            control(`<hp:hiddenComment>${list(textPara(`숨은 설명 ${WAS}`))}</hp:hiddenComment>`),
          ),
        ),
        para(
          run(
            field('CLICK_HERE', t(`누름틀 ${WAS}`), {
              name: `이름 ${WAS}`,
              parameters: command(`안내 ${WAS}`),
            }),
          ),
        ),
        para(
          run(
            field('HYPERLINK', t(`${WAS} 안내 보기`), {
              parameters: command(`https://a.b/${WAS}`),
            }),
          ),
        ),
        para(run(control(`<hp:bookmark name="책갈피 ${WAS}"/>`) + t('책갈피가 있는 문단'))),
      ),
      section(textPara(`둘째 구역 ${WAS}`)),
    ],
    {
      preview: `일시: 2027년 ${WAS}(토)\r\n신청은 ${WAS}까지\r\n각주가 달린 문단\r\n<날짜><2027년 ${WAS}>\r\n<비고><<안쪽><안쪽 ${WAS}>>\r\n<글상자 ${WAS}>글상자가 든 문단\r\n메모가 달린 ${WAS}\r\n`,
      more: [
        {
          name: 'Contents/masterpage0.xml',
          data: `<?xml version="1.0"?><masterPage xmlns:hp="${HP}" type="BOTH">${list(textPara(`바탕쪽 ${WAS}`))}</masterPage>`,
        },
        {
          name: 'Chart/chart1.xml',
          data: chartPart({
            title: [`${WAS} 예산`],
            name: ['Sheet1!$B$1', '예산'],
            headings: ['Sheet1!$A$2:$A$3', WAS, '합계'],
            numbers: ['Sheet1!$B$2:$B$3', 'General', '1', '2'],
          }),
        },
      ],
    },
  )

const EDITABLE = [
  `body: 일시: 2027년 ${WAS}(토)`,
  `body: 신청은 ${WAS}까지`,
  `header: 머리말 ${WAS}`,
  `footer: 꼬리말 ${WAS}`,
  `footnote: 각주 ${WAS}`,
  `endnote: 미주 ${WAS}`,
  `table: 2027년 ${WAS}`,
  `table: 안쪽 ${WAS}`,
  `textbox: 글상자 ${WAS}`,
  `body: 메모가 달린 ${WAS}`,
  `comment: 메모 ${WAS}`,
  `comment: 숨은 설명 ${WAS}`,
  `body: 누름틀 ${WAS}`,
  `body: ${WAS} 안내 보기`,
  `body: 둘째 구역 ${WAS}`,
  `master: 바탕쪽 ${WAS}`,
  `chart: ${WAS} 예산`,
]
const SHOWN = [
  `field: 이름 ${WAS} [field]`,
  `field: 책갈피 ${WAS} [field]`,
  `chart: ${WAS} [chart-data]`,
]

/** the tags of a section without the stored line positions */
const withoutLines = (xml: string) =>
  markupOf(xml.replace(/<hp:linesegarray>.*?<\/hp:linesegarray>/gs, ''))

describe('a value anywhere in a Hangul file', () => {
  it('is found once in each place, with where it stands', () => {
    const found = read(everywhere())
    expect(placesOf(found, WAS).sort()).toEqual([...EDITABLE, ...SHOWN].sort())
    expect(found.tracked).toBe(false)
    const labels = Object.fromEntries(found.units.map(({ text, rowLabel }) => [text, rowLabel]))
    expect(labels[`2027년 ${WAS}`]).toBe('날짜')
    expect(labels[`안쪽 ${WAS}`]).toBe('안쪽')
    expect(labels['안쪽']).toBe('비고')
    expect(labels[`글상자 ${WAS}`]).toBeUndefined()
  })

  it('is changed in every place that can change, and nothing but its characters is', () => {
    const before = everywhere()
    const after = changeValue(hangul, before, WAS, NOW)
    expect(placesOf(read(after), NOW).sort()).toEqual(
      EDITABLE.map((place) => place.replace(WAS, NOW)).sort(),
    )
    expect(placesOf(read(after), WAS).sort()).toEqual([...SHOWN].sort())
    expect(changedParts(before, after)).toEqual([
      'Contents/section0.xml',
      'Contents/section1.xml',
      'Preview/PrvText.txt',
      'Contents/masterpage0.xml',
      'Chart/chart1.xml',
    ])
    for (const name of [
      'Contents/section0.xml',
      'Contents/section1.xml',
      'Contents/masterpage0.xml',
    ]) {
      expect(withoutLines(partOf(after, name)), name).toEqual(withoutLines(partOf(before, name)))
    }
    expect(partOf(after, 'Contents/section0.xml')).toContain(
      `${run(t('신청은 3월 '))}${run(t('21'), 1)}${run(t('일까지'))}`,
    )
    expect(partOf(after, 'Contents/section0.xml')).toContain(`사각형 ${WAS}`)
    expect(zipRecords(after)[0]).toMatchObject({ name: 'mimetype', method: 0 })
  })

  it('drops the stored lines of the paragraphs that change, and no others', () => {
    const before = everywhere()
    const count = (bytes: Uint8Array) =>
      partOf(bytes, 'Contents/section0.xml').split('<hp:linesegarray>').length - 1
    const { units } = read(before)
    for (const place of [`2027년 ${WAS}`, `메모 ${WAS}`, `글상자 ${WAS}`]) {
      const unit = units.find(({ text }) => text === place)!
      const after = editHangulX(before, editsOf([unit], WAS, NOW), [])
      expect(count(after)).toBe(count(before) - 1)
      expect(partOf(after, 'Contents/section0.xml')).toContain(
        `${run(t(place.replace(WAS, NOW)))}</hp:p>`,
      )
    }
  })

  it('is changed in one place without any other text moving', () => {
    const before = everywhere()
    const { units } = read(before)
    for (const unit of units.filter(({ text, editable }) => editable && text.includes(WAS))) {
      const now = read(editHangulX(before, editsOf([unit], WAS, NOW), [])).units
      expect(now.filter((other, n) => other.text !== units[n]!.text)).toEqual([
        { ...unit, text: unit.text.replace(WAS, NOW) },
      ])
    }
  })
})

describe('the preview of a Hangul file', () => {
  const previewOf = (bytes: Uint8Array) => partOf(bytes, 'Preview/PrvText.txt')

  it('follows every change in what it shows', () => {
    const before = everywhere()
    const after = changeValue(hangul, before, WAS, NOW)
    expect(previewOf(after)).toBe(previewOf(before).replaceAll(WAS, NOW))
  })

  it('changes only the line that belongs to the paragraph changed', () => {
    const before = file(
      [section(textPara(`가 ${WAS}`), textPara(`나 ${WAS}`), textPara(`가 ${WAS}`))],
      {
        preview: `가 ${WAS}\r\n나 ${WAS}\r\n가 ${WAS}\r\n`,
      },
    )
    const third = read(before).units[2]!
    const after = editHangulX(before, editsOf([third], WAS, NOW), [])
    expect(previewOf(after)).toBe(`가 ${WAS}\r\n나 ${WAS}\r\n가 ${NOW}\r\n`)
  })

  it('may be cut short, spaced another way, old or missing', () => {
    // Hangul cuts it after 1,022 characters, here in the middle of the number
    const long = `${'가나다라 '.repeat(203)}가나 ${WAS}까지`
    const cut = file([section(textPara(long))], { preview: long.slice(0, 1022) })
    expect(previewOf(cut).slice(-4)).toBe('3월 1')
    expect(previewOf(changeValue(hangul, cut, WAS, NOW))).toBe(
      long.replace(WAS, NOW).slice(0, 1022),
    )
    const spaced = file(
      [
        section(
          para(run(`<hp:t>2027년<hp:lineBreak/>3월<hp:fwSpace/>13일<hp:tab width="1"/>끝</hp:t>`)),
        ),
      ],
      { preview: '2027년3월 13일 끝\r\n' },
    )
    const [unit] = read(spaced).units
    expect(unit!.text).toBe('2027년\n3월\u200713일\t끝')
    const after = editHangulX(
      spaced,
      [{ unitId: unit!.id, start: 6, end: 12, text: '4월\u20071일' }],
      [],
    )
    expect(previewOf(after)).toBe('2027년4월 1일 끝\r\n')
    const old = file([section(textPara(WAS))], { preview: '다른 글\r\n' })
    expect(changedParts(old, changeValue(hangul, old, WAS, NOW))).toEqual(['Contents/section0.xml'])
    const none = packZip([
      { name: 'mimetype', data: 'application/hwp+zip', stored: true },
      { name: 'Contents/section0.xml', data: section(textPara(WAS)) },
    ])
    expect(texts(changeValue(hangul, none, WAS, NOW))).toEqual([NOW])
  })

  it('keeps the encoding it came in', () => {
    const preview = Buffer.from(`${WAS}\r\n`, 'utf16le')
    const before = packZip([
      { name: 'Contents/section0.xml', data: section(textPara(WAS)) },
      { name: 'Preview/PrvText.txt', data: preview },
    ])
    const after = changeValue(hangul, before, WAS, NOW)
    expect(zipRecords(after)[1]!.content.toString('utf16le')).toBe(`${NOW}\r\n`)
  })
})

describe('text Hangul treats in a way of its own', () => {
  it('leaves out what a tracked change deleted, over runs and paragraphs', () => {
    const before = file([
      section(
        para(
          run(`<hp:t>남은 <hp:deleteBegin Id="1" TcId="1"/>지운 ${WAS}</hp:t>`),
          run(
            `<hp:t>${WAS}<hp:deleteEnd Id="1" TcId="1" paraend="0"/><hp:insertBegin Id="2" TcId="2"/>넣은 ${WAS}<hp:insertEnd Id="2" TcId="2" paraend="0"/></hp:t>`,
          ),
        ),
        para(run(`<hp:t>둘째<hp:deleteBegin Id="3" TcId="3"/> 지움</hp:t>`)),
        textPara(`지운 문단 ${WAS}`),
        para(run(`<hp:t>끝<hp:deleteEnd Id="3" TcId="3" paraend="0"/> ${WAS}</hp:t>`)),
      ),
    ])
    expect(texts(before)).toEqual([`남은 넣은 ${WAS}`, '둘째', ` ${WAS}`])
    expect(read(before).tracked).toBe(true)
    const after = partOf(changeValue(hangul, before, WAS, NOW), 'Contents/section0.xml')
    expect(after).toContain(`지운 ${WAS}</hp:t>`)
    expect(after).toContain(`넣은 ${NOW}<hp:insertEnd`)
  })

  it('says a file is tracked when recording is on or a record is left', () => {
    const tracked = (head: string, body = textPara('글')) => {
      const config = head.startsWith('<hh:trackch') ? head : ''
      const bytes = file([section(body)], { head: config ? '' : head })
      if (!config) return read(bytes).tracked
      const records = zipRecords(bytes).map(({ name, content }) => ({
        name,
        data: name.endsWith('header.xml')
          ? content.toString().replace('</hh:head>', `${config}</hh:head>`)
          : content,
      }))
      return read(packZip(records)).tracked
    }
    expect(tracked('<hh:trackchageConfig flags="56"/>')).toBe(false)
    // Hangul writes 57 while it records; 60 is in files that do not record, and hold no change
    expect(tracked('<hh:trackchageConfig flags="60"/>')).toBe(false)
    expect(tracked('<hh:trackchageConfig flags="57"/>')).toBe(true)
    expect(
      tracked(
        '<hh:trackChanges itemCnt="1"><hh:trackChange type="Insert" id="1"/></hh:trackChanges>',
      ),
    ).toBe(true)
    expect(tracked('', textPara('글').replace('<hp:p ', '<hp:p paraTcId="3" '))).toBe(true)
    expect(tracked('')).toBe(false)
  })

  it('does not change what Hangul works out: sums, dates, summaries', () => {
    const before = file([
      section(
        para(
          run(
            t('합계 ') + field('FORMULA', t('1,250,000원'), { parameters: command('=SUM(ABOVE)') }),
          ),
        ),
        para(run(t('오늘 ') + field('DATE', t(WAS)) + t(' 뒤'))),
        para(run(field('SUMMERY', t(`저장 ${WAS}`), { parameters: command('$modifiedtime') }))),
        para(run(field('SUMMERY', t('제목'), { parameters: command('$title') }))),
        para(run(field('CROSSREF', t(`참조 ${WAS}`)))),
        para(run(field('USER_INFO', t('홍길동')))),
      ),
    ])
    expect(read(before).units.map(({ text, manual }) => [text, manual])).toEqual([
      ['합계 ', undefined],
      ['1,250,000원', 'field'],
      ['오늘  뒤', undefined],
      [WAS, 'auto-date'],
      [`저장 ${WAS}`, 'auto-date'],
      ['제목', 'field'],
      [`참조 ${WAS}`, undefined],
      ['홍길동', 'field'],
    ])
  })

  it('reads the words drawn, set over others or in a form, and says which stay', () => {
    const before = file([
      section(
        para(
          run(
            `<hp:textart text="글맵시 ${WAS}"/><hp:equation id="1"><hp:script>x=13</hp:script></hp:equation>`,
          ),
        ),
        para(
          run(
            `${t('앞 ')}<hp:dutmal posType="TOP"><hp:mainText>본말</hp:mainText><hp:subText>덧말 ${WAS}</hp:subText></hp:dutmal><hp:compose composeText="3"/>${t(' 뒤')}`,
          ),
        ),
        para(
          run(
            `<hp:btn caption="단추 ${WAS}"/><hp:comboBox><hp:listItem displayText="고를 ${WAS}" value="1"/></hp:comboBox><hp:edit name="Edit"><hp:text>적은 ${WAS}</hp:text></hp:edit>${control('<hp:indexmark><hp:firstKey>찾아보기</hp:firstKey></hp:indexmark>')}`,
          ),
        ),
        para(run(table([cell(textPara('칸')).replace('name=""', `name="칸 이름 ${WAS}"`)]))),
      ),
    ])
    expect(read(before).units.map(({ where, text, manual }) => [where.area, text, manual])).toEqual(
      [
        ['textbox', `글맵시 ${WAS}`, 'field'],
        ['body', 'x=13', 'formula'],
        ['body', `덧말 ${WAS}`, undefined],
        ['field', '3', 'field'],
        ['body', '앞 본말 뒤', undefined],
        ['field', `단추 ${WAS}`, 'field'],
        ['field', `고를 ${WAS}`, 'field'],
        ['body', `적은 ${WAS}`, undefined],
        ['field', '찾아보기', 'field'],
        ['field', `칸 이름 ${WAS}`, 'field'],
        ['table', '칸', undefined],
      ],
    )
  })

  it('goes by the names of elements, whatever prefix a program writes', () => {
    const other = section(textPara(WAS)).replaceAll('hp:', 'ns1:').replaceAll('hs:', 'ns0:')
    const before = file([other])
    const after = changeValue(hangul, before, WAS, NOW)
    expect(texts(after)).toEqual([NOW])
    expect(partOf(after, 'Contents/section0.xml')).not.toContain('linesegarray')
  })

  it('refuses typed values and edits of what is only shown', () => {
    const before = file([section(para(run(field('DATE', t(WAS)))))])
    expect(() => editHangulX(before, editsOf(read(before).units, WAS, NOW), [])).toThrow()
    expect(() => editHangulX(before, [], [{ unitId: '0', number: 1 }])).toThrow()
  })
})

describe('a Hangul file that is not to be read', () => {
  const refused = (bytes: Uint8Array) => {
    const result = readHangulX(bytes)
    return 'refused' in result ? result.refused : null
  }
  const fixtures = join(__dirname, '../../hwp/tests/fixtures')

  it('is refused with the reason', () => {
    const locked = join(__dirname, '../../mobile/src-tauri/tests/fixtures/hwp-password')
    expect(refused(readFileSync(join(locked, 'memo.app-locked.hwpx')))).toBe('password')
    expect(refused(readFileSync(join(locked, 'memo.engine-locked.hwpx')))).toBe('password')
    const body = [section(textPara('글'))]
    expect(
      refused(file(body, { settings: '<ha:docdistribute key="1" nocopy="1" noprint="1"/>' })),
    ).toBe('distribution')
    expect(refused(file(body, { more: [{ name: 'META-INF/signatures.xml', data: '<a/>' }] }))).toBe(
      'signed',
    )
    expect(refused(file(body))).toBeNull()
    expect(refused(file([]))).toBe('damaged')
    expect(refused(file(['<hs:sec><hp:p></hs:sec>']))).toBe('damaged')
    expect(refused(Buffer.from('HWP Document File V3.00'))).toBe('damaged')
  })

  it('tells a binary Hangul file under this name apart by its own mark', () => {
    const plain = new Uint8Array(readFileSync(join(fixtures, 'memo.hwp')))
    expect(refused(plain)).toBe('unsupported')
    const at = Buffer.from(plain).indexOf('HWP Document File') + 36
    const marked = (bit: number) => {
      const bytes = plain.slice()
      bytes[at] = bytes[at]! | bit
      return bytes
    }
    expect(refused(marked(2))).toBe('password')
    expect(refused(marked(4))).toBe('distribution')
  })

  it('is never an exception, wherever the file is cut or wrong', () => {
    const whole = everywhere()
    for (let at = 0; at < whole.length; at += 37) {
      expect(() => readHangulX(whole.subarray(0, at))).not.toThrow()
      const broken = whole.slice()
      broken[at] = broken[at]! ^ 0x55
      expect(() => readHangulX(broken)).not.toThrow()
    }
  })
})

describe('the Hangul files of this repository', () => {
  const folder = join(__dirname, '../../hwp/tests/fixtures')
  const files = readdirSync(folder).filter((name) => name.endsWith('.hwpx'))
  beforeAll(async () => {
    const wasm = join(dirname(createRequire(import.meta.url).resolve('@rhwp/core')), 'rhwp_bg.wasm')
    await init({ module_or_path: readFileSync(wasm) })
  })

  it('read, take one changed character and open again in the Hangul engine', () => {
    expect(files.length).toBeGreaterThan(30)
    for (const name of files) {
      const before = new Uint8Array(readFileSync(join(folder, name)))
      const { units } = read(before)
      const unit = units.filter(({ editable }) => editable).at(-1)
      if (!unit) continue
      const at = unit.text.search(/\S/)
      const after = editHangulX(
        before,
        [{ unitId: unit.id, start: at, end: at + 1, text: '★' }],
        [],
      )
      expect(
        read(after)
          .units.filter((other, n) => other.text !== units[n]!.text)
          .map(({ id }) => id),
        name,
      ).toEqual([unit.id])
      const was = new HwpDocument(before)
      const now = new HwpDocument(after)
      expect(now.getSectionCount(), name).toBe(was.getSectionCount())
      expect(now.pageCount(), name).toBeGreaterThan(0)
      was.free()
      now.free()
    }
  })
})
