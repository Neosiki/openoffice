/** Markdown and text files read line by line, with addresses, tags and code kept out of reach */
import { describe, expect, it } from 'vitest'
import {
  editMarkdown,
  editPlain,
  readMarkdown,
  readPlain,
} from '../src/main/projects/bundle/files/plain'
import { changeValue, editsOf, placesOf, textOfFile } from './helpers/bundle-edits'

const markdown = { read: readMarkdown, edit: editMarkdown }
const plain = { read: readPlain, edit: editPlain }
const WAS = '3월 13일'
const NOW = '3월 21일'

const read = (source: string | Uint8Array, format = markdown) =>
  textOfFile(format, typeof source === 'string' ? Buffer.from(source) : source)
/** every line, with a `#` for each character that is not text, and code on its own */
const lines = (source: string) =>
  read(source).units.map(({ text, manual }) =>
    manual ? `[${text}]` : text.replaceAll('\ufffc', '#'),
  )
const change = (source: string, was = WAS, now = NOW, format = markdown) =>
  Buffer.from(changeValue(format, Buffer.from(source), was, now)).toString()

const NOTES = [
  '\ufeff---',
  `title: ${WAS} 행사`,
  '---',
  '',
  `# ${WAS} 안내`,
  `- 신청은 **3월** ${WAS}까지 [${WAS} 양식](files/${WAS}.hwp "${WAS} 양식")`,
  `![${WAS}](<그림/${WAS}.png>) <a title="${WAS}">${WAS}</a> <https://a.b/${WAS.replace(' ', '')}>`,
  `| 날짜 | ${WAS} |`,
  '```js',
  `const day = "${WAS}"`,
  '```',
  `명령은 \`run ${WAS}\`이고 https://a.b/3월13일/x 를 본다 <!-- ${WAS} -->`,
  '',
  `[양식]: files/3월13일.hwp "${WAS}"`,
  `끝 ${WAS}`,
].join('\r\n')

describe('a value anywhere in a Markdown file', () => {
  it('is found in the lines and in code, not in addresses and tags', () => {
    expect(placesOf(read(NOTES), WAS).map((place) => place.replaceAll('\ufffc', '#'))).toEqual([
      `body: title: ${WAS} 행사`,
      `body: # ${WAS} 안내`,
      `body: - 신청은 **3월** ${WAS}까지 [${WAS} 양식](${'#'.repeat(16)} "${WAS} 양식")`,
      `body: ![${WAS}](<${'#'.repeat(13)}>) ${'#'.repeat(18)}${WAS}#### ${'#'.repeat(19)}`,
      `body: | 날짜 | ${WAS} |`,
      `code: const day = "${WAS}" [code]`,
      `code: \`run ${WAS}\` [code]`,
      `code: <!-- ${WAS} --> [code]`,
      `body: [양식]: ${'#'.repeat(15)} "${WAS}"`,
      `body: 끝 ${WAS}`,
    ])
  })

  it('is changed there with every other character as it was', () => {
    const after = change(NOTES)
    expect(after.split('\r\n')).toEqual(
      NOTES.split('\r\n').map((line, n) => {
        if (n === 5) return line.replaceAll(WAS, NOW).replace(`files/${NOW}`, `files/${WAS}`)
        if (n === 6) {
          return `![${NOW}](<그림/${WAS}.png>) <a title="${WAS}">${NOW}</a> <https://a.b/3월13일>`
        }
        return n >= 8 && n <= 11 ? line : line.replaceAll(WAS, NOW)
      }),
    )
  })
})

describe('what is no text in a line', () => {
  it('stands as placeholders of the same length', () => {
    for (const [source, wanted] of [
      ['[a](b) [c](d(e)f) [g]( <h i> )', '[a](#) [c](#####) [g]( <###> )'],
      ['[![그림](a.png)](b.html)', '[![그림](#####)](######)'],
      ['[가](나 다.pdf) [라](마 바)', '[가](#######) [라](마 바)'],
      ['f(x](y) \\[a](b)', 'f(x](y) \\[a](b)'],
      ['www.a.kr/x). (http://b.c/(d)) xhttp://e', '##########). (##############) xhttp://e'],
      [
        'me <me@a.kr> 1 < 2 > 1 <b class="x>y">가</b><br/>',
        'me ######### 1 < 2 > 1 ###############가#########',
      ],
      ['[http://a.b/1][v1] me@a2.kr, 3@', '[############][v1] ########, 3@'],
      ['> [a]: <b c>', '> [a]: #####'],
      ['[^1]: 주석 글', '[^1]: 주석 글'],
    ]) {
      expect(lines(source!), source).toEqual([wanted])
    }
  })

  it('goes on over lines, but not over an empty one', () => {
    expect(lines('<a\nhref="x">가\n\n<b\n\n나>')).toEqual(['#########가', '<b', '나>'])
    expect(lines('`가\n나` `다\n\n라`')).toEqual(['[`가]', '## `다', '[나`]', '라`'])
    expect(lines('<!-- 가\n\n나 --> 다\n라')).toEqual(['[<!-- 가]', '##### 다', '[나 -->]', '라'])
    expect(lines('<style>\n.a{}\n</style>\n가')).toEqual(['[.a{}]', '가'])
  })

  it('does not go on into another item, row or heading', () => {
    expect(lines('- `가\n- `나`\n| ` |\n| `다` |\n# `\n`라`')).toEqual([
      '- `가',
      '- ###',
      '[`나`]',
      '| ` |',
      '| ### |',
      '[`다`]',
      '# `',
      '[`라`]',
    ])
  })

  it('is told apart from backticks and fences that do not close', () => {
    expect(lines('`가 ``나`` 다')).toEqual(['`가 ##### 다', '[``나``]'])
    expect(lines('````\n```\n가\n````\n나')).toEqual(['[````]', '[```]', '[가]', '[````]', '나'])
    expect(lines('> ```\n> 가\n나')).toEqual(['[> ```]', '[> 가]', '나'])
    expect(lines('[`가`]: 나')).toEqual(['[###]: #', '[`가`]'])
    expect(lines('- ~~~\n  가')).toEqual(['[- ~~~]', '[  가]'])
    expect(lines('``` a`b\n가')).toEqual(['``` a`b', '가'])
  })

  it('has the name of another note shown as code, for it is an address too', () => {
    expect(lines(`[[${WAS} 회의|${WAS}]] [[메모]]`)).toEqual([
      `[[#########|${WAS}]] [[##]]`,
      `[${WAS} 회의]`,
      '[메모]',
    ])
  })
})

describe('a text file', () => {
  it('is all text', () => {
    const source = `[가](${WAS}.png) \`${WAS}\` <b title="${WAS}">\n\n  ${WAS}`
    expect(change(source, WAS, NOW, plain)).toBe(source.replaceAll(WAS, NOW))
    expect(read(source, plain).units).toHaveLength(2)
  })

  it('keeps its line breaks, its mark and an end without a break', () => {
    for (const source of [`가 ${WAS}\r\n나\n${WAS}\r${WAS}`, `\ufeff${WAS}\n`, `${WAS}\r\n\r\n`]) {
      expect(change(source, WAS, NOW, plain)).toBe(source.replaceAll(WAS, NOW))
    }
    expect(read(`\ufeff${WAS}`, plain).units[0]!.text).toBe(WAS)
  })
})

describe('a file that is not UTF-8', () => {
  it('is read, with every place to be changed by hand', () => {
    const korean = Buffer.from([0x33, 0xbf, 0xf9, 0x20, 0x31, 0x33, 0xc0, 0xcf])
    const wide = Buffer.from(`\ufeff${WAS}`, 'utf16le')
    for (const [bytes, text] of [
      [korean, WAS],
      [wide, WAS],
      [Buffer.from(wide).swap16(), WAS],
    ] as const) {
      for (const format of [plain, markdown]) {
        const { units } = read(bytes, format)
        expect(units).toMatchObject([{ text, editable: false, manual: 'encoding' }])
        expect(() => format.edit(bytes, editsOf(units, WAS, NOW), [])).toThrow()
      }
    }
  })
})

describe('an edit that does not fit', () => {
  it('throws', () => {
    const source = `[${WAS}](a.png) \`${WAS}\``
    const bytes = Buffer.from(source)
    const [line, code] = read(source).units
    const edit = (start: number, end: number, text: string) => () =>
      editMarkdown(bytes, [{ unitId: line!.id, start, end, text }], [])
    expect(edit(1, 7, NOW)).not.toThrow()
    expect(edit(9, 11, 'b')).toThrow()
    expect(edit(1, 12, 'b')).toThrow()
    expect(edit(1, 7, '가\n나')).toThrow()
    expect(edit(1, 7, '`가')).toThrow()
    expect(() => editMarkdown(bytes, editsOf([code!], WAS, NOW), [])).toThrow()
    expect(() => editPlain(bytes, [], [{ unitId: '0', number: 1 }])).toThrow()
  })
})

describe('a long source', () => {
  it('is read in a time that grows with its length', () => {
    for (const part of [
      '[](',
      '[a](b ',
      '[a](.b#',
      '<!---->',
      '<a "',
      '`a ``',
      '[[',
      '<',
      'www.a)',
      '[a]:',
      '> - ',
      '\\',
      '((',
      `${WAS} `,
      '<script>',
      '```\n',
      '`\n\n',
    ]) {
      const source = part.repeat(Math.ceil(500_000 / part.length))
      const started = performance.now()
      read(source)
      expect(performance.now() - started, part).toBeLessThan(2_000)
    }
  })
})
