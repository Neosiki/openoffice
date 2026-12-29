/**
 * PowerPoint files read as paragraphs and changed in place: slides in the order they are
 * shown, their notes, comments, tables, diagrams and charts, and the masters behind them.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { openPptx } from '@genoffice/pptx-engine'
import { describe, expect, it } from 'vitest'
import { editSlides, readSlides } from '../src/main/projects/bundle/files/slides'
import { changeValue, editsOf, expectSameTags, placesOf, textOfFile } from './helpers/bundle-edits'
import { changedParts, partOf } from './helpers/bundle-files'
import {
  chartPart,
  diagramData,
  diagramDrawing,
  drawn,
  officeFile,
  XML,
  xmlns,
} from './helpers/bundle-office'

const slides = { read: readSlides, edit: editSlides }
const WAS = '3월 13일'
const NOW = '3월 21일'

const shape = (...paragraphs: string[]) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="2" name="제목 ${WAS}"/><p:nvPr/></p:nvSpPr><p:txBody><a:bodyPr/><a:lstStyle/>${paragraphs.join('')}</p:txBody></p:sp>`
const cell = (text: string) =>
  `<a:tc><a:txBody><a:bodyPr/>${drawn(text)}</a:txBody><a:tcPr/></a:tc>`
const grid = (...rows: string[][]) =>
  `<p:graphicFrame><a:graphic><a:graphicData uri="urn:table"><a:tbl><a:tblPr/>${rows
    .map((cells) => `<a:tr h="1">${cells.map(cell).join('')}</a:tr>`)
    .join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
const page = (root: string, ...inside: string[]) =>
  `${XML}<p:${root}${xmlns('p', 'a', 'r', 'mc', 'm')}><p:cSld><p:spTree>${inside.join('')}</p:spTree></p:cSld></p:${root}>`
const auto = (type: string, text: string) =>
  `<a:p><a:r><a:t>오늘 </a:t></a:r><a:fld id="{1}" type="${type}"><a:rPr/><a:t>${text}</a:t></a:fld></a:p>`

/** the second file is the first slide shown */
const deck = () =>
  officeFile(
    {
      'ppt/presentation.xml': `${XML}<p:presentation${xmlns('p', 'r', 'a')}><p:sldMasterIdLst><p:sldMasterId id="1" r:id="rM"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rB"/><p:sldId id="257" r:id="rA"/></p:sldIdLst></p:presentation>`,
      'ppt/slides/slide1.xml': page(
        'sld',
        shape(drawn(`둘째 장 ${WAS}`)),
        grid(['날짜', `2027년 ${WAS}`], ['장소', '시민회관']),
      ),
      'ppt/slides/slide2.xml': page(
        'sld',
        shape(
          drawn('첫 장 3월 ', '13', '일'),
          auto('datetime1', `2027년 ${WAS}`),
          auto('slidenum', '13'),
        ),
        `<p:grpSp><p:grpSpPr/>${shape(drawn(`묶인 도형 ${WAS}`))}</p:grpSp>`,
        '<p:graphicFrame><a:graphic><a:graphicData uri="urn:chart"/></a:graphic></p:graphicFrame>',
      ),
      'ppt/slides/slide9.xml': page('sld', shape(drawn(`지운 장 ${WAS}`))),
      'ppt/slideMasters/slideMaster1.xml': page('sldMaster', shape(drawn(`마스터 ${WAS}`))),
      'ppt/slideLayouts/slideLayout1.xml': page('sldLayout', shape(drawn(`레이아웃 ${WAS}`))),
      'ppt/notesSlides/notesSlide1.xml': page('notes', shape(drawn(`노트 ${WAS}`))),
      'ppt/comments/comment1.xml': `${XML}<p:cmLst${xmlns('p')}><p:cm authorId="0" dt="2027-03-01T00:00:00" idx="1"><p:pos x="1" y="1"/><p:text>메모 ${WAS} 맞나요?</p:text></p:cm></p:cmLst>`,
      'ppt/comments/modernComment_1.xml': `${XML}<p188:cmLst${xmlns('p188', 'a')}><p188:cm id="{1}"><p188:replyLst><p188:reply id="{2}"><p188:txBody><a:bodyPr/>${drawn(`답글 ${WAS}`)}</p188:txBody></p188:reply></p188:replyLst><p188:txBody><a:bodyPr/>${drawn(`새 메모 ${WAS}`)}</p188:txBody></p188:cm></p188:cmLst>`,
      'ppt/charts/chart1.xml': chartPart({
        title: [`${WAS} 예산`],
        name: ['Sheet1!$B$1', '예산'],
        headings: ['Sheet1!$A$2:$A$3', WAS, '합계'],
        numbers: ['Sheet1!$B$2:$B$3', 'General', '1250000', '10'],
      }),
      'ppt/diagrams/data1.xml': diagramData('rDrawing', `도식 ${WAS}`),
      'ppt/diagrams/drawing1.xml': diagramDrawing(`도식 ${WAS}`),
    },
    {
      'ppt/presentation.xml': [
        ['rM', 'slideMaster', 'slideMasters/slideMaster1.xml'],
        ['rA', 'slide', 'slides/slide1.xml'],
        ['rB', 'slide', '/ppt/slides/slide2.xml'],
      ],
      'ppt/slides/slide1.xml': [
        ['rC', 'comments', '../comments/comment1.xml'],
        ['rD', 'comments', '../comments/modernComment_1.xml'],
      ],
      'ppt/slides/slide2.xml': [
        ['rL', 'slideLayout', '../slideLayouts/slideLayout1.xml'],
        ['rN', 'notesSlide', '../notesSlides/notesSlide1.xml'],
        ['rChart', 'chart', '../charts/chart1.xml'],
        ['rData', 'diagramData', '../diagrams/data1.xml'],
        ['rDrawing', 'diagramDrawing', '../diagrams/drawing1.xml'],
      ],
    },
  )

const EDITABLE = [
  `slide 1: 첫 장 ${WAS}`,
  `slide 1: 묶인 도형 ${WAS}`,
  `chart 1: ${WAS} 예산`,
  `slide 1: 도식 ${WAS}`,
  `notes 1: 노트 ${WAS}`,
  `slide 2: 둘째 장 ${WAS}`,
  `slide 2: 2027년 ${WAS}`,
  `comment 2: 메모 ${WAS} 맞나요?`,
  `comment 2: 답글 ${WAS}`,
  `comment 2: 새 메모 ${WAS}`,
  `master: 마스터 ${WAS}`,
  `master: 레이아웃 ${WAS}`,
]
const SHOWN = [`slide 1: 2027년 ${WAS} [auto-date]`, `chart 1: ${WAS} [chart-data]`]

const read = (bytes: Uint8Array) => textOfFile(slides, bytes)

describe('a value anywhere in a PowerPoint file', () => {
  it('is found once in each place, on the slide it is shown on', () => {
    const file = read(deck())
    expect(placesOf(file, WAS).sort()).toEqual([...EDITABLE, ...SHOWN].sort())
    expect(file.tracked).toBe(false)
    const inTable = file.units.find(
      ({ text, where }) => text === `2027년 ${WAS}` && where.slide === 2,
    )
    expect(inTable?.rowLabel).toBe('날짜')
    expect(file.units.find(({ text }) => text === '13')?.manual).toBe('field')
    expect(placesOf(file, '1250000')).toEqual(['chart 1: 1250000 [chart-data]'])
  })

  it('is changed in every place that can change, and nothing but its characters is', () => {
    const before = deck()
    const after = changeValue(slides, before, WAS, NOW)
    expect(placesOf(read(after), NOW).sort()).toEqual(
      EDITABLE.map((place) => place.replace(WAS, NOW)).sort(),
    )
    expect(placesOf(read(after), WAS).sort()).toEqual([...SHOWN].sort())
    const changed = changedParts(before, after)
    expect(changed).toHaveLength(10)
    // a slide that was taken out of the show, and the names of shapes, are left alone
    expect(changed).not.toContain('ppt/slides/slide9.xml')
    expectSameTags(before, after, changed)
    expect(partOf(after, 'ppt/diagrams/drawing1.xml')).toContain(`도식 ${NOW}`)
    expect(partOf(after, 'ppt/slides/slide2.xml')).toContain(drawn('첫 장 3월 ', '21', '일'))
  })

  it('is changed in one place without any other text moving', () => {
    const before = deck()
    const { units } = read(before)
    for (const unit of units.filter(({ text, editable }) => editable && text.includes(WAS))) {
      const now = read(editSlides(before, editsOf([unit], WAS, NOW), [])).units
      expect(now.filter((other, n) => other.text !== units[n]!.text)).toEqual([
        { ...unit, text: unit.text.replace(WAS, NOW) },
      ])
    }
  })
})

describe('the ways PowerPoint writes text', () => {
  const one = (...inside: string[]) =>
    officeFile(
      {
        'ppt/presentation.xml': `${XML}<p:presentation${xmlns('p', 'r')}><p:sldIdLst><p:sldId id="256" r:id="r1"/></p:sldIdLst></p:presentation>`,
        'ppt/slides/slide1.xml': page('sld', ...inside),
      },
      { 'ppt/presentation.xml': [['r1', 'slide', 'slides/slide1.xml']] },
    )

  it('keeps a line break inside a paragraph, and spaces as they are', () => {
    const file = one(
      shape(
        '<a:p><a:r><a:t> 시민회관</a:t></a:r><a:br><a:rPr/></a:br><a:r><a:t>2층 &amp; 대강당 </a:t></a:r><a:endParaRPr/></a:p>',
      ),
    )
    expect(read(file).units.map(({ text }) => text)).toEqual([' 시민회관\n2층 & 대강당 '])
    const after = changeValue(slides, file, '시민회관\n2층', '문화센터 3층')
    expect(read(after).units.map(({ text }) => text)).toEqual([' 문화센터\n3층 & 대강당 '])
    expectSameTags(file, after, ['ppt/slides/slide1.xml'])
    expect(partOf(after, 'ppt/slides/slide1.xml')).toContain('3층 &amp; 대강당 ')
  })

  it('reads a chart once that two slides share', () => {
    const file = officeFile(
      {
        'ppt/presentation.xml': `${XML}<p:presentation${xmlns('p', 'r')}><p:sldIdLst><p:sldId id="256" r:id="r1"/><p:sldId id="257" r:id="r2"/></p:sldIdLst></p:presentation>`,
        'ppt/slides/slide1.xml': page('sld', shape(drawn('하나'))),
        'ppt/slides/slide2.xml': page('sld', shape(drawn('둘'))),
        'ppt/charts/chart1.xml': chartPart({
          title: [`${WAS} 예산`],
          name: ['Sheet1!$B$1', '예산'],
          headings: ['Sheet1!$A$2', '합계'],
          numbers: ['Sheet1!$B$2', 'General', '1'],
        }),
      },
      {
        'ppt/presentation.xml': [
          ['r1', 'slide', 'slides/slide1.xml'],
          ['r2', 'slide', 'slides/slide2.xml'],
        ],
        'ppt/slides/slide1.xml': [
          ['r1', 'chart', '../charts/chart1.xml'],
          ['r2', 'chart', '../charts/chart1.xml'],
        ],
        'ppt/slides/slide2.xml': [['r1', 'chart', '../charts/chart1.xml']],
      },
    )
    expect(placesOf(read(file), WAS)).toEqual([`chart 1: ${WAS} 예산`])
    expect(placesOf(read(changeValue(slides, file, WAS, NOW)), NOW)).toEqual([
      `chart 1: ${NOW} 예산`,
    ])
  })

  it('reads a shape once that is written for newer and older programs', () => {
    const file = one(
      `<mc:AlternateContent><mc:Choice Requires="a14">${shape(drawn(`식과 함께 ${WAS}`), '<a:p><m:oMath><m:r><m:t>x=3</m:t></m:r></m:oMath></a:p>')}</mc:Choice><mc:Fallback>${shape(drawn(`식과 함께 ${WAS}`))}</mc:Fallback></mc:AlternateContent>`,
    )
    expect(placesOf(read(file), WAS)).toEqual([`slide 1: 식과 함께 ${WAS}`])
    const after = changeValue(slides, file, WAS, NOW)
    expect(partOf(after, 'ppt/slides/slide1.xml').split(`식과 함께 ${NOW}`)).toHaveLength(3)
  })
})

describe('a PowerPoint file that is not to be read', () => {
  it('is refused, never an exception', () => {
    expect(readSlides(officeFile({ 'word/document.xml': '<a/>' }))).toEqual({ refused: 'damaged' })
    const whole = deck()
    for (let at = 0; at < whole.length; at += 101) {
      expect(() => readSlides(whole.subarray(0, at))).not.toThrow()
      const broken = whole.slice()
      broken[at] = broken[at]! ^ 0x55
      expect(() => readSlides(broken)).not.toThrow()
    }
  })
})

describe('the PowerPoint files of this repository', () => {
  const folder = join(__dirname, '../../../packages/pptx-engine/tests/fixtures')

  it('read, take one changed character and open again in the slide engine', async () => {
    for (const name of [
      '01_standard_business.pptx',
      '05_unicode_cjk_emoji.pptx',
      'notes/01-formatted-notes.pptx',
    ]) {
      const before = new Uint8Array(readFileSync(join(folder, name)))
      const { units } = read(before)
      const unit = units.find(({ where, editable }) => editable && where.area === 'slide')!
      const at = unit.text.search(/\S/)
      const after = editSlides(before, [{ unitId: unit.id, start: at, end: at + 1, text: '★' }], [])
      expect(
        read(after)
          .units.filter((other, n) => other.text !== units[n]!.text)
          .map(({ id }) => id),
        name,
      ).toEqual([unit.id])
      expect(changedParts(before, after), name).toHaveLength(1)
      expect(JSON.stringify(await openPptx(after)), name).toContain('★')
    }
  })
})
