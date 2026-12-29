/**
 * What the accessibility check needs to know of a deck that no picture of it shows: alt text,
 * header rows, titles. What counts as missing is what PowerPoint for Windows finds missing (measured).
 */
import { elementAltText, elementNvProps, appendRawElements, reorderElement } from './index'
import type { OpenedPptx } from './index'
import { parseLayoutPlaceholders } from './layout'
import { tagNewParagraphs } from './text-lang'
import type { Slide, SlideElement, TableElement, TextElement } from './types'
import { asXmlNode, creationIdXml, escapeXmlAttr, escapeXmlText, xmlArray } from './xml-utils'

/** What this app writes in the place of an alt text, to know its own objects by */
const OWN_MARK = /^aislides-/
const APP_CHART = 'aislides-chart'
/** ...and where it goes once that place has a text in it */
const APP_CHART_URI = '{7D9E9C1B-3C0A-4E0B-9A51-0C6B1F0B7A35}'
const APP_CHART_EXT =
  `<a:ext uri="${APP_CHART_URI}">` +
  '<ieum:chart xmlns:ieum="https://ieumoffice.com/ns/pptx" app="1"/></a:ext>'
const DECORATIVE_URI = '{C183D7F6-B498-43B3-948B-1728B52AA6E4}'
const DECORATIVE_EXT =
  `<a:ext uri="${DECORATIVE_URI}">` +
  '<adec:decorative xmlns:adec="http://schemas.microsoft.com/office/drawing/2017/decorative" val="1"/></a:ext>'

const OPEN = /<p:cNvPr\b(?:"[^"]*"|'[^']*'|[^"'>])*>/

/** The first <p:cNvPr> of an object with what is in it */
function ownNvPr(xml: string): { start: number; end: number; own: string } | null {
  const open = OPEN.exec(xml)
  if (!open) return null
  const start = open.index
  if (open[0].endsWith('/>')) return { start, end: start + open[0].length, own: open[0] }
  const close = xml.indexOf('</p:cNvPr>', start)
  if (close < 0) return null
  const end = close + '</p:cNvPr>'.length
  return { start, end, own: xml.slice(start, end) }
}

const extOf = (uri: string): RegExp =>
  new RegExp(`<a:ext\\b[^>]*\\buri="${uri.replace(/[{}]/g, '\\$&')}"[^>]*>[\\s\\S]*?</a:ext>`, 'i')

/** Adds or takes away one extension of the object these bytes start with. */
function patchExt(xml: string, uri: string, ext: string | null): string {
  const at = ownNvPr(xml)
  if (!at) return xml
  let own = at.own.replace(extOf(uri), '')
  if (ext) {
    // extLst is the last child of cNvPr; one before it belongs to a link
    const list = /<\/a:extLst>\s*<\/p:cNvPr>$/.exec(own)
    if (list) own = own.slice(0, list.index) + ext + own.slice(list.index)
    else if (own.endsWith('/>')) own = `${own.slice(0, -2)}><a:extLst>${ext}</a:extLst></p:cNvPr>`
    else own = own.replace(/<\/p:cNvPr>$/, () => `<a:extLst>${ext}</a:extLst></p:cNvPr>`)
  } else own = own.replace(/<a:extLst>\s*<\/a:extLst>(?=\s*<\/p:cNvPr>$)/, '')
  return own === at.own ? xml : xml.slice(0, at.start) + own + xml.slice(at.end)
}

const isDecorativeXml = (xml: string): boolean => {
  const ext = extOf(DECORATIVE_URI).exec(ownNvPr(xml)?.own ?? '')?.[0]
  return !!ext && !/\bval="(?:0|false)"/.test(ext)
}

/** An alt text and "decorative" rule each other out. */
export function patchAltMarks(
  xml: string,
  patch: { descr?: string; decorative?: boolean },
  before: string | undefined,
): string {
  let out = xml
  if (patch.decorative !== undefined)
    out = patchExt(out, DECORATIVE_URI, patch.decorative ? DECORATIVE_EXT : null)
  else if (patch.descr) out = patchExt(out, DECORATIVE_URI, null)
  // a chart of this app stays one when it is described
  if (before === APP_CHART && patch.descr !== APP_CHART)
    out = patchExt(out, APP_CHART_URI, APP_CHART_EXT)
  return out
}

/** Whether a parsed <p:cNvPr> says that this app made the chart, or was let to change it */
export const isAppChart = (cNvPr: Record<string, unknown> | undefined): boolean =>
  xmlArray(asXmlNode(asXmlNode(cNvPr)['a:extLst'])['a:ext']).some(
    (ext) => ext['@_uri'] === APP_CHART_URI,
  )
export const markAppChartXml = (xml: string): string => patchExt(xml, APP_CHART_URI, APP_CHART_EXT)

/** The alt text people are to read: not the marks of this app */
export const spokenAltText = (el: SlideElement): string => {
  const alt = elementAltText(el)
  return OWN_MARK.test(alt) ? '' : alt
}

/** The name of a file says nothing about what is in the picture. */
const FILE_NAME =
  /^\S*\.(?:png|jpe?g|gif|bmp|tiff?|webp|svg|emf|wmf|heic|ico|mp4|mov|wmv|avi|mp3|wav)$/i

export interface ObjectFacts {
  id: string
  type: SlideElement['type']
  name: string
  alt: string
  /** it says nothing, and is of a kind that has to: null when it need not */
  altMissing: boolean
  decorative: boolean
  hidden: boolean
  /** tables: whether the first row or the first column is said to be the header */
  header?: boolean
  placeholder?: string
}

export interface SlideFacts {
  /** null = there is no title on it at all */
  title: string | null
  titleId?: string
  objects: ObjectFacts[]
}

const textOf = (el: SlideElement): string =>
  el.type === 'text' || el.type === 'shape'
    ? ((el as TextElement).text?.paragraphs ?? [])
        .map((p) => p.runs.map((r) => r.text).join(''))
        .join('\n')
        .trim()
    : ''

const isTitle = (el: SlideElement): boolean =>
  el.placeholder === 'title' || el.placeholder === 'ctrTitle'

/** Whether an object is one that has to be described: all that shows something but its own words */
function needsAlt(el: SlideElement): boolean {
  if (el.type === 'table') return false
  if (el.type === 'text' || el.type === 'shape') return !el.placeholder && !textOf(el)
  return true
}

export function accessibilityFacts(slide: Slide): SlideFacts {
  const title = slide.elements.find((el) => isTitle(el) && !elementNvProps(el).hidden)
  return {
    title: title ? textOf(title) : null,
    ...(title ? { titleId: title.id } : {}),
    objects: slide.elements.map((el) => {
      const { name, hidden } = elementNvProps(el)
      const alt = spokenAltText(el)
      const decorative = isDecorativeXml(el.anchor.originalXml)
      const table = el.type === 'table' ? (el as TableElement).styleFlags : undefined
      // what the pen of this app drew keeps its strokes there
      const drawn = name.startsWith('aislides-ink')
      return {
        id: el.id,
        type: el.type,
        name: drawn ? '' : name,
        alt,
        altMissing:
          !decorative && !drawn && !hidden && needsAlt(el) && (!alt || FILE_NAME.test(alt.trim())),
        decorative,
        hidden,
        ...(el.type === 'table' ? { header: !table || table.firstRow || table.firstCol } : {}),
        ...(el.placeholder ? { placeholder: el.placeholder } : {}),
      }
    }),
  }
}

/**
 * Gives a slide a title where it has none: in the place its layout (or master) has one, or as
 * PowerPoint hides it, right above the slide, where it is only read out. It is the first thing read.
 */
export function addSlideTitle(
  opened: OpenedPptx,
  slideIndex: number,
  opts: { text: string; hidden?: boolean },
): { slide: Slide; elementId: string } | null {
  const slide = opened.deck.slides[slideIndex]
  if (!slide || slide.elements.some(isTitle)) return null
  const { archive } = opened
  const chain = archive.resolveSlideChain(slide.path)
  const titleIn = (path: string | undefined) =>
    path
      ? parseLayoutPlaceholders(archive.readText(path) ?? '').find((p) =>
          /^(?:title|ctrTitle)$/.test(p.type),
        )
      : undefined
  const ofLayout = titleIn(chain.layoutPath)
  const { cx, cy } = opened.deck.size
  const box = ofLayout ??
    titleIn(chain.masterPath) ?? {
      x: Math.round(cx * 0.05),
      y: Math.round(cy * 0.05),
      cx: Math.round(cx * 0.9),
      cy: Math.round(cy * 0.15),
    }
  const hasLayoutTitle =
    ofLayout ||
    /<p:ph\b[^>]*\btype="(?:title|ctrTitle)"/.test(archive.readText(chain.layoutPath ?? '') ?? '')
  const type = ofLayout?.type ?? 'title'
  // a title the layout has no place for stands on its own
  const ph = hasLayoutTitle ? `<p:ph type="${type}"/>` : `<p:ph type="title" idx="4294967295"/>`
  const xfrm =
    hasLayoutTitle && !opts.hidden
      ? ''
      : `<a:xfrm><a:off x="${box.x}" y="${opts.hidden ? -box.cy : box.y}"/><a:ext cx="${box.cx}" cy="${box.cy}"/></a:xfrm>`
  const ids = [...slide.elements].flatMap((el) =>
    [...el.anchor.originalXml.matchAll(/<p:cNvPr\b[^>]*\bid="(\d+)"/g)].map((m) => Number(m[1])),
  )
  const id = Math.max(1, ...ids) + 1
  const [paragraph] = tagNewParagraphs([{ runs: [{ text: opts.text }] }])
  const run = paragraph!.runs[0]!
  const lang = run.lang ? ` lang="${escapeXmlAttr(run.lang)}"` : ''
  const altLang = run.altLang ? ` altLang="${escapeXmlAttr(run.altLang)}"` : ''
  const made = appendRawElements(opened, slideIndex, [
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Title ${id - 1}">${creationIdXml()}</p:cNvPr>` +
      `<p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>${ph}</p:nvPr></p:nvSpPr>` +
      `<p:spPr>${xfrm}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r>` +
      `<a:rPr${lang}${altLang}/><a:t>${escapeXmlText(opts.text)}</a:t></a:r></a:p></p:txBody></p:sp>`,
  ])
  const elementId = made?.elementIds[0]
  if (!made || !elementId) return null
  reorderElement(made.slide, elementId, 'back')
  return { slide: made.slide, elementId }
}
