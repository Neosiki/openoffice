// The blocks of one page as running text: headings, paragraphs, lists, tables, footnotes, pictures.
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import type { Params } from '@genoffice/i18n'
import { cssRgb } from '../../../../../../../pdf/src/renderer/DrawLayer'
import type { MobileStringKey } from '../../../../i18n/strings'
import { stripRect } from '../../features/ink/tape/TapeStrips'
import { isLifted, tapeKey } from '../../features/ink/tape/tapeModel'
import type { TapeCover } from '../../features/ink/tape/useTapeCover'
import {
  coveredSpans,
  hitRanges,
  rangesUnder,
  type CoveredSpan,
  type FlowBlock,
  type FlowBox,
  type FlowImage,
  type FlowPage,
  type FlowText,
} from '../../flow'
import { blockKey, captionKey, cellKey } from '../../flow/texts'
import type { PdfOpenedDocument } from '../model'
import { pageLinksOf, type PdfPageLink } from '../PdfLinkLayer'
import type { PdfPageHits } from '../PdfViewer'
import { FlowRun, type FlowLink, type MarkedRange } from './FlowRun'
import { drawPagePictures, partOfPicture, pictureSize } from './pagePictures'

/** The text on the page is about this large where the reader's own letters are 1em. */
const PRINTED_PT = 11

export interface FlowPageBodyProps {
  readonly model: PdfOpenedDocument
  readonly page: FlowPage
  readonly hits?: PdfPageHits
  readonly spoken?: (MarkedRange & { readonly block: string }) | null
  /** The width the text has: pictures are drawn for it. */
  readonly columnWidth: number
  readonly t: (key: MobileStringKey, params?: Params) => string
  readonly onLink: (link: FlowLink) => void
  /** Null for a document without tape. */
  readonly tape?: TapeCover | null
}

type ListItem = Extract<FlowBlock, { kind: 'listItem' }>

/** Values by the name of the text they are in. */
function byText<T extends { readonly key: string }>(list: readonly T[]): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const item of list) out.set(item.key, [...(out.get(item.key) ?? []), item])
  return out
}

function usePageLinks(model: PdfOpenedDocument, pageIndex: number): readonly PdfPageLink[] {
  const [links, setLinks] = useState<readonly PdfPageLink[]>([])
  useEffect(() => {
    let live = true
    void (async () => {
      const page = await model.proxy.getPage(pageIndex + 1)
      const found = pageLinksOf((await page.getAnnotations()) as unknown[])
      if (live && found.length > 0) setLinks(found)
    })().catch(() => {})
    return () => {
      live = false
    }
  }, [model, pageIndex])
  return links
}

function usePictures(
  model: PdfOpenedDocument,
  page: FlowPage,
  columnWidth: number,
  /** Tape in the file: drawn over the picture, not into it. */
  without: readonly string[] | undefined,
): (block: number) => (canvas: HTMLCanvasElement | null) => void {
  const canvases = useRef(new Map<number, HTMLCanvasElement>())
  useEffect(() => {
    if (columnWidth === 0) return
    const pictures = [...canvases.current].flatMap(([at, canvas]) => {
      const block = page.blocks[at]
      return block?.kind === 'image' ? [{ box: block.box, canvas, width: canvas.clientWidth }] : []
    })
    if (pictures.length > 0) return drawPagePictures(model, page.pageIndex, pictures, without)
  }, [model, page, columnWidth, without])
  return (block) => (canvas) => {
    if (canvas) canvases.current.set(block, canvas)
    else canvases.current.delete(block)
  }
}

export const FlowPageBody = memo(function FlowPageBody({
  model,
  page,
  hits,
  spoken,
  columnWidth,
  t,
  onLink,
  tape,
}: FlowPageBodyProps) {
  const pageLinks = usePageLinks(model, page.pageIndex)
  const strips = tape?.strips.get(page.pageIndex)
  const pictureRef = usePictures(model, page, columnWidth, tape?.inFile.get(page.pageIndex))
  const linksOf = useMemo(
    () =>
      byText(
        pageLinks.flatMap(({ rect, url, dest }) =>
          rangesUnder(page, [rect]).map((range) => ({ ...range, url, dest })),
        ),
      ),
    [page, pageLinks],
  )
  const hitsOf = useMemo(() => {
    const ranges = (rects: PdfPageHits['rects'], active: boolean) =>
      hitRanges(
        page,
        rects.map((rect) => [...rect]),
        hits?.query,
      ).map((range) => ({ ...range, active }))
    return byText(hits ? [...ranges(hits.rects, false), ...ranges(hits.activeRects, true)] : [])
  }, [page, hits])

  const lifted = tape?.lifted
  const cover = useMemo(
    () =>
      (strips ?? []).map((strip, i) => ({
        key: tapeKey(strip),
        box: [...stripRect(strip)] as FlowBox,
        up: lifted !== undefined && isLifted(lifted, tapeKey(strip)),
        color: cssRgb(strip.color),
        name: t('pdfTapeStrip', { n: i + 1 }),
      })),
    [strips, lifted, t],
  )
  const tapesOf = useMemo(() => coveredSpans(page, cover), [page, cover])
  const tapeLook = useCallback(({ strip }: CoveredSpan) => strip as (typeof cover)[number], [])
  /** Something of the text is hidden: it is named by nothing else either. */
  const hides = (key: string) => tapesOf.get(key)?.some(({ strip }) => !strip.up) === true

  const run = (key: string, source: FlowText): ReactNode => (
    <FlowRun
      name={key}
      source={source}
      hits={hitsOf.get(key)}
      links={linksOf.get(key)}
      spoken={spoken?.block === key ? spoken : null}
      onLink={onLink}
      tapes={tapesOf.get(key)}
      tapeLook={tapeLook}
      onTape={tape?.toggle}
    />
  )

  const named = (key: string, caption: FlowText | undefined, otherwise: MobileStringKey) =>
    caption && !hides(key) ? caption.text : t(otherwise)

  const picture = (block: FlowImage, i: number): ReactNode => {
    const { width, height } = pictureSize(model, page.pageIndex, block.box)
    const style: CSSProperties = {
      width: `min(100%, ${(width / PRINTED_PT).toFixed(2)}em)`,
      aspectRatio: `${width.toFixed(2)} / ${height.toFixed(2)}`,
    }
    return (
      <figure key={i} data-block={i}>
        <span className="m-pdf-flow-picture" style={style}>
          <canvas
            ref={pictureRef(i)}
            role="img"
            aria-label={named(captionKey(i), block.caption, 'pdfFlowPicture')}
          />
          {cover.flatMap(({ key, box, up, color, name }) => {
            const at = partOfPicture(model, page.pageIndex, block.box, box)
            return at
              ? [
                  <button
                    key={key}
                    type="button"
                    className="m-pdf-tape"
                    style={{ ...at, ...(up ? { borderColor: color } : { background: color }) }}
                    data-lifted={up || undefined}
                    aria-label={name}
                    aria-pressed={up}
                    onClick={() => tape?.toggle(key)}
                    data-testid="pdf-flow-tape"
                  />,
                ]
              : []
          })}
        </span>
        {block.caption && <figcaption>{run(captionKey(i), block.caption)}</figcaption>}
      </figure>
    )
  }

  const one = (block: Exclude<FlowBlock, ListItem>, i: number): ReactNode => {
    switch (block.kind) {
      case 'heading': {
        const Heading = `h${block.level}` as const
        return (
          <Heading key={i} data-block={i} dir={block.dir ?? 'ltr'}>
            {run(blockKey(i), block)}
          </Heading>
        )
      }
      case 'paragraph':
        return (
          <p key={i} data-block={i} data-role={block.role} dir={block.dir ?? 'ltr'}>
            {block.marker && <sup data-note-number="">{block.marker} </sup>}
            {run(blockKey(i), block)}
          </p>
        )
      case 'image':
        return picture(block, i)
      case 'table':
        return (
          <figure key={i} data-block={i}>
            {block.caption && <figcaption>{run(captionKey(i), block.caption)}</figcaption>}
            {/* a wide one is moved by itself, with the keyboard too */}
            <div
              className="m-pdf-flow-table"
              role="region"
              aria-label={named(captionKey(i), block.caption, 'pdfFlowTable')}
              tabIndex={0}
            >
              <table>
                <tbody>
                  {block.rows.map((row, r) => (
                    <tr key={r}>
                      {row.map((cell, c) => (
                        <td key={c} colSpan={cell.colSpan} rowSpan={cell.rowSpan} dir="auto">
                          {run(cellKey(i, r, c), cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </figure>
        )
    }
  }

  const out: ReactNode[] = []
  for (let i = 0; i < page.blocks.length; i++) {
    const block = page.blocks[i]!
    if (block.kind !== 'listItem') {
      out.push(one(block, i))
      continue
    }
    const items: ReactNode[] = []
    const first = i
    for (let item = page.blocks[i]; item?.kind === 'listItem'; item = page.blocks[++i]) {
      items.push(
        <li
          key={i}
          data-block={i}
          dir={item.dir ?? 'ltr'}
          style={{ '--level': item.level } as CSSProperties}
        >
          <span className="m-pdf-flow-marker">{item.marker}</span>
          {run(blockKey(i), item)}
        </li>,
      )
    }
    i--
    // the numbers are the printed ones, which the list does not count itself
    out.push(<ul key={first}>{items}</ul>)
  }
  return <>{out}</>
})
