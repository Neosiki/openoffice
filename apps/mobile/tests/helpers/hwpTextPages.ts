/**
 * Hangul documents built with the page engine for the text layer of a PDF
 * (hwp-pdf-text-chromium.test.ts): each holds text a page does not show, or a
 * layout that is hard to read back. Hidden text has the Korean word for a secret in it.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import initEngine, { HwpDocument } from '@rhwp/core'
import { ENGINE_DIR } from '../../config/flowEngine'

const HWP = fileURLToPath(new URL('../../../hwp/', import.meta.url))

export interface TextPage {
  readonly svg: string
  readonly width: number
  readonly height: number
  readonly textLayout: string
}

export async function startEngine(): Promise<void> {
  // The engine measures fonts it does not know with the host's canvas.
  Object.assign(globalThis, {
    measureTextWidth: (font: string, text: string) => {
      const size = parseFloat(/([\d.]+)px/.exec(font)?.[1] ?? '16')
      return [...text].reduce(
        (sum, char) => sum + ((char.codePointAt(0) as number) < 0x2000 ? size / 2 : size),
        0,
      )
    },
  })
  await initEngine({ module_or_path: readFileSync(join(ENGINE_DIR, 'rhwp_bg.wasm')) })
}

export function pagesOf(doc: HwpDocument): TextPage[] {
  return Array.from({ length: doc.pageCount() }, (_, page) => {
    const info = JSON.parse(doc.getPageInfo(page)) as { width: number; height: number }
    return {
      svg: doc.renderPageSvgWithProfile(page, 'print'),
      width: info.width,
      height: info.height,
      textLayout: doc.getPageTextLayout(page),
    }
  })
}

export const openFixture = (name: string): HwpDocument =>
  new HwpDocument(new Uint8Array(readFileSync(join(HWP, 'tests/fixtures', name))))

interface Answer {
  ok?: boolean
  paraIdx: number
  controlIdx: number
  cellPath: unknown
}

function done(json: string): Answer {
  const answer = JSON.parse(json) as Answer
  if (answer.ok === false) throw new Error(`the engine refused: ${json}`)
  return answer
}

/** A blank page with `texts` as its paragraphs. */
export function written(...texts: string[]): HwpDocument {
  const doc = new HwpDocument(
    new Uint8Array(readFileSync(join(HWP, 'src/renderer/assets/blank.hwp'))),
  )
  texts.forEach((text, index) => {
    if (index > 0) done(doc.splitParagraph(0, index - 1, [...(texts[index - 1] as string)].length))
    done(doc.insertText(0, index, 0, text))
  })
  return doc
}

const color = (doc: HwpDocument, para: number, from: number, to: number, textColor: string) =>
  done(doc.applyCharFormat(0, para, from, to, JSON.stringify({ textColor })))

interface Box {
  readonly para: number
  readonly shapeType: 'textbox' | 'rectangle'
  readonly width: number
  readonly height: number
  readonly left: number
  readonly top: number
}

function box(doc: HwpDocument, place: Box, props: Record<string, unknown> = {}): Answer {
  const made = done(
    doc.createShapeControl(
      JSON.stringify({
        sectionIdx: 0,
        paraIdx: place.para,
        charOffset: 0,
        width: place.width,
        height: place.height,
        horzOffset: place.left,
        vertOffset: place.top,
        treatAsChar: false,
        textWrap: 'InFrontOfText',
        shapeType: place.shapeType,
      }),
    ),
  )
  done(doc.setShapeProperties(0, made.paraIdx, made.controlIdx, JSON.stringify(props)))
  return made
}

/** White and nearly white letters, a memo, a field's prompt, beside plain and gray text. */
export function unseenTextDocument(): HwpDocument {
  const doc = written(
    '보이는 첫 문장입니다.',
    '흰글자비밀 뒤의 보이는 말',
    '메모 달린 문장',
    '누름틀 자리: ',
    '거의흰비밀 그리고 회색글',
  )
  color(doc, 1, 0, 5, '#ffffff')
  color(doc, 4, 0, 5, '#fcfcfc')
  color(doc, 4, 6, 13, '#aaaaaa')
  done(doc.insertMemo(0, 2, 0, 2, JSON.stringify({ author: '작성자비밀', text: '메모비밀' })))
  done(doc.insertClickHereField(0, 3, 7, '안내문비밀', '도움말비밀', '이름비밀', true))
  return doc
}

/** One line under a filled box, white letters on a dark one, and a text box cut short. */
export function coveredTextDocument(): HwpDocument {
  const doc = written('덮개 위의 줄', '', '', '덮인글비밀', '', '', '덮개 아래의 줄')
  const lines = (JSON.parse(doc.getPageTextLayout(0)) as { runs: { text: string; y: number }[] })
    .runs
  const y = (lines.find((run) => run.text === '덮인글비밀') as { y: number }).y
  // 75 units to a CSS pixel
  const top = Math.round((y - 6) * 75)
  box(
    doc,
    { para: 0, shapeType: 'rectangle', width: 30000, height: 2400, left: 7000, top },
    { fillType: 'solid', fillBgColor: 0x336699, fillAlpha: 0 },
  )
  const dark = box(
    doc,
    { para: 0, shapeType: 'textbox', width: 20000, height: 4000, left: 9000, top: 36000 },
    { fillType: 'solid', fillBgColor: 0x222222, fillAlpha: 0 },
  )
  const light = '어두운 상자의 흰 글자'
  done(doc.insertTextInCell(0, dark.paraIdx, dark.controlIdx, 0, 0, 0, light))
  done(
    doc.applyCharFormatInCell(
      0,
      dark.paraIdx,
      dark.controlIdx,
      0,
      0,
      0,
      [...light].length,
      JSON.stringify({ textColor: '#ffffff' }),
    ),
  )
  return doc
}

/** A text box turned by 30 degrees. */
export function turnedBoxDocument(): HwpDocument {
  const doc = written('돌린 상자가 있는 문서', '둘째 줄')
  const made = box(
    doc,
    { para: 0, shapeType: 'textbox', width: 18000, height: 6000, left: 20000, top: 30000 },
    { rotationAngle: 30 },
  )
  done(doc.insertTextInCell(0, made.paraIdx, made.controlIdx, 0, 0, 0, '돌린 글상자 안의 글'))
  return doc
}

export const scriptsDocument = (): HwpDocument =>
  written(
    '漢字와 한글 大韓民國',
    '옛한글 ᄒᆞᆫ글 나랏말ᄊᆞ미',
    '이모지 😀 👍🏽 끝',
    'カタカナ ひらがな',
    '뷁 쀍 똠방각하',
    'English words, 123.45 (test)',
  )

/** Header, footer, a footnote and two columns. */
export function columnsDocument(): HwpDocument {
  const body = Array.from({ length: 70 }, (_, at) => `다단 본문의 문장 ${at + 1}번입니다.`)
  const doc = written('각주가 달린 문단입니다', body.join(' '))
  const note = done(doc.insertFootnote(0, 0, 2))
  done(doc.insertTextInFootnote(0, 0, note.controlIdx, 0, 0, '각주에 적은 글'))
  for (const [isHeader, text] of [
    [true, '머리말 글자'],
    [false, '꼬리말 글자'],
  ] as const) {
    done(doc.createHeaderFooter(0, isHeader, 0))
    done(doc.insertTextInHeaderFooter(0, isHeader, 0, 0, 0, text))
  }
  done(doc.setColumnDef(0, 2, 0, 1, 1134))
  return doc
}

/** A table with a table in its last cell. */
export function nestedTableDocument(): HwpDocument {
  const doc = written('표 앞의 글', '표 뒤의 글')
  const table = done(doc.createTable(0, 0, 6, 2, 2))
  const cells = ['왼쪽 칸', '오른쪽 칸', '아래 칸']
  cells.forEach((text, cell) =>
    done(doc.insertTextInCell(0, table.paraIdx, table.controlIdx, cell, 0, 0, text)),
  )
  const inner = done(
    doc.createTableInCellByPath(
      0,
      table.paraIdx,
      JSON.stringify([{ controlIndex: table.controlIdx, cellIndex: 3, cellParaIndex: 0 }]),
      0,
      JSON.stringify({ rowCount: 1, colCount: 2 }),
    ),
  )
  done(
    doc.insertTextInCellByPath(0, table.paraIdx, JSON.stringify(inner.cellPath), 0, '안쪽 표 글'),
  )
  return doc
}

/** `doc` reopened from HWPX with its section XML changed. */
async function withSection(doc: HwpDocument, change: (xml: string) => string) {
  const zip = await JSZip.loadAsync(doc.exportHwpx())
  const part = 'Contents/section0.xml'
  const xml = await (zip.file(part) as JSZip.JSZipObject).async('string')
  const changed = change(xml)
  if (changed === xml) throw new Error('the section XML was not changed')
  zip.file(part, changed)
  return new HwpDocument(await zip.generateAsync({ type: 'uint8array' }))
}

/** The nested table with every cell written vertically. */
export const verticalCellsDocument = (): Promise<HwpDocument> =>
  withSection(nestedTableDocument(), (xml) =>
    xml.replace(/(<hp:subList[^>]*textDirection=")HORIZONTAL/g, '$1VERTICAL'),
  )

const SUB_LIST =
  '<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="TOP" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">'

/** A paragraph with a hidden comment (a control of its own in Hangul) in front of its text. */
export const hiddenCommentDocument = (): Promise<HwpDocument> =>
  withSection(written('숨은 설명이 달린 문단'), (xml) =>
    xml.replace(
      /(<hp:run charPrIDRef="\d+">)(<hp:t>)/,
      `$1<hp:ctrl><hp:hiddenComment>${SUB_LIST}<hp:p id="0" paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="0"><hp:t>숨은설명비밀</hp:t></hp:run></hp:p></hp:subList></hp:hiddenComment></hp:ctrl>$2`,
    ),
  )
