/**
 * Slide Show > Set Up Show: the deck's `<p:showPr>` in presProps. Only what the
 * app's own show honours is modelled; everything else is kept as the file has it.
 */
import type { OpenedPptx } from './index'
import { presPropsPath, SHOW_PR_FOLLOWERS } from './narration'
import { resolveTarget } from './zip'
import {
  handoutSlidesPerPage,
  notesPageOrientation,
  setNotesPageOrientation,
  type HandoutSlidesPerPage,
  type PageOrientation,
} from './page-master'

export interface ShowSetup {
  loop: boolean
  showNarration: boolean
  showAnimation: boolean
  useTimings: boolean
  /** 1-based first and last slide; null plays all, or the custom show */
  range: { start: number; end: number } | null
  /** id of the custom show to play, from `<p:custShowLst>` */
  customShow: number | null
  /** presented by a speaker, browsed in a window, or run at a kiosk */
  type: ShowType
  /** the pen's colour in the show, RRGGBB; null: the file names none, or names one this model does not read */
  penColor?: string | null
  /** the laser pointer's, likewise */
  laserColor?: string | null
  /** whether a player's bar comes up over a video in the show */
  mediaControls?: boolean
}

export type ShowType = 'speaker' | 'window' | 'kiosk'
const TYPE_ELEMENT: Record<ShowType, string> = {
  speaker: 'present',
  window: 'browse',
  kiosk: 'kiosk',
}

/** A deck without `<p:showPr>` plays everything, as PowerPoint does. */
export const DEFAULT_SHOW_SETUP: ShowSetup = {
  loop: false,
  showNarration: true,
  showAnimation: true,
  useTimings: true,
  range: null,
  customShow: null,
  type: 'speaker',
  penColor: null,
  laserColor: null,
  mediaControls: true,
}

const SHOW_PR = /<p:showPr\b([^>]*?)(?:\/>|>([\s\S]*?)<\/p:showPr>)/
const SLIDE_LIST =
  /<p:(?:sldAll|sldRg|custShow)\b[^>]*?(?:\/>|>[\s\S]*?<\/p:(?:sldAll|sldRg|custShow)>)/
const SHOW_TYPE = /<p:(present|browse|kiosk)\b[^>]*?(?:\/>|>[\s\S]*?<\/p:\1>)/

const PEN_COLOR = /<p:penClr\b[^>]*>([\s\S]*?)<\/p:penClr>/
const LASER_COLOR = /<p14:laserClr\b[^>]*>([\s\S]*?)<\/p14:laserClr>/
const MEDIA_CONTROLS = /<p14:showMediaCtrls\b[^>]*>/
const P14 = 'xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main"'
/** the extensions PowerPoint keeps the two under */
const LASER_EXT = '{EC167BDD-8182-4AB7-AECC-EB403E3ABB37}'
const MEDIA_CONTROLS_EXT = '{2FDB2607-1784-4EEB-B798-7EB5836EED8A}'

const rgbOf = (inner: string | undefined): string | null =>
  /^\s*<a:srgbClr val="([0-9A-Fa-f]{6})"\s*\/>\s*$/.exec(inner ?? '')?.[1]?.toUpperCase() ?? null

/** `inner` of `<p:showPr>` with an extension's content put in, over what it held before. */
function withExt(inner: string, uri: string, existing: RegExp, content: string): string {
  if (existing.test(inner)) return inner.replace(existing, content)
  const ext = `<p:ext uri="${uri}">${content}</p:ext>`
  if (/<\/p:extLst>\s*$/.test(inner)) return inner.replace(/<\/p:extLst>\s*$/, `${ext}</p:extLst>`)
  return `${inner.replace(/<p:extLst\s*\/>\s*$/, '')}<p:extLst>${ext}</p:extLst>`
}

function flag(attrs: string, name: string, fallback: boolean): boolean {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(attrs)
  return m ? m[1] === '1' || m[1] === 'true' : fallback
}

export function parseShowSetup(presPropsXml: string | null | undefined): ShowSetup {
  const m = presPropsXml ? SHOW_PR.exec(presPropsXml) : null
  if (!m) return { ...DEFAULT_SHOW_SETUP }
  const attrs = m[1] ?? ''
  const rg = /<p:sldRg\b[^>]*>/.exec(m[2] ?? '')
  const st = rg && /\sst="(\d+)"/.exec(rg[0])
  const end = rg && /\send="(\d+)"/.exec(rg[0])
  const custom = /<p:custShow\b[^>]*\sid="(\d+)"/.exec(m[2] ?? '')
  const element = SHOW_TYPE.exec(m[2] ?? '')?.[1]
  return {
    loop: flag(attrs, 'loop', false),
    // the schema default: an element that does not say so plays no narration
    showNarration: flag(attrs, 'showNarration', false),
    showAnimation: flag(attrs, 'showAnimation', true),
    useTimings: flag(attrs, 'useTimings', true),
    range: st && end ? { start: Number(st[1]), end: Number(end[1]) } : null,
    customShow: custom ? Number(custom[1]) : null,
    type: element === 'browse' ? 'window' : element === 'kiosk' ? 'kiosk' : 'speaker',
    penColor: rgbOf(PEN_COLOR.exec(m[2] ?? '')?.[1]),
    laserColor: rgbOf(LASER_COLOR.exec(m[2] ?? '')?.[1]),
    mediaControls: flag(MEDIA_CONTROLS.exec(m[2] ?? '')?.[0] ?? '', 'val', true),
  }
}

/** A setting the caller left out stays as the file has it. */
const kept = <T>(asked: T | undefined, now: T): T => (asked === undefined ? now : asked)

function sameRange(a: ShowSetup['range'], b: ShowSetup['range']): boolean {
  return a === b || (!!a && !!b && a.start === b.start && a.end === b.end)
}

/** presProps XML with the setup written into `<p:showPr>`; other show properties stay. */
export function writeShowSetupXml(presPropsXml: string, setup: ShowSetup): string {
  const flags: [string, boolean][] = [
    ['loop', setup.loop],
    ['showNarration', setup.showNarration],
    ['showAnimation', setup.showAnimation],
    ['useTimings', setup.useTimings],
  ]
  const m = SHOW_PR.exec(presPropsXml)
  let attrs = m?.[1] ?? ''
  for (const [name, on] of flags) {
    const value = ` ${name}="${on ? '1' : '0'}"`
    const existing = new RegExp(`\\s${name}="[^"]*"`)
    attrs = existing.test(attrs) ? attrs.replace(existing, value) : attrs + value
  }
  let inner = m?.[2] ?? ''
  const now = parseShowSetup(presPropsXml)
  if (now.type !== setup.type) {
    const type = `<p:${TYPE_ELEMENT[setup.type]}/>`
    const existing = SHOW_TYPE.exec(inner)
    inner = existing ? inner.replace(existing[0], type) : type + inner
  }
  if (!sameRange(now.range, setup.range) || now.customShow !== setup.customShow) {
    inner = inner.replace(SLIDE_LIST, '')
    const list =
      setup.customShow !== null
        ? `<p:custShow id="${setup.customShow}"/>`
        : setup.range
          ? `<p:sldRg st="${setup.range.start}" end="${setup.range.end}"/>`
          : ''
    if (list) {
      const type = SHOW_TYPE.exec(inner)
      inner = type ? inner.replace(type[0], type[0] + list) : list + inner
    }
  }
  const pen = kept(setup.penColor, now.penColor)
  if (pen !== now.penColor) {
    const color = pen ? `<p:penClr><a:srgbClr val="${pen}"/></p:penClr>` : ''
    if (PEN_COLOR.test(inner)) inner = inner.replace(PEN_COLOR, color)
    else {
      const at = inner.indexOf('<p:extLst')
      inner = at < 0 ? inner + color : inner.slice(0, at) + color + inner.slice(at)
    }
  }
  const laser = kept(setup.laserColor, now.laserColor)
  if (laser && laser !== now.laserColor) {
    const color = `<p14:laserClr ${P14}><a:srgbClr val="${laser}"/></p14:laserClr>`
    inner = withExt(inner, LASER_EXT, LASER_COLOR, color)
  }
  const controls = kept(setup.mediaControls, now.mediaControls)
  if (controls !== now.mediaControls) {
    inner = withExt(
      inner,
      MEDIA_CONTROLS_EXT,
      MEDIA_CONTROLS,
      `<p14:showMediaCtrls ${P14} val="${controls ? '1' : '0'}"/>`,
    )
  }
  const element = inner ? `<p:showPr${attrs}>${inner}</p:showPr>` : `<p:showPr${attrs}/>`
  if (m) return presPropsXml.replace(m[0], element)
  const opened = presPropsXml.replace(
    /<p:presentationPr\b([^>]*?)\/>/,
    (_all, rootAttrs: string) => `<p:presentationPr${rootAttrs}>${element}</p:presentationPr>`,
  )
  if (opened !== presPropsXml) return opened
  return presPropsXml.replace(SHOW_PR_FOLLOWERS, (follower) => `${element}${follower}`)
}

const PRES_PATH = 'ppt/presentation.xml'
const PRES_PROPS_REL =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps'

export function readShowSetup(opened: OpenedPptx): ShowSetup {
  for (const rel of opened.archive.readRels(PRES_PATH).values()) {
    if (rel.type !== PRES_PROPS_REL) continue
    return parseShowSetup(opened.archive.readText(resolveTarget(PRES_PATH, rel.target)))
  }
  return { ...DEFAULT_SHOW_SETUP }
}

/** False when the file already says exactly this. */
export function setShowSetup(opened: OpenedPptx, setup: ShowSetup): boolean {
  const now = readShowSetup(opened)
  const same =
    now.loop === setup.loop &&
    now.showNarration === setup.showNarration &&
    now.showAnimation === setup.showAnimation &&
    now.useTimings === setup.useTimings &&
    sameRange(now.range, setup.range) &&
    now.customShow === setup.customShow &&
    now.type === setup.type &&
    now.penColor === kept(setup.penColor, now.penColor) &&
    now.laserColor === (setup.laserColor || now.laserColor) &&
    now.mediaControls === kept(setup.mediaControls, now.mediaControls)
  if (same) return false
  const path = presPropsPath(opened)
  const xml = path && opened.archive.readText(path)
  if (!path || !xml) return false
  const next = writeShowSetupXml(xml, setup)
  if (next === xml) return false
  opened.archive.entries.set(path, Buffer.from(next, 'utf8'))
  return true
}

export interface HandoutSetup {
  /** what the file's print properties name (`<p:prnPr prnWhat>`); null when they name no handout layout */
  slidesPerPage: HandoutSlidesPerPage | null
  orientation: PageOrientation
}

const presPropsXml = (opened: OpenedPptx): string | null => {
  for (const rel of opened.archive.readRels(PRES_PATH).values()) {
    if (rel.type === PRES_PROPS_REL) {
      return opened.archive.readText(resolveTarget(PRES_PATH, rel.target))
    }
  }
  return null
}

export function readHandoutSetup(opened: OpenedPptx): HandoutSetup {
  return {
    slidesPerPage: handoutSlidesPerPage(presPropsXml(opened)),
    orientation: notesPageOrientation(opened.archive),
  }
}

/**
 * Turns the handout (and notes) page; false when nothing changed. Slides per
 * page is read for the print dialog but never written: PowerPoint does not
 * keep Handout Master's choice in the file.
 */
export function setHandoutSetup(
  opened: OpenedPptx,
  setup: { orientation: PageOrientation },
): boolean {
  return setNotesPageOrientation(opened.archive, setup.orientation)
}
