import { describe, expect, it } from 'vitest'
import { extractChapterText } from '../src/text'
import { chapter } from './chapter-helpers'

describe('extractChapterText', () => {
  it('gives the text in reading order with # headings by level', () => {
    const src = chapter(
      `
  <h1>Book <i>One</i></h1>
  <section>
    <h2 class="c">Chapter
      1</h2>
    <p>First   paragraph,
       with <a href="#n">a link</a>.</p>
    <p>Line<br/>break &amp; more</p>
    <ul><li>One</li><li>Two</li></ul>
    <h6>Small</h6>
    <table><tr><th>A</th><td>B</td></tr></table>
    <p><ruby>漢<rp>(</rp><rt>kan</rt><rp>)</rp></ruby>字</p>
    <script>ignored()</script>
  </section>`,
      '<title>Not this</title><style>p{}</style>',
    )
    expect(extractChapterText(src)).toBe(
      [
        '# Book One',
        '## Chapter 1',
        'First paragraph, with a link.',
        'Line\nbreak & more',
        'One',
        'Two',
        '###### Small',
        'A\tB',
        '漢字',
      ].join('\n\n'),
    )
  })

  it('keeps a table row on one line, with a place for every cell', () => {
    const row = (...cells: string[]) => `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`
    const src = chapter(
      `<table><thead>${row('', 'Plan', 'Done')}</thead><tbody>` +
        row('<p>Kim</p>', '<p>10</p><p>pages</p>', '<div>9<br/>pages</div>') +
        row('Lee', '', '<p>7</p>') +
        '</tbody></table>',
    )
    expect(extractChapterText(src)).toBe(
      ['\tPlan\tDone', 'Kim\t10 pages\t9 pages', 'Lee\t\t7'].join('\n\n'),
    )
  })

  it('reads a table that only frames the page as ordinary blocks', () => {
    expect(
      extractChapterText(chapter('<table><tr><td><p>One.</p><p>Two.</p></td></tr></table>')),
    ).toBe('One.\n\nTwo.')
    expect(
      extractChapterText(chapter('<table><tr><td><h2>T</h2><p>a</p></td><td>b</td></tr></table>')),
    ).toBe('## T\n\na\n\nb')
  })

  it('keeps the line structure of pre', () => {
    const src = chapter('<pre>a  b\n  c</pre><p>d</p>')
    expect(extractChapterText(src)).toBe('a  b\n  c\n\nd')
  })

  it('reads CDATA as text', () => {
    expect(extractChapterText(chapter('<p><![CDATA[x < y]]></p>'))).toBe('x < y')
  })

  it('falls back to an HTML parser for a chapter that is not well-formed', () => {
    const src =
      '<html><head><title>t</title></head><body><h2>T</h2><p>a<br>b &copy; c<p>next</body></html>'
    expect(extractChapterText(src)).toBe('## T\n\na\nb © c\n\nnext')
  })

  it('returns an empty string for a chapter without text', () => {
    expect(extractChapterText(chapter('<div><img src="a.png" alt="x"/></div>'))).toBe('')
  })
})
