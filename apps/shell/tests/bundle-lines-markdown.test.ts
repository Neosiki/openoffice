/** Lines added to and taken out of Markdown files */
import { describe, expect, it } from 'vitest'
import { LinesFile, refusalOf } from './helpers/bundle-lines'

const markdown = (...lines: string[]) => new LinesFile('md', Buffer.from(lines.join('\n')))
const source = (file: LinesFile) => Buffer.from(file.bytes).toString('utf8')

describe('lines added to a Markdown file', () => {
  it('are paragraphs of their own after a heading or a paragraph', () => {
    const file = markdown('# 제목', '첫 줄', '둘째 줄', '', '## 다음', '', '끝', '')
    expect(source(file.add('# 제목', '소개'))).toBe(
      '# 제목\n\n소개\n\n첫 줄\n둘째 줄\n\n## 다음\n\n끝\n',
    )
    expect(source(file.add('첫 줄', '하나', '둘'))).toBe(
      '# 제목\n첫 줄\n둘째 줄\n\n하나\n\n둘\n\n## 다음\n\n끝\n',
    )
    expect(source(file.add('끝', '진짜 끝'))).toMatch(/\n끝\n\n진짜 끝\n$/)
    expect(source(file.add('끝', '## 새 제목'))).toMatch(/\n끝\n\n## 새 제목\n$/)
    const titled = markdown('제목', '===', '글')
    expect(source(titled.add('제목', '소개'))).toBe('제목\n===\n\n소개\n\n글')
  })

  it('are items after an item, with its mark and the next number', () => {
    const file = markdown('- 하나', '  - 안', '- 둘', '', '3. 셋', '4. 넷', '', '글')
    expect(source(file.add('- 하나', '새'))).toMatch(/^- 하나\n {2}- 안\n- 새\n- 둘\n/)
    expect(source(file.add('- 하나', '- 새'))).toMatch(/^- 하나\n {2}- 안\n- 새\n- 둘\n/)
    expect(source(file.add('- 하나', '  - 안 둘'))).toMatch(
      /^- 하나\n {2}- 안\n {2}- 안 둘\n- 둘\n/,
    )
    expect(source(file.add('  - 안', '안 둘'))).toMatch(/^- 하나\n {2}- 안\n {2}- 안 둘\n- 둘\n/)
    expect(source(file.add('4. 넷', '다섯', '여섯\n이어서'))).toMatch(
      /4\. 넷\n5\. 다섯\n6\. 여섯\n {3}이어서\n\n글$/,
    )
    // the others keep the numbers they are written with
    expect(source(file.add('3. 셋', '새'))).toContain('3. 셋\n4. 새\n4. 넷')
    expect(source(markdown('1. 가', '1. 나').add('1. 나', '다'))).toBe('1. 가\n1. 나\n1. 다')
    expect(source(markdown('- [x] 함', '- [ ] 할 일').add('- [x] 함', '새 일'))).toBe(
      '- [x] 함\n- [ ] 새 일\n- [ ] 할 일',
    )
    expect(source(markdown('* 가', '', '* 나').add('* 가', '새'))).toBe('* 가\n\n* 새\n\n* 나')
    expect(source(markdown('- 가', '  이어서', '', '  문단').add('  이어서', '새'))).toBe(
      '- 가\n  이어서\n\n  문단\n- 새',
    )
  })

  it('are rows after a row of a table', () => {
    const file = markdown('| 항목 | 값 |', '| --- | ---: |', '| 식사 | 10 |', '', '글')
    expect(file.cells).toEqual(['1 1:1 | 항목 | 값 |', '1 2:1 | 식사 | 10 |'])
    expect(source(file.addRow('| 식사 | 10 |', '교통|비'))).toContain(
      '| 식사 | 10 |\n| 교통\\|비 |  |\n\n글',
    )
    expect(source(file.addRow('| 항목 | 값 |', '가', '한 줄\n두 줄'))).toContain(
      '| ---: |\n| 가 | 한 줄<br>두 줄 |\n| 식사',
    )
    expect(source(file.add('| 식사 | 10 |', '| 숙박 | 30 |', '세금'))).toContain(
      '| 식사 | 10 |\n| 숙박 | 30 |\n| 세금 |  |\n\n글',
    )
    expect(refusalOf(() => file.addRow('| 식사 | 10 |', '1', '2', '3'))).toEqual([
      0,
      'too-many-cells',
    ])
    expect(refusalOf(() => file.addRow('글', '1'))).toEqual([0, 'not-a-table'])
    const bare = markdown('가 | 나', '--|--', '1 | 2')
    expect(source(bare.addRow('1 | 2', '3', '4'))).toMatch(/1 \| 2\n3 \| 4$/)
  })

  it('stay in the quotation of the line before', () => {
    const file = markdown('> 인용', '', '> - 항목', '글')
    expect(source(file.add('> 인용', '> 더'))).toMatch(/^> 인용\n>\n> 더\n\n> - 항목/)
    expect(source(file.add('> - 항목', '새'))).toMatch(/> - 항목\n> - 새\n글$/)
  })

  it('leave front matter and code alone', () => {
    const file = markdown(
      '---',
      'title: 제목',
      '---',
      '',
      '글',
      '',
      '    들여쓴 코드',
      '',
      '```',
      '코드',
      '```',
    )
    for (const text of ['title: 제목', '    들여쓴 코드', '코드']) {
      expect(refusalOf(() => file.add(text, '새'))).toEqual([0, 'fixed'])
      expect(refusalOf(() => file.remove(text))).toEqual([0, 'fixed'])
    }
    // code that would swallow what comes after it is not put in
    expect(() => file.add('글', '```')).toThrow('does not read as before')
  })

  it('end as the others do', () => {
    const file = new LinesFile('md', Buffer.from('\ufeff하나\r\n\r\n둘'))
    expect(source(file.add('둘', '셋'))).toBe('\ufeff하나\r\n\r\n둘\r\n\r\n셋')
    expect(source(file.remove('둘'))).toBe('\ufeff하나')
    expect(source(markdown('하나', '', '둘', '').remove('둘'))).toBe('하나\n')
    expect(source(markdown('하나', '', '둘', '', '').add('둘', '셋'))).toBe('하나\n\n둘\n\n셋\n\n')
    const korean = new LinesFile('md', Uint8Array.from([0xc7, 0xd1, 0x0a]))
    expect(refusalOf(() => korean.add('한', '글'))).toEqual([0, 'fixed'])
  })
})

describe('lines taken out of a Markdown file', () => {
  it('leave one empty line between the others', () => {
    const file = markdown('# 제목', '', '하나', '', '둘', '- 가', '  - 나', '- 다', '', '셋')
    expect(source(file.remove('하나'))).toBe('# 제목\n\n둘\n- 가\n  - 나\n- 다\n\n셋')
    expect(source(file.remove('# 제목', '- 다'))).toBe('하나\n\n둘\n- 가\n  - 나\n\n셋')
    expect(refusalOf(() => file.remove('- 가'))).toEqual([0, 'holds-objects'])
    expect(source(file.remove('- 가', '  - 나'))).toBe('# 제목\n\n하나\n\n둘\n- 다\n\n셋')
    expect(source(markdown('위', '# 사이', '아래').remove('# 사이'))).toBe('위\n\n아래')
    expect(source(markdown('제목', '---', '글').remove('제목'))).toBe('글')
  })

  it('are not the ones others need', () => {
    const file = markdown(
      '![그림](a.png) 설명',
      '',
      '글[^1]',
      '',
      '[^1]: 주석',
      '',
      '| a | b |',
      '|---|---|',
      '| 1 | 2 |',
    )
    for (const { text, id } of file.units.filter((unit) => /그림|\[/.test(unit.text))) {
      expect([text, refusalOf(() => file.edit([{ kind: 'remove', unit: id }]))]).toEqual([
        text,
        [0, 'holds-objects'],
      ])
    }
    expect(refusalOf(() => file.removeRow('| a | b |'))).toEqual([0, 'fixed'])
    expect(source(file.removeRow('| 1 | 2 |'))).toMatch(/\|---\|---\|$/)
  })

  it('go together with new ones and changes of the text', () => {
    const file = markdown('# 제목', '', '- 가', '- 나', '- 다', '')
    const after = file.edit(
      [
        { kind: 'remove', unit: file.id('- 나') },
        { kind: 'add', after: file.id('- 나'), texts: ['새 나'] },
        { kind: 'add', after: file.id('- 다'), texts: ['라'] },
      ],
      [file.retext('# 제목', '# 새 제목'), file.retext('- 다', '- 다다')],
    )
    expect(source(after)).toBe('# 새 제목\n\n- 가\n- 새 나\n- 다다\n- 라\n')
  })
})
