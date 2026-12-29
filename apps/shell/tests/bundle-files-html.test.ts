/** HTML files read as the text between block elements and changed in the source itself */
import { describe, expect, it } from 'vitest'
import { editHtml, readHtml } from '../src/main/projects/bundle/files/html'
import { changeValue, editsOf, placesOf, textOfFile } from './helpers/bundle-edits'

const html = { read: readHtml, edit: editHtml }
const WAS = '3월 13일'
const NOW = '3월 21일'

const read = (source: string | Uint8Array) =>
  textOfFile(html, typeof source === 'string' ? Buffer.from(source) : source)
const texts = (source: string) => read(source).units.map(({ text }) => text)
/** the source after the change of a value wherever it can change */
const change = (source: string, was: string, now: string) =>
  Buffer.from(changeValue(html, Buffer.from(source), was, now)).toString()

const PAGE = `<!DOCTYPE html>\r
<!-- 만든 날 ${WAS} -->\r
<HTML lang=ko>\r
<head>\r
\t<meta charset="utf-8">\r
\t<meta name="description" content="${WAS} 행사">\r
\t<title>${WAS} 안내</title>\r
\t<style>.a::after { content: "${WAS}" }</style>\r
\t<script>var day = "${WAS}"; if (1 < 2) {}</script>\r
</head>\r
<body class='main'  data-x=1>\r
  <h1>행사 <b>${WAS}</b>에</h1>\r
  <p>신청은 3월\r
     13일까지<br>문의는 <a href="/3월 13일.html" title="${WAS} 문의">여기</a>\r
  <ul><li>하나 ${WAS}<li>둘</ul>\r
  <table><tr><th>날짜<td>2027년 ${WAS}</table>\r
  <img src="a.png" alt="${WAS} 사진">\r
  <pre>\r
첫 줄  ${WAS}\r
둘째 줄</pre>\r
  <noscript><p>끔 ${WAS}</p></noscript>\r
</body>\r
</html>\r
`

describe('a value anywhere in a page', () => {
  it('is found once in each place, with what cannot be changed marked as code', () => {
    expect(placesOf(read(PAGE), WAS)).toEqual([
      `code:  만든 날 ${WAS}  [code]`,
      `code: ${WAS} 행사 [code]`,
      `other: ${WAS} 안내`,
      `code: .a::after { content: "${WAS}" } [code]`,
      `code: var day = "${WAS}"; if (1 < 2) {} [code]`,
      `body: 행사 ${WAS}에`,
      `code: ${WAS} 문의 [code]`,
      `body: 신청은 ${WAS}까지\n문의는 여기`,
      `body: 하나 ${WAS}`,
      `table: 2027년 ${WAS}`,
      `code: ${WAS} 사진 [code]`,
      `body: 첫 줄  ${WAS}\n둘째 줄`,
      `body: 끔 ${WAS}`,
    ])
    expect(read(PAGE).units.find(({ text }) => text.startsWith('2027'))!.rowLabel).toBe('날짜')
  })

  it('is changed where it can change, and nothing else in the source is', () => {
    const after = change(PAGE, WAS, NOW)
    const expected = PAGE.replace(`<title>${WAS}`, `<title>${NOW}`)
      .replace(`<b>${WAS}`, `<b>${NOW}`)
      .replace('     13일까지', '     21일까지')
      .replace(`하나 ${WAS}`, `하나 ${NOW}`)
      .replace(`2027년 ${WAS}`, `2027년 ${NOW}`)
      .replace(`첫 줄  ${WAS}`, `첫 줄  ${NOW}`)
      .replace(`끔 ${WAS}`, `끔 ${NOW}`)
    expect(after).toBe(expected)
  })
})

describe('units of a page', () => {
  it('end at block elements and go on over inline ones and comments', () => {
    expect(
      texts(
        '<div>가 <i>나</i><!--x-->다<div>라</div>마<span>바</span></div>사<button>아</button>자',
      ),
    ).toEqual(['x', '가 나다', '라', '마바', '사', '아', '자'])
    expect(texts('<p>본<ruby>말<rp>(</rp><rt>덧</rt></ruby>이다')).toEqual(['(', '덧', '본말이다'])
  })

  it('do not name the address of a link or a picture', () => {
    expect(texts(`<a href="${WAS}"><img src="${WAS}.png" srcset="${WAS} 2x"></a>`)).toEqual([])
  })

  it('come from broken markup too, and the source keeps it', () => {
    const broken = `<table>앞 ${WAS}<tr><td>칸<b>굵게 ${WAS}</table><p>뒤 ${WAS}</i></td> <b>끝`
    expect(change(broken, WAS, NOW)).toBe(broken.replaceAll(WAS, NOW))
  })

  it('leave templates and raw text alone', () => {
    const source = `<template><p>${WAS}</p></template><iframe>${WAS}</iframe><p>${WAS}</p>`
    expect(change(source, WAS, NOW)).toBe(
      source.replace(`</iframe><p>${WAS}`, `</iframe><p>${NOW}`),
    )
  })
})

describe('characters written as references', () => {
  it('count as the characters they stand for, and stay as they are written', () => {
    const source =
      '<p>A&amp;B&nbsp;3월&nbsp;13일 &#51;월 &lt;1&#x33;일&gt; &copy2027 &notit; & &x;</p>'
    const [text] = texts(source)
    expect(text).toBe('A&B\u00a03월\u00a013일 3월 <13일> ©2027 ¬it; & &x;')
    const [unit] = read(source).units
    const edit = (was: string, now: string) =>
      Buffer.from(editHtml(Buffer.from(source), editsOf([unit!], was, now), [])).toString()
    expect(edit('3월\u00a013일', '4월\u00a01일')).toBe(
      source.replace('3월&nbsp;13일', '4월&nbsp;1일'),
    )
    expect(edit('<13일', '<9일')).toBe(source.replace('&lt;1&#x33;일', '&lt;9일'))
    expect(edit('A&B', 'R&D <1>')).toBe(source.replace('A&amp;B', 'R&amp;D &lt;1&gt;'))
    expect(edit('2027', '2028')).toBe(source.replace('2027', '2028'))
  })

  it('are written for a mark that would begin a tag or another reference', () => {
    expect(change('<title>가나</title>', '가나', '<b>&amp;')).toBe(
      '<title>&lt;b&gt;&amp;amp;</title>',
    )
  })
})

describe('the encoding of a page', () => {
  it('stays, with its mark', () => {
    const before = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(`<p>${WAS}</p>`)])
    const after = Buffer.from(changeValue(html, before, WAS, NOW))
    expect(after.toString()).toBe(`\ufeff<p>${NOW}</p>`)
    expect(read(before).units[0]!.text).toBe(WAS)
  })

  it('is read but not written when it is not UTF-8', () => {
    const korean = Buffer.concat([
      Buffer.from('<meta charset=euc-kr><p>3'),
      Buffer.from([0xbf, 0xf9]),
      Buffer.from(' 13'),
      Buffer.from([0xc0, 0xcf]),
      Buffer.from('</p>'),
    ])
    const wide = Buffer.from(`\ufeff<p>${WAS}</p>`, 'utf16le')
    for (const bytes of [korean, wide, Buffer.from(wide).swap16()]) {
      const unit = read(bytes).units.find(({ text }) => text === WAS)!
      expect([unit.editable, unit.manual]).toEqual([false, 'encoding'])
      expect(() => editHtml(bytes, editsOf([unit], WAS, NOW), [])).toThrow()
    }
    const declared = read(
      '<head><meta http-equiv=x content="text/html; charset=ks_c_5601-1987"></head>2027',
    )
    expect(declared.units.at(-1)).toMatchObject({ text: '2027', manual: 'encoding' })
  })
})

describe('an edit that does not fit', () => {
  const bytes = Buffer.from(`<p>${WAS}</p><p title="${WAS}"></p>`)
  it('throws', () => {
    const [text, title] = read(bytes).units
    expect(() => editHtml(bytes, editsOf([title!], WAS, NOW), [])).toThrow()
    expect(() => editHtml(bytes, editsOf([text!], WAS, '가\n나'), [])).toThrow()
    expect(() => editHtml(bytes, [{ unitId: '9', start: 0, end: 1, text: '' }], [])).toThrow()
    expect(() => editHtml(bytes, [], [{ unitId: '0', number: 1 }])).toThrow()
    expect(Buffer.from(editHtml(bytes, [], []))).toEqual(bytes)
  })

  it('and no source is too odd to read', () => {
    for (const source of [
      '',
      '<',
      '&',
      '<!--',
      '<p',
      '\0가\0',
      '<svg><![CDATA[a&b]]></svg>',
      '<a<b>',
    ]) {
      expect(() => read(source)).not.toThrow()
    }
    expect(() => readHtml(Buffer.from('<b>'.repeat(200_000)))).not.toThrow()
  })

  it('reads a megabyte in one line, and one full of references, in a moment', () => {
    const long = `<p>${'가 &amp; 3월 13일 '.repeat(70_000)}</p>`
    const started = performance.now()
    expect(change(long, WAS, NOW)).toBe(long.replaceAll(WAS, NOW))
    expect(performance.now() - started).toBeLessThan(10_000)
  })
})
