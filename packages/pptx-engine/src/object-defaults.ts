/**
 * What a new shape, line or text box looks like before anyone formats it.
 *
 * PowerPoint keeps that in the theme behind the slide (a:objectDefaults): spDef for shapes, lnDef
 * for lines and for the shapes that are nothing but a line, txDef for text boxes. "Set as Default
 * Shape" writes there. What the theme leaves out is PowerPoint's own. Read off the files
 * PowerPoint for Windows 16.0 saves: every preset, in decks with and without defaults.
 */
import { generateXfrmXml } from './generate'
import { relTarget } from './dgm-write'
import { patchedElementXml, type OpenedPptx } from './index'
import { LINE_KINDS, nextCNvPrId } from './insert'
import { partThemePath } from './master-edit'
import { appendRelationship } from './part-registry'
import { readElements } from './read-elements'
import { deckTextLang, textLangAttrs } from './text-lang'
import { topLevelFragments } from './theme'
import type { EmuRect, Slide, SlideElement } from './types'
import { creationIdXml, escapeXmlAttr } from './xml-utils'
import { relsPathFor, resolveTarget, type PackageArchive } from './zip'

type DefaultTag = 'spDef' | 'lnDef' | 'txDef'
export type ObjectDefaultKind = 'shape' | 'line' | 'textbox'

const KIND_OF: Record<DefaultTag, ObjectDefaultKind> = {
  spDef: 'shape',
  lnDef: 'line',
  txDef: 'textbox',
}

/** The order a:objectDefaults keeps them in. */
const DEFAULT_TAGS: readonly DefaultTag[] = ['spDef', 'lnDef', 'txDef']

/** Presets with no area to fill: they look as a new line does. */
const OPEN_PRESETS = new Set([
  'arc',
  'bracketPair',
  'bracePair',
  'leftBracket',
  'rightBracket',
  'leftBrace',
  'rightBrace',
  'lineInv',
])

/** Presets that leave text little or no room on their fill: it takes the colour of slide text. */
const NARROW_PRESETS = new Set([
  'donut',
  'noSmoking',
  'blockArc',
  'bentArrow',
  'uturnArrow',
  'curvedRightArrow',
  'curvedLeftArrow',
  'curvedUpArrow',
  'curvedDownArrow',
  'chevron',
  'circularArrow',
  'leftCircularArrow',
  'leftRightCircularArrow',
  'swooshArrow',
  'flowChartCollate',
  'diagStripe',
  'pie',
  'frame',
  'halfFrame',
  'mathEqual',
  'mathNotEqual',
  'cornerTabs',
  'squareTabs',
  'plaqueTabs',
])

const styleXml = (ln: string, fillIdx: number, font: string): string =>
  `<p:style>${ln}<a:fillRef idx="${fillIdx}"><a:schemeClr val="accent1"/></a:fillRef>` +
  '<a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef>' +
  `<a:fontRef idx="minor"><a:schemeClr val="${font}"/></a:fontRef></p:style>`

const OWN_STYLE: Record<DefaultTag, string> = {
  spDef: styleXml(
    '<a:lnRef idx="2"><a:schemeClr val="accent1"><a:shade val="15000"/></a:schemeClr></a:lnRef>',
    1,
    'lt1',
  ),
  lnDef: styleXml('<a:lnRef idx="1"><a:schemeClr val="accent1"/></a:lnRef>', 0, 'tx1'),
  txDef: '',
}

/** An element taken apart: its name, its attributes and its children, each as written. */
interface Opened {
  name: string
  attrs: string
  kids: string[]
}

function open(xml: string | undefined): Opened {
  const m = /^<([\w:.-]+)((?:"[^"]*"|'[^']*'|[^"'>])*?)(\/?)>/.exec(xml ?? '')
  if (!m) return { name: '', attrs: '', kids: [] }
  const inner = m[3] ? '' : xml!.slice(m[0].length, xml!.lastIndexOf('</'))
  return { name: m[1]!, attrs: m[2]!, kids: topLevelFragments(inner) }
}

const nameOf = (xml: string): string => /^<([\w:.-]+)/.exec(xml)?.[1] ?? ''
const child = (kids: readonly string[], name: string): string | undefined =>
  kids.find((k) => nameOf(k) === name)
const without = (kids: readonly string[], ...names: string[]): string[] =>
  kids.filter((k) => !names.includes(nameOf(k)))

/** ` a="1" b="2"`: attribute lists laid over one another, the names in `drop` left out. */
function mergeAttrs(lists: readonly string[], drop: readonly string[] = []): string {
  const all = new Map<string, string>()
  for (const list of lists)
    for (const m of list.matchAll(/([\w:.-]+)\s*=\s*("[^"]*"|'[^']*')/g)) all.set(m[1]!, m[2]!)
  for (const name of drop) all.delete(name)
  return [...all].map(([name, value]) => ` ${name}=${value}`).join('')
}

const element = (name: string, attrs: string, kids: readonly string[]): string =>
  kids.length ? `<${name}${attrs}>${kids.join('')}</${name}>` : `<${name}${attrs}/>`

/**
 * Whether a fragment can stand in another part. Extensions may use prefixes the root of their
 * own part declares; anywhere else those would make the part unreadable.
 */
function declaresItsPrefixes(xml: string): boolean {
  const declared = new Set(['a', 'r', 'p', 'xml', 'xmlns'])
  for (const m of xml.matchAll(/\sxmlns:([\w.-]+)=/g)) declared.add(m[1]!)
  for (const m of xml.matchAll(/(?:<\/?|\s)([A-Za-z_][\w.-]*):[A-Za-z_]/g))
    if (!declared.has(m[1]!)) return false
  return true
}

const portable = (kids: readonly string[]): string[] =>
  kids.flatMap((k) => {
    if (declaresItsPrefixes(k)) return [k]
    if (nameOf(k) === 'a:extLst') return []
    const { name, attrs, kids: inner } = open(k)
    return [element(name, attrs, portable(inner))]
  })

/** The pictures a fragment of one part names, named from another part; one outside the file is let go. */
function carryPictures(archive: PackageArchive, xml: string, from: string, to: string): string {
  return xml.replace(/(\sr:(?:embed|link)=)"([^"]*)"/g, (_, lead: string, id: string) => {
    const named = archive.readRels(from).get(id)
    if (!named || named.targetMode === 'External') return ''
    const path = resolveTarget(from, named.target)
    const same = [...archive.readRels(to).values()].find(
      (rel) =>
        rel.type === named.type &&
        rel.targetMode !== 'External' &&
        resolveTarget(to, rel.target) === path,
    )
    return `${lead}"${same?.id ?? appendRelationship(archive, to, named.type, relTarget(to, path))}"`
  })
}

interface StatedDefault {
  spPrAttrs: string
  spPr: string[]
  style: string
  body: Opened
  para: Opened
  run: Opened
}

const GEOMETRY = ['a:xfrm', 'a:prstGeom', 'a:custGeom'] as const

/** What the theme behind a slide says of new objects of a kind; undefined when it says nothing. */
function statedDefault(
  archive: PackageArchive,
  partPath: string,
  tag: DefaultTag,
): StatedDefault | undefined {
  const themePath = partThemePath(archive, partPath)
  const xml = themePath ? archive.readText(themePath) : null
  const all = /<a:objectDefaults\b[^>]*>([\s\S]*?)<\/a:objectDefaults>/.exec(xml ?? '')?.[1]
  const raw = all && child(topLevelFragments(all), `a:${tag}`)
  if (!themePath || !raw) return undefined
  const { kids } = open(carryPictures(archive, raw, themePath, partPath))
  const spPr = open(child(kids, 'a:spPr'))
  const para = open(child(open(child(kids, 'a:lstStyle')).kids, 'a:defPPr'))
  return {
    spPrAttrs: spPr.attrs,
    spPr: portable(without(spPr.kids, ...GEOMETRY)),
    style: (child(kids, 'a:style') ?? '')
      .replace(/^<a:style\b/, '<p:style')
      .replace(/<\/a:style>$/, '</p:style>'),
    body: open(child(kids, 'a:bodyPr')),
    para,
    run: open(child(para.kids, 'a:defRPr')),
  }
}

/** Properties of a run that belong to its text, not to its look. */
const RUN_TEXT_ATTRS = ['lang', 'altLang', 'dirty', 'err', 'smtClean', 'smtId', 'bmk']
const RUN_TEXT_KIDS = ['a:hlinkClick', 'a:hlinkMouseOver', 'a:extLst']
const FILLS = ['a:noFill', 'a:solidFill', 'a:gradFill', 'a:blipFill', 'a:pattFill', 'a:grpFill']

/** The mark of the one paragraph a new object has: what is typed there takes its look from it. */
function newParagraph(
  said: StatedDefault | undefined,
  paraAttrs: string,
  kind: string,
  deckLang: string | undefined,
): string {
  const attrs = mergeAttrs([paraAttrs, said?.para.attrs ?? ''], ['lvl'])
  const kids = portable(without(said?.para.kids ?? [], 'a:defRPr', 'a:extLst'))
  const pPr = attrs || kids.length ? element('a:pPr', attrs, kids) : ''
  const run = portable(without(said?.run.kids ?? [], ...RUN_TEXT_KIDS))
  if (NARROW_PRESETS.has(kind) && !run.some((k) => FILLS.includes(nameOf(k)))) {
    const tx1 = '<a:solidFill><a:schemeClr val="tx1"/></a:solidFill>'
    run.splice(nameOf(run[0] ?? '') === 'a:ln' ? 1 : 0, 0, tx1)
  }
  const mark =
    mergeAttrs([textLangAttrs('', deckLang)]) + mergeAttrs([said?.run.attrs ?? ''], RUN_TEXT_ATTRS)
  return `<a:p>${pPr}${element('a:endParaRPr', mark, run)}</a:p>`
}

const lineEnd = (tag: 'headEnd' | 'tailEnd'): string => `<a:${tag} type="triangle"/>`

/** An arrow picked in the gallery has its heads, whatever line the deck starts with. */
function withLineEnds(spPr: string[], def: { head?: boolean; tail?: boolean }): string[] {
  if (!def.head && !def.tail) return spPr
  const ln = open(child(spPr, 'a:ln') ?? '<a:ln/>')
  const kids = without(ln.kids, 'a:tailEnd', 'a:extLst', ...(def.head ? ['a:headEnd'] : []))
  if (def.head) kids.push(lineEnd('headEnd'))
  if (def.tail) kids.push(lineEnd('tailEnd'))
  const made = element('a:ln', ln.attrs, [
    ...kids,
    ...ln.kids.filter((k) => nameOf(k) === 'a:extLst'),
  ])
  const at = spPr.findIndex((k) => nameOf(k) === 'a:ln')
  if (at >= 0) return spPr.map((k, i) => (i === at ? made : k))
  const fills = spPr.filter((k) => FILLS.includes(nameOf(k))).length
  return [...spPr.slice(0, fills), made, ...spPr.slice(fills)]
}

export interface NewObject {
  /** 'textbox', a line of the gallery, or a preset geometry */
  kind: string
  offset: EmuRect
  /** Its name before the number, as the gallery calls the shape */
  name?: string
  flipH?: boolean
  flipV?: boolean
  /** A text box: lines break at the width it was drawn to, or it widens with what is typed */
  wrap?: 'square' | 'none'
}

function newObjectXml(opened: OpenedPptx, slide: Slide, o: NewObject): string {
  const { archive } = opened
  const isText = o.kind === 'textbox'
  const line = LINE_KINDS[o.kind]
  const tag = isText ? 'txDef' : line || OPEN_PRESETS.has(o.kind) ? 'lnDef' : 'spDef'
  const said = statedDefault(archive, slide.path, tag)
  const id = nextCNvPrId(slide)
  const name = escapeXmlAttr(`${isText ? 'TextBox' : (o.name ?? 'Shape')} ${id - 1}`)
  const cNvPr = `<p:cNvPr id="${id}" name="${name}">${creationIdXml()}</p:cNvPr>`
  const xfrm = generateXfrmXml({
    offset: o.offset,
    rot: 0,
    flipH: o.flipH === true,
    flipV: o.flipV === true,
  })
  const geometry = isText ? 'rect' : escapeXmlAttr(line?.prst ?? o.kind)
  const look = said?.spPr ?? (isText ? ['<a:noFill/>'] : [])
  const spPr = element('p:spPr', said?.spPrAttrs ?? '', [
    xfrm,
    `<a:prstGeom prst="${geometry}"><a:avLst/></a:prstGeom>`,
    ...(line ? withLineEnds(look, line) : look),
  ])
  const style = said ? said.style : OWN_STYLE[tag]
  if (line)
    return (
      `<p:cxnSp><p:nvCxnSpPr>${cNvPr}<p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr>` +
      `${spPr}${style}</p:cxnSp>`
    )
  // the text of a brace or an arc is that of a shape nobody set a default for
  const text = tag === 'lnDef' ? undefined : said
  const body = text?.body
  const base = isText ? ' rtlCol="0"' : ' rtlCol="0" anchor="ctr"'
  const statesBody = !!body && (!!body.attrs.trim() || body.kids.length > 0)
  const bodyPr = element(
    'a:bodyPr',
    mergeAttrs([base, body?.attrs ?? '', isText ? ` wrap="${o.wrap ?? 'square'}"` : '']),
    statesBody ? portable(body.kids) : isText ? ['<a:spAutoFit/>'] : [],
  )
  const paragraph = newParagraph(text, isText ? '' : ' algn="ctr"', o.kind, deckTextLang(opened))
  return (
    `<p:sp><p:nvSpPr>${cNvPr}<p:cNvSpPr${isText ? ' txBox="1"' : ''}/><p:nvPr/></p:nvSpPr>` +
    `${spPr}${style}<p:txBody>${bodyPr}<a:lstStyle/>${paragraph}</p:txBody></p:sp>`
  )
}

/** Puts an empty shape, line or text box on the slide, in the look the deck gives a new one. */
export function insertObject(opened: OpenedPptx, slide: Slide, o: NewObject): SlideElement | null {
  const originalXml = newObjectXml(opened, slide, o)
  const el = readElements(opened.archive, slide, [originalXml])?.[0]
  if (!el) return null
  el.anchor = { spIndex: slide.elements.length, originalXml, range: [0, 0] }
  slide.elements.push(el)
  slide.structureDirty = true
  return el
}

/** The object `insertObject` would put there; the deck stays as it is. */
export function newObject(opened: OpenedPptx, slide: Slide, o: NewObject): SlideElement | null {
  const { entries } = opened.archive
  const relsPath = relsPathFor(slide.path)
  // a picture in the default's fill takes a relationship of the slide
  const rels = entries.get(relsPath)
  const el = insertObject(opened, { ...slide, elements: [...slide.elements] }, o)
  if (rels) entries.set(relsPath, rels)
  else entries.delete(relsPath)
  return el
}

/** Which of the theme's defaults an object can become; a brace too is a shape here, not a line. */
function defaultTagOf(xml: string): DefaultTag | null {
  const { name, kids } = open(xml)
  if (name === 'p:cxnSp') return 'lnDef'
  if (name !== 'p:sp') return null
  const { attrs } = open(child(open(child(kids, 'p:nvSpPr')).kids, 'p:cNvSpPr'))
  return /\btxBox="(?:1|true)"/.test(attrs) ? 'txDef' : 'spDef'
}

/** The look of an object as the theme keeps it: its own formatting, and its first letter's. */
function defaultXml(tag: DefaultTag, xml: string): string {
  const { kids } = open(xml)
  const spPr = open(child(kids, 'p:spPr'))
  const style = (child(kids, 'p:style') ?? '')
    .replace(/^<p:style\b/, '<a:style')
    .replace(/<\/p:style>$/, '</a:style>')
  const txBody = open(child(kids, 'p:txBody')).kids
  let text = '<a:bodyPr/><a:lstStyle/>'
  if (tag !== 'lnDef' && txBody.length) {
    const para = open(child(txBody, 'a:p')).kids
    const pPr = open(child(para, 'a:pPr'))
    const first = para.find((k) => nameOf(k) === 'a:r' || nameOf(k) === 'a:fld')
    const run = open(first ? child(open(first).kids, 'a:rPr') : child(para, 'a:endParaRPr'))
    const defRPr = element(
      'a:defRPr',
      mergeAttrs([run.attrs], RUN_TEXT_ATTRS),
      without(run.kids, ...RUN_TEXT_KIDS),
    )
    const defPPr = element('a:defPPr', mergeAttrs([' algn="l"', pPr.attrs], ['lvl']), [
      ...without(pPr.kids, 'a:defRPr', 'a:extLst'),
      defRPr,
    ])
    text = `${child(txBody, 'a:bodyPr') ?? '<a:bodyPr/>'}<a:lstStyle>${defPPr}</a:lstStyle>`
  }
  const look = element('a:spPr', spPr.attrs, without(spPr.kids, ...GEOMETRY))
  return `<a:${tag}>${look}${text}${style}</a:${tag}>`
}

/** A theme with one of its defaults put in, in the place of the one it had. */
function withDefault(themeXml: string, tag: DefaultTag, def: string): string | null {
  const at = /<a:objectDefaults\b[^>]*?(?:\/>|>([\s\S]*?)<\/a:objectDefaults>)/.exec(themeXml)
  const others = without(topLevelFragments(at?.[1] ?? ''), `a:${tag}`)
  const place = (xml: string): number => {
    const i = DEFAULT_TAGS.findIndex((t) => nameOf(xml) === `a:${t}`)
    return i < 0 ? DEFAULT_TAGS.length : i
  }
  const all = [...others, def].sort((x, y) => place(x) - place(y))
  const made = `<a:objectDefaults>${all.join('')}</a:objectDefaults>`
  if (at) return themeXml.slice(0, at.index) + made + themeXml.slice(at.index + at[0].length)
  const end = themeXml.indexOf('</a:themeElements>')
  if (end < 0) return null
  const after = end + '</a:themeElements>'.length
  return themeXml.slice(0, after) + made + themeXml.slice(after)
}

/** What `setObjectDefault` would make of an element; null for what new objects cannot look like. */
export function objectDefaultKind(el: SlideElement): ObjectDefaultKind | null {
  const tag = el.type === 'text' || el.type === 'shape' ? defaultTagOf(patchedElementXml(el)) : null
  return tag && KIND_OF[tag]
}

/** New objects of its kind look like this one from now on, on the slides of this one's master. */
export function setObjectDefault(opened: OpenedPptx, slide: Slide, elementId: string): boolean {
  const { archive } = opened
  const el = slide.elements.find((e) => e.id === elementId)
  const xml = el ? patchedElementXml(el) : ''
  const tag = defaultTagOf(xml)
  const themePath = tag && partThemePath(archive, slide.path)
  const theme = themePath && archive.readText(themePath)
  if (!tag || !themePath || !theme) return false
  const def = portable([carryPictures(archive, defaultXml(tag, xml), slide.path, themePath)])[0]!
  const next = withDefault(theme, tag, def)
  if (!next) return false
  if (next !== theme) archive.entries.set(themePath, Buffer.from(next, 'utf8'))
  return true
}
