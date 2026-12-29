import { beforeEach, describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import {
  commitSaved,
  createBlankPptx,
  openPptx,
  patchSlideXml,
  type GroupElement,
  type OpenedPptx,
  type TableElement,
  type TextElement,
} from '@genoffice/pptx-engine'
import { runTxn } from '../src/ops/executor'
import '../src/ops/index'

/** What the model does not hold: an effect, a theme shade, an extension, a misspelling mark. */
const RICH =
  '<a:rPr lang="ko-KR" altLang="en-US" b="true" err="1"><a:solidFill><a:schemeClr val="accent2"><a:lumMod val="75000"/></a:schemeClr></a:solidFill>' +
  '<a:effectLst><a:glow rad="63500"><a:srgbClr val="ffcc00"/></a:glow></a:effectLst><a:latin typeface="+mj-lt"/></a:rPr>'
const PLAIN = '<a:rPr lang="en-US" dirty="0"/>'
const END = '<a:endParaRPr lang="ko-KR" altLang="en-US" sz="2800" dirty="0"/>'
const run = (rPr: string, text: string): string => `<a:r>${rPr}<a:t>${text}</a:t></a:r>`
const FIELD =
  '<a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="en-US" smtClean="0"/><a:pPr/><a:t>7</a:t></a:fld>'

const FIRST = `<a:p><a:pPr marL="0" indent="0"><a:buNone/></a:pPr>${run(RICH, '모둠에서')}${run(PLAIN, ' &quot;a&quot; ')}${END}</a:p>`
const SECOND = `<a:p>${run(PLAIN, 'second')}<a:br>${PLAIN}</a:br>${run(RICH, '줄')}</a:p>`
const BLANK = `<a:p>${END}</a:p>`
const THIRD = `<a:p><a:pPr lvl="1"/>${FIELD}${run(PLAIN, ' / 9')}</a:p>`
const BODY = [FIRST, SECOND, BLANK, THIRD]
/** Boxes that begin with paragraphs of no run at all */
const BARE = ['<a:p/>', '<a:p><a:pPr algn="ctr"/></a:p>', `<a:p>${run(PLAIN, 'text')}</a:p>`]

const xfrm = '<a:xfrm><a:off x="0" y="0"/><a:ext cx="4000000" cy="2000000"/></a:xfrm>'
const shape = (id: number, paras: string): string =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="s${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
  `<p:txBody><a:bodyPr/><a:lstStyle/>${paras}</p:txBody></p:sp>`
const ELEMENTS =
  shape(5, BARE.join('')) +
  shape(10, BODY.join('')) +
  `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="20" name="g"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${xfrm.replace('</a:xfrm>', '<a:chOff x="0" y="0"/><a:chExt cx="4000000" cy="2000000"/></a:xfrm>')}</p:grpSpPr>${shape(21, BODY.join(''))}</p:grpSp>` +
  `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="30" name="t"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${xfrm.replaceAll('a:xfrm', 'p:xfrm')}` +
  `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="4000000"/></a:tblGrid><a:tr h="2000000"><a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${BODY.join('')}</a:txBody><a:tcPr/></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`

let opened: OpenedPptx

beforeEach(async () => {
  const zip = await JSZip.loadAsync(await createBlankPptx())
  const path = 'ppt/slides/slide1.xml'
  const xml = await zip.file(path)!.async('string')
  zip.file(path, xml.replace('</p:spTree>', `${ELEMENTS}</p:spTree>`))
  opened = await openPptx(await zip.generateAsync({ type: 'uint8array' }))
})

const slide = () => opened.deck.slides[0]!
const byName = <T>(name: string): T => slide().elements.find((e) => e.name === name) as T

/** The three places text is edited in, and the paragraphs each is written as. */
const places = {
  shape: {
    text: () => byName<TextElement>('s10').text!,
    set: (paragraphs: unknown[]) =>
      runTxn(opened, {
        ops: [
          { op: 'setText', target: { slide: 0, el: byName<TextElement>('s10').id }, paragraphs },
        ],
      }),
    part: 0,
  },
  'group member': {
    text: () => (byName<GroupElement>('g').children[0] as TextElement).text!,
    set: (paragraphs: unknown[]) => {
      const g = byName<GroupElement>('g')
      return runTxn(opened, {
        ops: [
          { op: 'setText', group: g.id, target: { slide: 0, el: g.children[0]!.id }, paragraphs },
        ],
      })
    },
    part: 1,
  },
  'table cell': {
    text: () => byName<TableElement>('t').rows[0]![0]!.text!,
    set: (paragraphs: unknown[]) =>
      runTxn(opened, {
        ops: [
          {
            op: 'setTableCell',
            target: { slide: 0, el: byName<TableElement>('t').id },
            row: 0,
            col: 0,
            paragraphs,
          },
        ],
      }),
    part: 2,
  },
}

describe.each(Object.entries(places))('an edited %s', (_name, place) => {
  const written = (): string[] => {
    const body = patchSlideXml(slide())
      .match(/<([ap]:txBody)>[\s\S]*?<\/\1>/g)!
      .slice(-3)[place.part]!
    return body.match(/<a:p>[\s\S]*?<\/a:p>/g)!
  }
  /** The text as the editor sends it back: every run traced, its look stated. */
  const asEdited = () =>
    place.text().paragraphs.map((p, srcPara) => ({
      srcPara,
      level: p.level ?? 0,
      runs: p.runs.map((r, srcRun) => ({
        srcRun,
        text: r.text,
        bold: !!r.bold,
        italic: !!r.italic,
        underline: !!r.underline,
        strike: !!r.strike,
        baseline: 0,
        ...(r.field ? { field: r.field } : {}),
      })),
    }))

  it('nothing changed: every byte stays', () => {
    expect(place.set(asEdited()).applied).toBe(true)
    expect(written()).toEqual(BODY)
  })

  it('a run split in two keeps what the model does not hold, and the rest of the text its bytes', () => {
    const edit = asEdited()
    const [r] = edit[0]!.runs
    edit[0]!.runs.splice(0, 1, { ...r!, text: '모둠' }, { ...r!, text: '에서', italic: true })
    place.set(edit)
    expect(written()).toEqual([
      FIRST.replace(
        run(RICH, '모둠에서'),
        run(RICH, '모둠') + run(RICH.replace('<a:rPr', '<a:rPr i="1"'), '에서'),
      ),
      ...BODY.slice(1),
    ])
  })

  it('a paragraph split by Enter leaves both halves its properties and its mark', () => {
    const edit = asEdited()
    const [first] = edit
    const [r, tail] = first!.runs
    edit.splice(
      0,
      1,
      { ...first!, runs: [{ ...r!, text: '모둠' }] },
      { ...first!, runs: [{ ...r!, text: '에서' }, tail!] },
    )
    place.set(edit)
    const pPr = '<a:pPr marL="0" indent="0"><a:buNone/></a:pPr>'
    expect(written()).toEqual([
      `<a:p>${pPr}${run(RICH, '모둠')}${END}</a:p>`,
      `<a:p>${pPr}${run(RICH, '에서')}${run(PLAIN, ' &quot;a&quot; ')}${END}</a:p>`,
      ...BODY.slice(1),
    ])
  })

  it('a run joined to the paragraph before is still the run it was there', () => {
    const edit = asEdited()
    const [first, second] = edit
    const joined = second!.runs.map((r) => ({ ...r, srcPara: 1 }))
    edit.splice(0, 2, { ...first!, runs: [...first!.runs, ...joined] })
    place.set(edit)
    expect(written()).toEqual([
      FIRST.replace(END, SECOND.slice('<a:p>'.length, -'</a:p>'.length) + END),
      BLANK,
      THIRD,
    ])
  })

  it('text typed into an empty paragraph takes the look of its mark; a cleared one leaves it to the mark', () => {
    const edit = asEdited()
    edit[2]!.runs[0]!.text = '새 글'
    edit[0]!.runs = [{ ...edit[0]!.runs[0]!, text: '' }]
    place.set(edit)
    const [cleared, , typed] = written()
    expect(typed).toBe(
      `<a:p><a:r><a:rPr lang="ko-KR" altLang="en-US" sz="2800" dirty="0"/><a:t>새 글</a:t></a:r>${END}</a:p>`,
    )
    expect(cleared).not.toContain('<a:r>')
    expect(cleared).toContain(RICH.replace(/a:rPr/g, 'a:endParaRPr'))
  })

  it('a blank line broken off after a field is not a second field', () => {
    const edit = asEdited()
    const [number] = edit[3]!.runs
    const { field: _field, ...look } = number!
    edit.push({ ...edit[3]!, runs: [{ ...look, text: '' }] })
    place.set(edit)
    const lines = written()
    expect(lines.slice(0, 4)).toEqual(BODY)
    expect(lines[4]).not.toContain('<a:fld')
    expect(lines[4]).toMatch(/<a:endParaRPr [^>]*lang="en-US"/)
  })

  it('an empty paragraph given another size keeps it in its mark', () => {
    const edit = asEdited() as Array<{ runs: Array<{ fontSize?: number }> }>
    edit[2]!.runs[0]!.fontSize = 40
    place.set(edit)
    expect(written()).toEqual([
      FIRST,
      SECOND,
      `<a:p>${END.replace('sz="2800"', 'sz="4000"')}</a:p>`,
      THIRD,
    ])
  })

  it('a line break typed into a run is as large as the run', () => {
    const edit = asEdited()
    const [r] = edit[0]!.runs
    edit[0]!.runs.splice(
      0,
      1,
      { ...r!, text: '모둠' },
      { ...r!, text: '\n' },
      { ...r!, text: '에서' },
    )
    place.set(edit)
    expect(written()[0]).toContain(`${run(RICH, '모둠')}<a:br>${RICH}</a:br>${run(RICH, '에서')}`)
  })

  it('alignment and level change in the paragraph they were set on alone', () => {
    const edit = asEdited() as Array<ReturnType<typeof asEdited>[number] & { align?: string }>
    edit[0]!.align = 'center'
    edit[3]!.level = 2
    place.set(edit)
    expect(written()).toEqual([
      FIRST.replace('<a:pPr marL', '<a:pPr algn="ctr" marL'),
      SECOND,
      BLANK,
      THIRD.replace('lvl="1"', 'lvl="2"'),
    ])
  })

  it('a second edit after a save starts from what the first one wrote', () => {
    const edit = asEdited()
    const [r] = edit[0]!.runs
    edit[0]!.runs.splice(0, 1, { ...r!, text: '모둠' }, { ...r!, text: '에서', italic: true })
    place.set(edit)
    commitSaved(opened)
    const again = asEdited()
    const [a, b, tail] = again[0]!.runs
    again[0]!.runs = [b!, a!, tail!]
    place.set(again)
    expect(written()).toEqual([
      FIRST.replace(
        run(RICH, '모둠에서'),
        run(RICH.replace('<a:rPr', '<a:rPr i="1"'), '에서') + run(RICH, '모둠'),
      ),
      ...BODY.slice(1),
    ])
  })
})

describe('paragraphs without a run', () => {
  const setText = (first: unknown[], text = 'text') =>
    runTxn(opened, {
      ops: [
        {
          op: 'setText',
          target: { slide: 0, el: byName<TextElement>('s5').id },
          paragraphs: [
            { srcPara: 0, runs: first },
            { srcPara: 1, runs: [{ text: '' }] },
            { srcPara: 2, runs: [{ text, srcRun: 0 }] },
          ],
        },
      ],
    })
  const written = (): string[] =>
    patchSlideXml(slide())
      .match(/name="s5"[\s\S]*?<\/p:sp>/)![0]
      .match(/<a:p\/>|<a:p>[\s\S]*?<\/a:p>/g)!

  it('stay as they are when the text beside them is edited', () => {
    setText([{ text: '' }], 'texts')
    expect(written()).toEqual([...BARE.slice(0, 2), BARE[2]!.replace('>text<', '>texts<')])
  })

  it('take a look that is set on them, and text', () => {
    setText([{ text: '', bold: true }])
    expect(written()[0]).toMatch(/^<a:p><a:endParaRPr[^>]* b="1"[^>]*\/><\/a:p>$/)
    setText([{ text: 'new' }])
    expect(written()[0]).toContain('<a:t>new</a:t>')
    expect(written().slice(1)).toEqual(BARE.slice(1))
  })
})
