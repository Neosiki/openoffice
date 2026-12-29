/**
 * Reading the characters of an XML part with the places they stand at, and writing some
 * of them anew: entities, spaces, CDATA and every tag stay as they were.
 */
import { describe, expect, it } from 'vitest'
import {
  decodePart,
  readChars,
  sameMarkup,
  scanXml,
  writeChars,
  type CharStyle,
} from '../src/main/projects/bundle/files/xml-text'
import { placeEdits, textOf, type Piece, type Run } from '../src/main/projects/bundle/files/units'

const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const SHEET = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'

/** the elements of an XML text as `name(parent)`, closed ones as `/name` */
function walk(xml: string, watch: string[], style?: 'local'): string[] {
  const seen: string[] = []
  const handler = {
    open: (tag: { name: string; parent: string }) => seen.push(`${tag.name}(${tag.parent})`),
    close: (tag: { name: string }) => seen.push(`/${tag.name}`),
  }
  scanXml(xml, { elements: Object.fromEntries(watch.map((name) => [name, handler])) }, style)
  return seen
}

describe('walking an XML part', () => {
  it('knows an element by its namespace, whatever prefix the file gives it', () => {
    expect(walk(`<w:a xmlns:w="${WORD}"><w:p/></w:a>`, ['w:p'])).toEqual(['w:p(w:a)', '/w:p'])
    expect(walk(`<ns0:a xmlns:ns0="${WORD}"><ns0:p>x</ns0:p></ns0:a>`, ['w:p'])).toEqual([
      'w:p(w:a)',
      '/w:p',
    ])
    expect(walk(`<a xmlns="${SHEET}"><c/></a>`, ['s:c'])).toEqual(['s:c(s:a)', '/s:c'])
    expect(
      walk('<w:a xmlns:w="http://purl.oclc.org/ooxml/wordprocessingml/main"><w:p/></w:a>', ['w:p']),
    ).toEqual(['w:p(w:a)', '/w:p'])
  })

  it('follows a prefix declared again further in, and only there', () => {
    const xml = `<x:a xmlns:x="${WORD}"><x:p/><x:b xmlns:x="${SHEET}"><x:p/></x:b><x:p/></x:a>`
    expect(walk(xml, ['w:p', 's:p'])).toEqual([
      'w:p(w:a)',
      '/w:p',
      's:p(s:b)',
      '/s:p',
      'w:p(w:a)',
      '/w:p',
    ])
  })

  it('does not take a foreign element for a known one, and takes an undeclared prefix as written', () => {
    expect(walk('<w:a xmlns:w="urn:somebody"><w:p/></w:a>', ['w:p'])).toEqual([])
    expect(walk('<w:a><w:p/></w:a>', ['w:p'])).toEqual(['w:p(w:a)', '/w:p'])
  })

  it('goes by local names where a format is known by them', () => {
    expect(walk('<ns0:sec xmlns:ns0="urn:x"><hp:p/></ns0:sec>', ['sec', 'p'], 'local')).toEqual([
      'sec()',
      'p(sec)',
      '/p',
      '/sec',
    ])
  })

  it('reads attributes, with quotes of both kinds and a ">" inside', () => {
    const seen: (string | undefined)[] = []
    scanXml(`<w:a xmlns:w="${WORD}" w:one='a "b"' two="1 &gt; 0 > x" w:three = "&#44032;"/>`, {
      elements: {
        'w:a': {
          open: (tag) =>
            seen.push(tag.attr('w:one'), tag.attr('two'), tag.attr('w:three'), tag.attr('none')),
        },
      },
    })
    expect(seen).toEqual(['a "b"', '1 > 0 > x', '가', undefined])
  })

  it('gives the character data, CDATA apart, and nothing of comments', () => {
    const xml = '<?xml version="1.0"?>\n<a>one<!-- <no> --><b>two</b><![CDATA[<3>]]></a>'
    const seen: string[] = []
    scanXml(xml, {
      elements: {},
      text: (start, end, cdata) => seen.push(`${xml.slice(start, end)}${cdata ? ' (cdata)' : ''}`),
    })
    expect(seen).toEqual(['one', 'two', '<3> (cdata)'])
  })

  it('says whether spaces at the edges of an element are kept', () => {
    const seen: boolean[] = []
    const xml =
      `<w:a xmlns:w="${WORD}"><w:t/><w:t xml:space="preserve"/>` +
      '<w:r xml:space="preserve"><w:t/><w:t xml:space="default"/></w:r><w:t/></w:a>'
    scanXml(xml, { elements: { 'w:t': { open: (tag) => seen.push(tag.keepsSpace) } } })
    expect(seen).toEqual([false, true, true, false, false])
  })

  it('throws for markup that does not balance, and for a document type', () => {
    for (const xml of [
      '',
      'text',
      '<a>',
      '<a></b>',
      '<a><b></a></b>',
      '</a>',
      '<a',
      '<a x="1></a>',
      '<a x></a>',
      '<a><!-- </a>',
      '<a><![CDATA[ </a>',
      '<!DOCTYPE a [<!ENTITY b "c">]><a>&b;</a>',
    ]) {
      expect(
        () => scanXml(xml, { elements: { a: { open: (tag) => tag.attr('x') } } }),
        xml,
      ).toThrow()
    }
  })

  it('takes time in proportion to the length, also for text made to be slow', () => {
    const long = 2_000_000
    const texts = [
      `<a>${'<b/>'.repeat(long / 4)}</a>`,
      `<a>${"'".repeat(long)}</a>`,
      `<a ${'x'.repeat(long)}/>`,
      `<a ${' '.repeat(long)}/>`,
      `<a>${'&'.repeat(long)}</a>`,
      `<a>${'<'.repeat(long)}`,
      `<a>${'<!'.repeat(long / 2)}`,
      `${'<a>'.repeat(long / 8)}${'</a>'.repeat(long / 8)}`,
    ]
    for (const xml of texts) {
      const from = performance.now()
      try {
        scanXml(xml, {
          elements: { a: { open: (tag) => tag.attr('x') } },
          text: (start, end) => readChars(xml.slice(start, end)),
        })
      } catch {
        // not well-formed: what counts is how soon that is known
      }
      expect(performance.now() - from, xml.slice(0, 12)).toBeLessThan(1500)
    }
  })
})

describe('characters as they are written', () => {
  it('reads entities, line ends and the escapes of a sheet', () => {
    expect(readChars('a &amp; b &lt;&#50;&#x33;&gt; &quot;&apos;')).toBe('a & b <23> "\'')
    expect(readChars('&nbsp; & &#x110000; &')).toBe('&nbsp; & &#x110000; &')
    expect(readChars('one\r\ntwo\rthree')).toBe('one\ntwo\nthree')
    expect(readChars('a_x000D_b_x005F_x0041_')).toBe('a_x000D_b_x005F_x0041_')
    expect(readChars('a_x000D_b_x005F_x0041_', 'cell')).toBe('a\rb_x0041_')
    expect(readChars('A &amp;&amp; B', 'sheet-header')).toBe('A & B')
    expect(readChars('a &amp; <b>', 'cdata')).toBe('a &amp; <b>')
  })

  const change = (raw: string, from: number, to: number, text: string, style?: CharStyle) =>
    writeChars(raw, [{ from, to, text }], style)

  it('writes only the characters named; the rest stays as it was written', () => {
    expect(change('Q&amp;A &#8220;3&#8221;', 5, 6, '21')).toBe('Q&amp;A &#8220;21&#8221;')
    expect(change('Q&amp;A 3', 1, 2, '<&>')).toBe('Q&lt;&amp;&gt;A 3')
    expect(change('a&quot;b', 0, 1, 'x')).toBe('x&quot;b')
    expect(change('3', 0, 1, '')).toBe('')
    expect(change('3', 1, 1, '1')).toBe('31')
    expect(
      writeChars('1 &amp; 2 &amp; 3', [
        { from: 0, to: 1, text: 'one' },
        { from: 8, to: 9, text: 'three' },
      ]),
    ).toBe('one &amp; 2 &amp; three')
  })

  it('writes what each kind of text needs escaped', () => {
    expect(change('a & b', 0, 1, '<x>&', 'cdata')).toBe('<x>& & b')
    expect(change('ab', 1, 1, ']]>', 'cdata')).toBe('a]]]]><![CDATA[>b')
    expect(change('a&amp;&amp;b', 2, 3, 'R&D', 'sheet-header')).toBe('a&amp;&amp;R&amp;&amp;D')
    expect(change('ab', 1, 2, '_x0041_', 'cell')).toBe('a_x005F_x0041_')
  })

  it('keeps a pair of code units together', () => {
    expect(change('&#x1F600;!', 2, 3, '?')).toBe('&#x1F600;?')
    expect(change('😀', 1, 2, '\uDE01')).toBe('😁')
    expect(change('&#x1F600;', 1, 2, '\uDE01')).toBe('😁')
    expect(() => change('ab', 0, 1, '\uD83D')).toThrow()
  })

  it('refuses characters XML cannot hold', () => {
    for (const bad of ['\u0000', '\u0008', '\u001f', '\uffff']) {
      expect(() => change('ab', 0, 1, bad)).toThrow()
    }
  })
})

describe('the bytes of a part', () => {
  const round = (bytes: Uint8Array) => {
    const part = decodePart(bytes)
    return { xml: part.xml, same: Buffer.from(part.encode(part.xml)).equals(Buffer.from(bytes)) }
  }

  it('come back the same, in UTF-8 with or without a mark and in UTF-16', () => {
    const xml = '<?xml version="1.0" encoding="UTF-8"?>\r\n<a>가 😀</a>'
    const utf16 = Buffer.from(`\ufeff${xml}`, 'utf16le')
    expect(round(Buffer.from(xml))).toEqual({ xml, same: true })
    expect(round(Buffer.from(`\ufeff${xml}`))).toEqual({ xml: `\ufeff${xml}`, same: true })
    expect(round(utf16)).toEqual({ xml: `\ufeff${xml}`, same: true })
    expect(round(Buffer.from(utf16).swap16())).toEqual({ xml: `\ufeff${xml}`, same: true })
  })

  it('are refused when they are not what they say', () => {
    expect(() => decodePart(Uint8Array.from([0x3c, 0x61, 0x3e, 0xb0, 0xa1]))).toThrow()
    expect(() => decodePart(Buffer.from('<?xml version="1.0" encoding="euc-kr"?><a/>'))).toThrow()
  })
})

describe('comparing two parts by their tags', () => {
  it('sees a changed tag and not a changed text', () => {
    const xml = '<a x="1">one<b/><!-- c --><![CDATA[two]]></a>'
    expect(sameMarkup(xml, '<a x="1">1<b/><!-- c -->2<![CDATA[]]></a>')).toBe(true)
    expect(sameMarkup(xml, '<a x="2">one<b/><!-- c --><![CDATA[two]]></a>')).toBe(false)
    expect(sameMarkup(xml, '<a x="1">one<!-- c --><![CDATA[two]]></a>')).toBe(false)
    expect(sameMarkup(xml, `${xml}<c/>`)).toBe(false)
  })

  it('can leave out one kind of element', () => {
    const was = '<p><t>1</t><hp:lines><seg a="1"/></hp:lines></p><p><hp:lines/></p>'
    expect(sameMarkup(was, '<p><t>2</t></p><p><hp:lines/></p>', 'lines')).toBe(true)
    expect(sameMarkup(was, '<p></p><p><hp:lines/></p>', 'lines')).toBe(false)
  })
})

describe('putting a new text into runs of different looks', () => {
  const runs = (...texts: (string | { fixed: string } | { bare: string })[]): Run[] =>
    texts.map((text, n): Run => {
      if (typeof text !== 'string' && 'fixed' in text) return text
      const value = typeof text === 'string' ? text : text.bare
      const piece: Piece = { part: 'a', start: n * 100, end: n * 100 + value.length, text: value }
      return typeof text === 'string' ? piece : { ...piece, bareStart: true, bareEnd: true }
    })

  /** the runs' texts after replacing `was` (found in the whole text) with `now` */
  function replaced(before: Run[], was: string, now: string): string[] {
    const start = textOf(before).indexOf(was)
    const changes = placeEdits(before, [{ start, end: start + was.length, text: now }])
    return before.map((run) => {
      if ('fixed' in run) return run.fixed
      let text = run.text
      for (const change of [...(changes.get(run) ?? [])].reverse()) {
        text = text.slice(0, change.from) + change.text + text.slice(change.to)
      }
      return text
    })
  }

  it('changes each number where it stands', () => {
    expect(
      replaced(
        runs('일시 2027. ', '3', '. ', '13', '.(토)'),
        '2027. 3. 13.(토)',
        '2027. 4. 21.(수)',
      ),
    ).toEqual(['일시 2027. ', '4', '. ', '21', '.(수)'])
    expect(replaced(runs('총 1,', '25', '0,000원'), '1,250,000원', '1,180,000원')).toEqual([
      '총 1,',
      '18',
      '0,000원',
    ])
  })

  it('keeps both halves of a number split in two', () => {
    expect(replaced(runs('3월 1', '3', '일'), '3월 13일', '3월 21일')).toEqual(['3월 2', '1', '일'])
  })

  it('puts the changed middle into the first run when the parts do not match', () => {
    expect(replaced(runs('오후 ', '2', '시에'), '오후 2시', '오후 1시 30분')).toEqual([
      '오후 ',
      '1시 30분',
      '에',
    ])
    expect(replaced(runs('장소: 시민', '회관'), '시민회관', '문화센터 3층')).toEqual([
      '장소: 문화센터 3층',
      '',
    ])
  })

  it('leaves tabs and line breaks where they are', () => {
    const cell = runs('2027년', { fixed: '\n' }, '3월 13일')
    expect(replaced(cell, '2027년\n3월 13일', '2027년\n3월 21일')).toEqual([
      '2027년',
      '\n',
      '3월 21일',
    ])
    const place = runs('시민회관', { fixed: '\n' }, '2층 대강당')
    expect(replaced(place, '시민회관\n2층 대강당', '문화센터 3층 회의실')).toEqual([
      '문화센터',
      '\n',
      '3층 회의실',
    ])
    expect(replaced(place, '시민회관\n2층 대강당', '문화센터')).toEqual(['문화센터', '\n', ''])
  })

  it('does not leave a space where the element would lose it', () => {
    expect(replaced(runs({ bare: '대강당' }, { bare: '앞문' }), '대강당앞문', '회의 실장')).toEqual(
      ['회의 실장', ''],
    )
    expect(replaced(runs({ bare: '3월' }, { bare: '13일' }), '3월13일', '3월 21일')).toEqual([
      '3월 21일',
      '',
    ])
  })

  it('takes several edits of one text at once, and an insertion', () => {
    const before = runs('3월 13일', ' 14:00', '~17:00')
    const changes = placeEdits(before, [
      { start: 7, end: 12, text: '13:30' },
      { start: 3, end: 5, text: '21' },
      { start: 12, end: 12, text: '(예정)' },
    ])
    expect(changes.get(before[0] as Piece)).toEqual([{ from: 3, to: 5, text: '21' }])
    expect(changes.get(before[1] as Piece)).toEqual([
      { from: 2, to: 3, text: '3' },
      { from: 4, to: 5, text: '3' },
      { from: 6, to: 6, text: '(예정)' },
    ])
  })

  it('refuses edits that overlap or lie outside the text', () => {
    const before = runs('abcdef')
    const edit = (start: number, end: number) => ({ start, end, text: 'x' })
    expect(() => placeEdits(before, [edit(0, 3), edit(2, 4)])).toThrow()
    expect(() => placeEdits(before, [edit(2, 2), edit(2, 2)])).toThrow()
    expect(() => placeEdits(before, [edit(4, 7)])).toThrow()
    expect(() => placeEdits(before, [edit(3, 2)])).toThrow()
    expect(() => placeEdits(runs({ fixed: '\t' }), [edit(0, 1)])).toThrow()
  })
})
