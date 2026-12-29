/** Mind maps read as the words on them and changed in place, in both forms a file can hold */
import { openXmind, sheetToView } from '@genoffice/xmind-engine'
import { describe, expect, it } from 'vitest'
import { editXmind, readXmind } from '../src/main/projects/bundle/files/xmind'
import { changeValue, editsOf, expectSameTags, placesOf, textOfFile } from './helpers/bundle-edits'
import { changedParts, packZip, partOf, zipRecords, type PackedEntry } from './helpers/bundle-files'

const xmind = { read: readXmind, edit: editXmind }
const WAS = '3월 13일'
const NOW = '3월 21일'

const read = (bytes: Uint8Array) => textOfFile(xmind, bytes)

const page = `<div>노트 &amp; <b>${WAS}</b></div><div>둘째 줄 "${WAS}"<br/>셋째 ${WAS}</div>`
/** written by hand: spaces, escapes, number forms and key order that no program would write again */
const CONTENT = `[ {"id":"s1", "title" : "회의 ${WAS}",
  "rootTopic":{"id":"r","class":"topic","title":"회의 ${WAS}","customWidth":1.50e2,
    "href":"https://a.b/${WAS}",
    "labels":["라벨 ${WAS}", "둘"],
    "notes":{"plain":{"content":"노트 & ${WAS}\\n둘째 줄 \\"${WAS}\\"\\r\\n셋째 ${WAS}"},
      "realHTML":{"content":${JSON.stringify(page).replaceAll('/', '\\/')}},
      "ops":{"ops":[{"insert":"노트 & "},{"insert":"${WAS}","attributes":{"bold":true}},{"insert":"\\n둘째 줄 \\"${WAS}\\"\\n셋째 ${WAS}\\n"}]},
      "html":{"content":{"paragraphs":[{"spans":[{"text":"노트 & "},{"href":"x","spans":[{"text":"${WAS}"}]}]}]}}},
    "boundaries":[{"id":"b1","range":"(0,0)","title":"묶음 ${WAS}"}],
    "summaries":[{"id":"x","range":"(0,0)","topicId":"m"}],
    "children":{
      "attached":[{"id":"a","title":"3\\uc6d4 13일 \\ud83d\\ude00","attributedTitle":[{"text":"3월 ","fo:color":"#112233"},{"text":"13일 😀"}]}],
      "detached":[{"id":"d","title":"떠 있는 ${WAS}"}],
      "summary":[{"id":"m","title":"요약 ${WAS}"}],
      "callout":[{"id":"c","title":"말풍선 ${WAS}"}]}},
  "relationships":[{"id":"l1","end1Id":"a","end2Id":"d","title":"관계 ${WAS}"}],
  "theme":{"title":"${WAS}"}
} ]
`
const OLDER = `<?xml version="1.0" encoding="UTF-8"?>
<xmap-content xmlns="urn:xmind:xmap:xmlns:content:2.0" xmlns:xhtml="http://www.w3.org/1999/xhtml"><sheet id="s1"><topic id="r"><title>회의 ${WAS}</title><notes><html><xhtml:p>노트 &amp; <xhtml:span>${WAS}</xhtml:span></xhtml:p><xhtml:p>둘째 줄 "${WAS}"<xhtml:br/>셋째 ${WAS}</xhtml:p></html><plain>노트 &amp; ${WAS}
둘째 줄 "${WAS}"
셋째 ${WAS}</plain></notes><labels><label>라벨 ${WAS}</label></labels><children><topics type="attached"><topic id="a"><title>${WAS} 😀</title></topic></topics><topics type="detached"><topic id="d"><title>떠 있는 ${WAS}</title></topic></topics></children><boundaries><boundary id="b1"><title>묶음 ${WAS}</title></boundary></boundaries></topic><title>회의 ${WAS}</title><relationships><relationship id="l1"><title>관계 ${WAS}</title></relationship></relationships></sheet></xmap-content>`

const file = (
  { content, older }: { content?: string | null; older?: string } = {},
  more: PackedEntry[] = [],
) =>
  packZip([
    ...(content === null ? [] : [{ name: 'content.json', data: content ?? CONTENT, stored: true }]),
    ...(older === undefined ? [] : [{ name: 'content.xml', data: older }]),
    { name: 'metadata.json', data: `{"creator":{"name":"${WAS}"}}` },
    { name: 'Thumbnails/thumbnail.png', data: Uint8Array.from([1, 2, 3]), stored: true },
    ...more,
  ])

const PLACES = [
  `topic: 회의 ${WAS}`,
  `topic: 회의 ${WAS}`,
  `topic: 라벨 ${WAS}`,
  `topic-note: 노트 & ${WAS}`,
  `topic-note: 둘째 줄 "${WAS}"`,
  `topic-note: 셋째 ${WAS}`,
  `topic: 묶음 ${WAS}`,
  `topic: ${WAS} 😀`,
  `topic: 떠 있는 ${WAS}`,
  `topic: 요약 ${WAS}`,
  `topic: 말풍선 ${WAS}`,
  `topic: 관계 ${WAS}`,
]

describe('a value anywhere in a mind map', () => {
  it('is found once in each place, however often the file writes it', () => {
    expect(placesOf(read(file()), WAS)).toEqual(PLACES)
    expect(placesOf(read(file({ older: OLDER })), WAS)).toEqual(PLACES)
  })

  it('is changed in place, and the file stays as it was written', () => {
    const before = file()
    const after = changeValue(xmind, before, WAS, NOW)
    expect(changedParts(before, after)).toEqual(['content.json'])
    expect(partOf(after, 'content.json')).toBe(
      CONTENT.replaceAll(WAS, NOW)
        .replace('13일 \\ud83d', '21일 \\ud83d')
        .replace('"13일 😀"', '"21일 😀"')
        .replace(`https://a.b/${NOW}`, `https://a.b/${WAS}`)
        .replace(`"theme":{"title":"${NOW}"}`, `"theme":{"title":"${WAS}"}`),
    )
    expect(zipRecords(after)[0]!.method).toBe(0)
  })

  it('is changed in both forms when the file has both', () => {
    const before = file({ older: OLDER })
    const after = changeValue(xmind, before, WAS, NOW)
    expect(changedParts(before, after)).toEqual(['content.json', 'content.xml'])
    expect(partOf(after, 'content.xml')).toBe(OLDER.replaceAll(WAS, NOW))
    expectSameTags(before, after, ['content.xml'])
  })

  it('is changed in the same topic of both forms, not in one that reads the same', () => {
    const before = file({ older: OLDER })
    const [sheet, topic] = read(before).units.filter(({ text }) => text === `회의 ${WAS}`)
    const change = (unit: typeof sheet) => {
      const after = editXmind(before, editsOf([unit!], WAS, NOW), [])
      return [partOf(after, 'content.json'), partOf(after, 'content.xml')]
    }
    expect(change(sheet)).toEqual([
      CONTENT.replace(WAS, NOW),
      OLDER.replace(`</topic><title>회의 ${WAS}`, `</topic><title>회의 ${NOW}`),
    ])
    expect(change(topic)[1]).toBe(OLDER.replace(WAS, NOW))
  })

  it('is read from the older form alone', () => {
    const before = file({ content: null, older: OLDER })
    expect(placesOf(read(before), WAS)).toHaveLength(10)
    const after = changeValue(xmind, before, WAS, NOW)
    expect(partOf(after, 'content.xml')).toBe(OLDER.replaceAll(WAS, NOW))
  })
})

describe('the map engine', () => {
  it('opens the changed file and shows the new text', async () => {
    const after = changeValue(xmind, file({ older: OLDER }), WAS, NOW)
    const opened = await openXmind(after)
    if (opened.status !== 'ok') throw new Error(opened.detail)
    const view = sheetToView(opened.document.sheets[0]!)
    const all = JSON.stringify(view)
    expect(view.title).toBe(`회의 ${NOW}`)
    expect(all).toContain(`${NOW} 😀`)
    expect(all).toContain(`노트 & ${NOW}`)
    expect(all).toContain(`요약 ${NOW}`)
    expect(all.replace(`https://a.b/${WAS}`, '')).not.toContain(WAS)
  })
})

describe('text that JSON writes in its own way', () => {
  it('is escaped where it has to be', () => {
    const before = file({ content: '[{"rootTopic":{"id":"r","title":"가\\t나\\\\다"}}]' })
    const [unit] = read(before).units
    expect(unit!.text).toBe('가\t나\\다')
    const after = editXmind(before, [{ unitId: unit!.id, start: 2, end: 3, text: '"\\A&' }], [])
    expect(partOf(after, 'content.json')).toBe(
      '[{"rootTopic":{"id":"r","title":"가\\t\\"\\\\A&\\\\다"}}]',
    )
  })

  it('may stand behind a mark, or be very long', () => {
    const long = '가나 '.repeat(200_000)
    const before = file({ content: `\ufeff[{"rootTopic":{"id":"r","title":"${long}${WAS}"}}]` })
    expect(partOf(changeValue(xmind, before, WAS, NOW), 'content.json')).toContain(`${long}${NOW}`)
  })
})

describe('a file that is not a map to be read', () => {
  const refused = (bytes: Uint8Array) => {
    const result = readXmind(bytes)
    return 'refused' in result ? result.refused : null
  }

  it('is refused with the reason', () => {
    expect(refused(file())).toBeNull()
    const locked = '{"file-entries":{"content.json":{"encryption-data":{"salt":"x"}}}}'
    expect(refused(file({ content: 'x' }, [{ name: 'manifest.json', data: locked }]))).toBe(
      'password',
    )
    const older = '<manifest><file-entry><encryption-data/></file-entry></manifest>'
    expect(refused(file({}, [{ name: 'META-INF/manifest.xml', data: older }]))).toBe('password')
    expect(refused(file({ content: null }))).toBe('damaged')
    expect(refused(file({ content: '[{]' }))).toBe('damaged')
    expect(refused(Buffer.from('no zip'))).toBe('damaged')
  })

  it('has nothing to read when its content is another kind of JSON', () => {
    for (const content of ['{}', '[1,null,{"rootTopic":3}]', '"a"', '[]', '{"title":[1]}']) {
      expect(read(file({ content })).units).toEqual([])
    }
  })

  it('throws for typed values, overlaps and units it does not have', () => {
    const [unit] = read(file()).units
    const edit = (start: number, end: number) => ({ unitId: unit!.id, start, end, text: 'x' })
    expect(() => editXmind(file(), [edit(0, 3), edit(2, 4)], [])).toThrow()
    expect(() => editXmind(file(), [{ ...edit(0, 1), unitId: 'z' }], [])).toThrow()
    expect(() => editXmind(file(), [], [{ unitId: '0', number: 1 }])).toThrow()
  })
})
