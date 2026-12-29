/**
 * Video/Audio Options (the Playback tab): how a video or a sound plays in the show. PowerPoint
 * keeps them in two places, both written here the way it writes them:
 * - the media node beside the main sequence (`<p:video>`/`<p:audio>` in `<p:timing>`): volume,
 *   mute, loop, rewind, hiding while not playing, full screen, the slides it plays across;
 * - the picture's `<p14:media>`: the trim and the fades.
 * "Start" is neither: it is the Play or Pause effect the slide's timing has for the object.
 */
import {
  elementSpid,
  getSlideAnimations,
  setSlideAnimations,
  withMediaNode,
  withOwnClick,
  type SlideAnimation,
} from './animation'
import { patchedElementXml, type OpenedPptx } from './index'
import { appendRels } from './media-insert'
import type { PictureElement, Slide } from './types'

export interface MediaPlayback {
  /** 0..1 */
  volume: number
  muted: boolean
  /** Loop until Stopped */
  loop: boolean
  /** Rewind after Playing */
  rewind: boolean
  /** a video's "Hide While Not Playing", a sound's "Hide During Show" */
  hideWhenStopped: boolean
  /** Play Full Screen, videos only */
  fullScreen: boolean
  /** Play Across Slides: how many slides it goes on for, its own counted */
  slides: number
  /** ms cut off the beginning and off the end */
  trimStartMs: number
  trimEndMs: number
  fadeInMs: number
  fadeOutMs: number
}

/** in the click sequence, by itself after the effect before it, or on a click on the object */
export type MediaStart = 'click' | 'auto' | 'whenClicked'

export type MediaPlaybackPatch = Partial<MediaPlayback>

/** What PowerPoint writes for Play Across Slides. */
export const ALL_SLIDES = 999

/** What an object without a media node plays like: as PowerPoint inserts one. */
export const DEFAULT_MEDIA_PLAYBACK: MediaPlayback = {
  volume: 0.8,
  muted: false,
  loop: false,
  rewind: false,
  hideWhenStopped: false,
  fullScreen: false,
  slides: 1,
  trimStartMs: 0,
  trimEndMs: 0,
  fadeInMs: 0,
  fadeOutMs: 0,
}

/** the schema's own default, for a node that names no volume */
const SCHEMA_VOLUME = 50000
const NODE = /<p:(video|audio)\b[^>]*>[\s\S]*?<\/p:\1>/g
const P14_MEDIA = /<p14:media\b([^>]*?)(?:\/>|>([\s\S]*?)<\/p14:media>)/
const P14 = 'http://schemas.microsoft.com/office/powerpoint/2010/main'
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const MEDIA_REL_TYPE = 'http://schemas.microsoft.com/office/2007/relationships/media'
const MEDIA_EXT_URI = '{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}'

const attrOf = (tag: string, name: string): string | undefined =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]
const isOn = (value: string | undefined, fallback: boolean): boolean =>
  value === undefined ? fallback : value === '1' || value === 'true'
const msOf = (value: string | undefined): number => {
  const n = Math.round(Number(value))
  return Number.isFinite(n) && n > 0 ? n : 0
}
/** ST_PositiveFixedPercentage: thousandths of a percent, or "80%" as strict files have it */
const shareOf = (value: string | undefined): number => {
  const n = value?.endsWith('%') ? Number(value.slice(0, -1)) * 1000 : Number(value)
  return Math.min(1, Math.max(0, (value && Number.isFinite(n) ? n : SCHEMA_VOLUME) / 100000))
}

/** A tag with an attribute set, or dropped when `value` is null. */
function withAttr(tag: string, name: string, value: string | null): string {
  const bare = tag.replace(new RegExp(`\\s${name}="[^"]*"`), '')
  return value === null ? bare : bare.replace(/^<[\w:]+/, (open) => `${open} ${name}="${value}"`)
}

const nodeSpid = (node: string): number => Number(/<p:spTgt\b[^>]*\bspid="(\d+)"/.exec(node)?.[1])

/** The part of the playback a media node says. */
function readNode(node: string): Partial<MediaPlayback> {
  const outer = /^<[^>]*>/.exec(node)![0]
  const media = /<p:cMediaNode\b[^>]*>/.exec(node)?.[0] ?? ''
  const time = /<p:cTn\b[^>]*>/.exec(node)?.[0] ?? ''
  const repeat = attrOf(time, 'repeatCount')
  return {
    volume: shareOf(attrOf(media, 'vol')),
    muted: isOn(attrOf(media, 'mute'), false),
    hideWhenStopped: !isOn(attrOf(media, 'showWhenStopped'), true),
    slides: Math.max(1, msOf(attrOf(media, 'numSld'))),
    fullScreen: isOn(attrOf(outer, 'fullScrn'), false),
    loop: repeat === 'indefinite' || Number(repeat) > 1000,
    rewind: attrOf(time, 'fill') === 'remove',
  }
}

function writeNode(node: string, p: MediaPlayback): string {
  const vol = Math.round(p.volume * 100000)
  return node
    .replace(/^<p:video\b[^>]*>/, (tag) => withAttr(tag, 'fullScrn', p.fullScreen ? '1' : null))
    .replace(/<p:cMediaNode\b[^>]*>/, (tag) =>
      (
        [
          ['showWhenStopped', p.hideWhenStopped ? '0' : null],
          ['numSld', p.slides > 1 ? String(p.slides) : null],
          ['mute', p.muted ? '1' : null],
          ['vol', vol === SCHEMA_VOLUME ? null : String(vol)],
        ] as const
      ).reduce((t, [name, value]) => withAttr(t, name, value), tag),
    )
    .replace(/<p:cTn\b[^>]*>/, (tag) => {
      const had = readNode(node)
      let next = tag
      // a count of its own, or a fill the option does not write, stays until the option changes
      if (had.rewind !== p.rewind) next = withAttr(next, 'fill', p.rewind ? 'remove' : 'hold')
      if (had.loop !== p.loop) next = withAttr(next, 'repeatCount', p.loop ? 'indefinite' : null)
      return next
    })
}

/** The media nodes of the slide by the shape they play. */
function mediaNodes(slide: Slide): Map<number, string> {
  const nodes = new Map<number, string>()
  for (const m of slide.bodySuffix.matchAll(NODE)) {
    const spid = nodeSpid(m[0])
    if (Number.isFinite(spid) && !nodes.has(spid)) nodes.set(spid, m[0])
  }
  return nodes
}

/** The trim and the fades of the `<p14:media>` in a picture's XML. */
function readClip(picXml: string): Partial<MediaPlayback> {
  const inner = P14_MEDIA.exec(picXml)?.[2] ?? ''
  const trim = /<p14:trim\b[^>]*>/.exec(inner)?.[0] ?? ''
  const fade = /<p14:fade\b[^>]*>/.exec(inner)?.[0] ?? ''
  return {
    trimStartMs: msOf(attrOf(trim, 'st')),
    trimEndMs: msOf(attrOf(trim, 'end')),
    fadeInMs: msOf(attrOf(fade, 'in')),
    fadeOutMs: msOf(attrOf(fade, 'out')),
  }
}

/** The picture's own XML: a group's member has it inside its top-level group's. */
function pictureXml(slide: Slide, spid: number): string {
  for (const el of slide.elements) {
    if (elementSpid(el) === spid && el.type !== 'group') return patchedElementXml(el)
  }
  const id = new RegExp(`<p:cNvPr\\b[^>]*\\bid="${spid}"`)
  for (const el of slide.elements) {
    if (el.type !== 'group') continue
    const pic = patchedElementXml(el)
      .match(/<p:pic\b[\s\S]*?<\/p:pic>/g)
      ?.find((xml) => id.test(xml))
    if (pic) return pic
  }
  return ''
}

/** How a video or a sound of the slide plays, members of groups included. */
export function getMediaPlayback(slide: Slide, spid: number): MediaPlayback {
  const node = mediaNodes(slide).get(spid)
  return {
    ...DEFAULT_MEDIA_PLAYBACK,
    ...(node ? readNode(node) : {}),
    ...readClip(pictureXml(slide, spid)),
  }
}

const inMainSequence = (a: SlideAnimation, spid: number): boolean =>
  a.spid === spid && a.effect === 'mediaPlay' && a.triggerSpid == null

/** Start: what the slide's timing has the object wait for. */
export function getMediaStart(slide: Slide, spid: number): MediaStart {
  const play = getSlideAnimations(slide).find((a) => inMainSequence(a, spid))
  if (!play) return 'whenClicked'
  return play.trigger === 'onClick' ? 'click' : 'auto'
}

/**
 * Sets Start as PowerPoint does: a Play in the main sequence, where the object's was or at the
 * end; a video keeps its Pause on a click on itself beside it, a sound has the one or the other.
 */
export function setMediaStart(
  slide: Slide,
  el: PictureElement,
  start: MediaStart,
  /** the length of the clip, which the effect names; left out, it stays what the file says */
  durationMs?: number,
): boolean {
  const spid = elementSpid(el)
  if (spid == null || !el.media) return false
  const { kind } = el.media
  const all = getSlideAnimations(slide)
  const at = all.findIndex((a) => inMainSequence(a, spid))
  const play: SlideAnimation = {
    spid,
    effect: 'mediaPlay',
    trigger: start === 'auto' ? 'afterPrev' : 'onClick',
    // what follows does not wait for a sound that goes on past its slide
    durationMs:
      getMediaPlayback(slide, spid).slides > 1 ? 1 : (durationMs ?? playLength(all[at]) ?? 1),
    delayMs: 0,
    mediaKind: kind,
  }
  const rest = all.filter((a) => !inMainSequence(a, spid))
  if (start !== 'whenClicked') rest.splice(at < 0 ? rest.length : at, 0, play)
  setSlideAnimations(slide, rest)
  const click = kind === 'video' ? 'mediaPause' : start === 'whenClicked' ? 'mediaPlay' : null
  slide.bodySuffix = withOwnClick(slide.bodySuffix, spid, kind, click)
  slide.structureDirty = true
  return true
}

/** How long a Play effect says it lasts: read from its bytes, the model keeps none for media. */
const playLength = (a: SlideAnimation | undefined): number | undefined => {
  const dur = /<p:cmd\b[^>]*>[\s\S]*?<p:cTn\b[^>]*\bdur="(\d+)"/.exec(a?.presetXml ?? '')?.[1]
  return dur ? Number(dur) : undefined
}

const sameClip = (a: MediaPlayback, b: MediaPlayback): boolean =>
  a.trimStartMs === b.trimStartMs &&
  a.trimEndMs === b.trimEndMs &&
  a.fadeInMs === b.fadeInMs &&
  a.fadeOutMs === b.fadeOutMs

/** The `<p14:media>` with the trim and the fades written in, its bookmarks and the rest kept. */
function writeClip(xml: string, p: MediaPlayback): string {
  return xml.replace(P14_MEDIA, (_all, attrs: string, inner: string | undefined) => {
    const pair = (tag: string, [a, b]: [string, string], [x, y]: [number, number]): string =>
      x || y ? `<p14:${tag}${x ? ` ${a}="${x}"` : ''}${y ? ` ${b}="${y}"` : ''}/>` : ''
    const rest = (inner ?? '').replace(/<p14:(trim|fade)\b[^>]*?(?:\/>|>[\s\S]*?<\/p14:\1>)/g, '')
    const content =
      pair('trim', ['st', 'end'], [p.trimStartMs, p.trimEndMs]) +
      pair('fade', ['in', 'out'], [p.fadeInMs, p.fadeOutMs]) +
      rest
    return content.trim()
      ? `<p14:media${attrs}>${content}</p14:media>`
      : `<p14:media${attrs.trimEnd()}/>`
  })
}

/** A picture whose media only has its 2007 link is given the `<p14:media>` a trim is kept in. */
function withP14Media(opened: OpenedPptx, slide: Slide, el: PictureElement, xml: string): string {
  if (P14_MEDIA.test(xml) || !el.media?.target) return xml
  const { target, external } = el.media
  const [rid] = appendRels(opened, slide, [
    {
      type: MEDIA_REL_TYPE,
      target: external ? target : `../${target.replace(/^ppt\//, '')}`,
      ...(external ? { external: true } : {}),
    },
  ])
  const ext =
    `<p:ext uri="${MEDIA_EXT_URI}"><p14:media xmlns:p14="${P14}" xmlns:r="${REL_NS}" ` +
    `r:${external ? 'link' : 'embed'}="${rid}"/></p:ext>`
  const nvPr = /<p:nvPr\b[^>]*>[\s\S]*?<\/p:nvPr>/
  return xml.replace(nvPr, (all) =>
    all.includes('</p:extLst>')
      ? all.replace('</p:extLst>', `${ext}</p:extLst>`)
      : all.replace(/<\/p:nvPr>$/, `<p:extLst>${ext}</p:extLst></p:nvPr>`),
  )
}

/** Writes the options that differ from what the file says. False when nothing did. */
export function setMediaPlayback(
  opened: OpenedPptx,
  slide: Slide,
  el: PictureElement,
  patch: MediaPlaybackPatch,
): boolean {
  const spid = elementSpid(el)
  if (spid == null || !el.media) return false
  const now = getMediaPlayback(slide, spid)
  const asked = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))
  const next: MediaPlayback = { ...now, ...asked }
  if (el.media.kind === 'audio') next.fullScreen = false
  let changed = false
  if (!sameClip(now, next)) {
    const xml = writeClip(withP14Media(opened, slide, el, patchedElementXml(el)), next)
    el.dirty = el.dirtyTransform = el.dirtyFill = el.dirtyStroke = false
    el.dirtySrcRect = false
    el.dirtyPPr = undefined
    el.anchor.originalXml = xml
    changed = true
  }
  const differs = (Object.keys(next) as Array<keyof MediaPlayback>).some(
    (key) => !/^(trim|fade)/.test(key) && next[key] !== now[key],
  )
  if (differs) {
    // the timing is written whole when it has no node for the object yet
    const body = withMediaNode(slide.bodySuffix, spid, el.media.kind)
    slide.bodySuffix = body.replace(NODE, (node) =>
      nodeSpid(node) === spid ? writeNode(node, next) : node,
    )
    changed = true
  }
  if (changed) slide.structureDirty = true
  return changed
}
