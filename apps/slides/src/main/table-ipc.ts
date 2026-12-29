/**
 * What the table tools ask of the deck: a command on a table, a column fitted to its text, and the
 * styles there are to pick from.
 */
import { ipcMain } from 'electron'
import {
  BUILTIN_TABLE_STYLES,
  parseSlide,
  slideThemeContext,
  type Fill,
  type OpenedPptx,
  type SlideElement,
  type Stroke,
  type TableElement,
} from '@genoffice/pptx-engine'
import { matchesElementRef } from '@genoffice/pptx-engine/identity'
import type { TxnRequest, TxnResult } from '@genoffice/pptx-ops'
import { fittedColumnWidth } from '@genoffice/pptx-render'
import type { SlidesApi, TableStyleFlags, TableStyleSample } from '../shared/ipc'
import {
  getFontMetrics,
  makeMediaResolver,
  rebuildSlide,
  rebuildSlideWithReparse,
  sessions,
} from './session-state'
import type { Session } from './session-state'

type Args<K extends keyof SlidesApi> = Parameters<Extract<SlidesApi[K], (...a: never[]) => unknown>>

const SAMPLE = 5
const FLAGS = ['firstRow', 'lastRow', 'firstCol', 'lastCol', 'bandRow', 'bandCol'] as const

/** One color to stand for a fill in a picture the size of a stamp */
function colorOf(fill: Fill | undefined): string | null {
  if (fill?.type === 'solid') return fill.color
  if (fill?.type === 'gradient') return fill.stops[fill.stops.length >> 1]?.color ?? null
  return fill?.type === 'pattern' ? fill.fg : null
}

const lineColor = (stroke: Stroke | undefined): string | null => colorOf(stroke?.fill)

/** Every built-in table style on a small table of that slide: in its theme, with those of the options on. */
export function tableStyleSamples(
  opened: OpenedPptx,
  slideIndex: number,
  flags: TableStyleFlags,
): TableStyleSample[] {
  const { archive, deck } = opened
  const path = deck.slides[slideIndex]?.path
  if (!path) return []
  const on = FLAGS.filter((flag) => flags[flag])
    .map((flag) => ` ${flag}="1"`)
    .join('')
  const cell = '<a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>x</a:t></a:r></a:p></a:txBody></a:tc>'
  const row = `<a:tr h="100">${cell.repeat(SAMPLE)}</a:tr>`
  const table = (id: string) =>
    '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="2" name="t"/><p:cNvGraphicFramePr/><p:nvPr/>' +
    '</p:nvGraphicFramePr><p:xfrm><a:off x="0" y="0"/><a:ext cx="500" cy="500"/></p:xfrm><a:graphic>' +
    '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl>' +
    `<a:tblPr${on}><a:tableStyleId>${id}</a:tableStyleId></a:tblPr>` +
    `<a:tblGrid>${'<a:gridCol w="100"/>'.repeat(SAMPLE)}</a:tblGrid>${row.repeat(SAMPLE)}` +
    '</a:tbl></a:graphicData></a:graphic></p:graphicFrame>'
  const slideXml =
    '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
    'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree>' +
    '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>' +
    `${BUILTIN_TABLE_STYLES.map(({ id }) => table(id)).join('')}</p:spTree></p:cSld></p:sld>`
  const ctx = slideThemeContext(archive, path, archive.readText(path) ?? '')
  ctx.tableStyles = archive.readText('ppt/tableStyles.xml') ?? undefined
  const drawn = parseSlide({ path, slideXml, ctx }).elements as TableElement[]
  return drawn.map((el, i) => {
    const bg = colorOf(el.bgFill)
    return {
      id: BUILTIN_TABLE_STYLES[i]!.id,
      name: BUILTIN_TABLE_STYLES[i]!.name,
      ...(bg ? { bg } : {}),
      cells: el.rows.flat().map(({ fill, text }) => {
        const run = text?.paragraphs[0]?.runs[0]
        return { fill: colorOf(fill), ink: run?.color ?? '#000000', bold: run?.bold === true }
      }),
      across: el.lines?.h.map((line) => line.map(lineColor)) ?? [],
      down: el.lines?.v.map((line) => line.map(lineColor)) ?? [],
    }
  })
}

const tableAt = (
  session: Session | undefined,
  slideIndex: number,
  sourceId: string,
): { el: TableElement; at: number } | null => {
  const elements: SlideElement[] = session?.opened.deck.slides[slideIndex]?.elements ?? []
  const at = elements.findIndex((el) => matchesElementRef(el, sourceId))
  const el = elements[at]
  return el?.type === 'table' ? { el: el as TableElement, at } : null
}

export function registerTableIpc(
  sessionTxn: (session: Session, req: TxnRequest) => TxnResult | null,
): void {
  ipcMain.handle('slides:edit-table', (e, op: Args<'editTable'>[0]) => {
    const session = sessions.get(e.sender.id)
    const { slideIndex, sourceId, ops } = op
    const table = tableAt(session, slideIndex, sourceId)
    if (!session || !table) return null
    const target = { slide: slideIndex, el: sourceId }
    if (!sessionTxn(session, { ops: ops.map((one) => ({ ...one, target })) })) return null
    // a style shows in the model once the slide is read again; the table has a new id then, as it
    // has with rows or columns more or less
    const slide = ops.some((one) => one.op === 'setTableStyle')
      ? rebuildSlideWithReparse(session, slideIndex)
      : rebuildSlide(session, slideIndex)
    const id = session.opened.deck.slides[slideIndex]?.elements[table.at]?.id
    return slide && id ? { slide, sourceId: id } : null
  })

  ipcMain.handle('slides:draw-table', (e, op: Args<'drawTable'>[0]) => {
    const session = sessions.get(e.sender.id)
    const { slideIndex, offset, pen } = op
    if (!session?.opened.deck.slides[slideIndex]) return null
    const target = { slide: slideIndex }
    const done = sessionTxn(session, { ops: [{ op: 'drawTable', target, offset, ...pen }] })
    const slide = done && rebuildSlide(session, slideIndex)
    return slide ? { slide, sourceId: done.records![0]!.created![0]! } : null
  })

  ipcMain.handle('slides:fit-table-column', (e, op: Args<'fitTableColumn'>[0]) => {
    const session = sessions.get(e.sender.id)
    const { slideIndex, sourceId, col } = op
    const table = tableAt(session, slideIndex, sourceId)
    if (!session || !table) return null
    const { opened } = session
    const wEmu = fittedColumnWidth(table.el, col, opened.deck.size, {
      metrics: getFontMetrics(opened),
      media: makeMediaResolver(opened, opened.deck.slides[slideIndex]!.path),
    })
    if (wEmu === null) return null
    const target = { slide: slideIndex, el: sourceId }
    const done = sessionTxn(session, { ops: [{ op: 'setTableColWidth', target, col, wEmu }] })
    return done ? rebuildSlide(session, slideIndex) : null
  })

  ipcMain.handle('slides:table-style-samples', (e, op: Args<'tableStyleSamples'>[0]) => {
    const session = sessions.get(e.sender.id)
    return session ? tableStyleSamples(session.opened, op.slideIndex, op.flags) : []
  })
}
