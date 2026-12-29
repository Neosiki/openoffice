/**
 * Writing an edited text body back from the bytes it came from.
 *
 * The model does not hold everything a paragraph says: text effects, theme-colour shades, the
 * mark's own properties, extension lists. Before an edit every paragraph and run is marked with
 * its place in the element's XML (`traceText`); the marks travel with the objects an edit copies,
 * splits and moves. Writing back (`tracedTextXml`) then starts from those bytes: a paragraph
 * nobody touched is written as it stood, a changed run keeps its properties but for the ones that
 * changed, and only text without a source is generated from the model.
 *
 * The marks hold for one version of the XML alone, which `srcKey` names: once the edit is baked
 * into it, the next trace starts over.
 */
import {
  generateParagraphXml,
  generateRunXml,
  isSoftBreakRun,
  patchBreak,
  patchParagraphPPrXml,
  patchRun,
  topLevelChildren,
} from './generate'
import type { Paragraph, PPrDirty, TextBody, TextRun } from './types'

/** Run index of the paragraph mark, whose properties a run typed into an empty paragraph takes */
const MARK = -1

interface SourceRun {
  /** a:r, a:br, a:fld, or the wrapper of an equation */
  name: string
  xml: string
  /** Its <a:rPr>, '' without one */
  rPr: string
}

interface SourceParagraph {
  xml: string
  /** White space between it and the paragraph before */
  lead: string
  open: string
  pPr: string
  runs: SourceRun[]
  /** <a:endParaRPr>, '' without one */
  end: string
}

const OPEN_TAG = /^<[^\s/>]+(?:"[^"]*"|'[^']*'|[^"'>])*>/

const childrenOf = (xml: string): Array<{ name: string; start: number; end: number }> => {
  const open = OPEN_TAG.exec(xml)?.[0]
  return !open || open.endsWith('/>') ? [] : topLevelChildren(xml, open.length, xml.length)
}

const firstChild = (xml: string, name: string): string => {
  const c = childrenOf(xml).find((x) => x.name === name)
  return c ? xml.slice(c.start, c.end) : ''
}

/** The content of the text body inside an element's XML (a shape's p:txBody, a cell's a:txBody). */
function bodyContent(xml: string): { from: number; to: number } | null {
  const open = /<([ap]:txBody)\b[^>]*>/.exec(xml)
  if (!open || open[0].endsWith('/>')) return null
  const to = xml.lastIndexOf(`</${open[1]}>`)
  const from = open.index + open[0].length
  return to < from ? null : { from, to }
}

/** Names one version of a body's content. */
function keyOf(content: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < content.length; i++) h = Math.imul(h ^ content.charCodeAt(i), 0x01000193)
  return `${content.length}:${(h >>> 0).toString(36)}`
}

const isEquation = (name: string): boolean => name === 'a14:m' || name === 'mc:AlternateContent'

function readParagraph(xml: string, lead: string): SourceParagraph {
  const out: SourceParagraph = { xml, lead, open: '<a:p>', pPr: '', runs: [], end: '' }
  const open = OPEN_TAG.exec(xml)![0]
  if (!open.endsWith('/>')) out.open = open
  for (const c of childrenOf(xml)) {
    const part = xml.slice(c.start, c.end)
    if (c.name === 'a:pPr') out.pPr ||= part
    else if (c.name === 'a:endParaRPr') out.end = part
    else if (c.name === 'a:r' || c.name === 'a:br' || c.name === 'a:fld' || isEquation(c.name))
      out.runs.push({ name: c.name, xml: part, rPr: firstChild(part, 'a:rPr') })
  }
  return out
}

/** The paragraphs of a body and where the first of them begins and the last one ends. */
function readParagraphs(content: string): { list: SourceParagraph[]; from: number; to: number } {
  const spans = topLevelChildren(content, 0, content.length).filter((c) => c.name === 'a:p')
  let at = spans[0]?.start ?? content.length
  const from = at
  const list = spans.map((s) => {
    const lead = content.slice(at, s.start)
    at = s.end
    return readParagraph(content.slice(s.start, s.end), lead)
  })
  return { list, from, to: at }
}

/** A run whose only text is a line break reads as a soft break, like a:br. */
const isBreak = (r: SourceRun): boolean =>
  r.name === 'a:br' || (r.name === 'a:r' && /<a:t(?:\s[^>]*)?>\r?\n<\/a:t>/.test(r.xml))

const fits = (run: TextRun, r: SourceRun): boolean =>
  isSoftBreakRun(run) === isBreak(r) &&
  !!run.rawXml === isEquation(r.name) &&
  !!run.field === (r.name === 'a:fld')

/** An empty paragraph is one textless run in the model, whatever the file has for it. */
const isBlank = (runs: TextRun[]): boolean =>
  runs.length === 1 && !runs[0]!.text && !runs[0]!.field && !runs[0]!.rawXml

function tracedRuns(runs: TextRun[], source: SourceParagraph | undefined, para: number): TextRun[] {
  const at = (j: number): Pick<TextRun, 'src'> => ({ src: [para, j] })
  if (
    source &&
    runs.length === source.runs.length &&
    runs.every((r, j) => fits(r, source.runs[j]!))
  )
    if (!(isBlank(runs) && source.end)) return runs.map((r, j) => ({ ...r, ...at(j) }))
  if (source && isBlank(runs)) return [{ ...runs[0]!, ...at(MARK) }]
  return runs.map(({ src: _src, ...r }) => r)
}

/**
 * Marks where every paragraph and run stands in `xml`, the element's XML as it is now. Call it
 * before an edit; a body whose marks still hold keeps them. False when some of the text could
 * not be found there.
 */
export function traceText(body: TextBody, xml: string): boolean {
  const span = bodyContent(xml)
  if (!span) return false
  const content = xml.slice(span.from, span.to)
  const key = keyOf(content)
  if (body.srcKey === key) return true
  const { list } = readParagraphs(content)
  const same = list.length === body.paragraphs.length
  body.srcKey = key
  body.paragraphs = body.paragraphs.map(({ src: _src, ...p }, i) => {
    const source = same ? list[i] : undefined
    return { ...p, ...(source ? { src: i } : {}), runs: tracedRuns(p.runs, source, i) }
  })
  return same && body.paragraphs.every((p) => p.runs.every((r) => r.src))
}

const attrOf = (tag: string, name: string): string | undefined =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]

/** The paragraph properties an edit of the text itself can change: alignment and level. */
function pPrXml(p: Paragraph, source: SourceParagraph): string {
  const tag = OPEN_TAG.exec(source.pPr)?.[0] ?? ''
  const level = (p.level ?? 0) !== (Number(attrOf(tag, 'lvl')) || 0)
  const which: PPrDirty = {
    ...(p.pPrExplicit?.align && p.align !== parsedAlign(attrOf(tag, 'algn'))
      ? { align: true }
      : {}),
    ...(level ? { level } : {}),
    // A hanging indent of the paragraph's own steps with its level; an inherited one follows it
    ...(level && p.pPrExplicit?.marL && p.pPrExplicit.indent ? { indents: true } : {}),
  }
  if (!Object.keys(which).length) return source.pPr
  return firstChild(patchParagraphPPrXml(`<a:p>${source.pPr}</a:p>`, p, which), 'a:pPr')
}

const ALIGN: Record<string, Paragraph['align']> = { l: 'left', ctr: 'center', r: 'right' }
const parsedAlign = (algn: string | undefined): Paragraph['align'] =>
  algn === undefined ? undefined : (ALIGN[algn] ?? 'justify')

const asRun = (rPr: string): string => `<a:r>${rPr}<a:t></a:t></a:r>`
const breakLike = (rPr: string): string => (rPr ? `<a:br>${rPr}</a:br>` : '<a:br/>')
const patchedRPr = (rPr: string, run: TextRun): string =>
  firstChild(patchRun(asRun(rPr), run), 'a:rPr')
/** The mark's properties as a run's, and a run's as the mark's. */
const markAs = (xml: string, from: string, to: string): string =>
  xml.replace(new RegExp(`^<${from}\\b`), `<${to}`).replace(new RegExp(`</${from}>$`), `</${to}>`)

function runXml(run: TextRun, source: SourceParagraph[]): string {
  const [para, index] = run.src ?? []
  const own = para === undefined ? undefined : source[para]
  const from =
    own && index === MARK
      ? { name: 'mark', xml: '', rPr: markAs(own.end, 'a:endParaRPr', 'a:rPr') }
      : own?.runs[index!]
  // An equation is its own bytes, with what the model restyled in them
  if (!from || run.rawXml) return generateRunXml(run)
  if (isSoftBreakRun(run))
    return from.name === 'a:r' && isBreak(from)
      ? patchRun(from.xml, run)
      : patchBreak(from.name === 'a:br' ? from.xml : breakLike(from.rPr), run)
  if (run.field) {
    if (from.name !== 'a:fld' || attrOf(OPEN_TAG.exec(from.xml)![0], 'id') !== run.fieldId)
      return withRPr(generateRunXml(run), patchedRPr(from.rPr, run))
    return patchRun(from.xml, run)
  }
  const base = from.name === 'a:r' && !isBreak(from) ? from.xml : asRun(from.rPr)
  // Line ends typed or pasted into the text are breaks of the paragraph's lines
  return run.text
    .split(/\r\n|\r|\n/)
    .map((text, i, parts) => (text || parts.length === 1 ? patchRun(base, { ...run, text }) : ''))
    .join(breakLike(patchedRPr(from.rPr, run)))
}

const withRPr = (xml: string, rPr: string): string => {
  const c = childrenOf(xml).find((x) => x.name === 'a:rPr')
  return c && rPr ? xml.slice(0, c.start) + rPr + xml.slice(c.end) : xml
}

const hasText = (r: SourceRun): boolean => /<a:t(?:\s[^>]*)?>[^<]/.test(r.xml)

function paragraphXml(p: Paragraph, source: SourceParagraph[]): string {
  const from = p.src === undefined ? undefined : source[p.src]
  if (!from) return generateParagraphXml(p)
  const pPr = pPrXml(p, from)
  let runs = p.runs.map((r) => runXml(r, source))
  let { end } = from
  if (end && p.endMark)
    end = markAs(
      patchedRPr(markAs(end, 'a:endParaRPr', 'a:rPr'), p.endMark),
      'a:rPr',
      'a:endParaRPr',
    )
  let same =
    end === from.end &&
    runs.length === from.runs.length &&
    runs.every((x, i) => x === from.runs[i]!.xml)
  if (isBlank(p.runs)) {
    const [run] = p.runs
    if (run!.paraMark && run!.src?.[0] === p.src && run!.src![1] === MARK) {
      runs = []
      same = !from.runs.some(hasText)
    } else if (!same) {
      // All its text is gone: the mark takes over the look of the run it was in
      const rPr = firstChild(runs[0]!, 'a:rPr')
      runs = []
      if (rPr) end = markAs(rPr, 'a:rPr', 'a:endParaRPr')
    }
  }
  if (same && pPr === from.pPr) return from.lead + from.xml
  return `${from.lead}${from.open}${pPr}${runs.join('')}${end}</a:p>`
}

/**
 * The element's XML with the body's paragraphs written from their sources. Null when the body
 * carries no marks for this XML and cannot be marked now either: text was moved or added to it
 * without a trace.
 */
export function sourcedTextXml(body: TextBody, xml: string, moved = false): string | null {
  const traced = tracedTextXml(body, xml)
  if (traced !== null) return traced
  // Marks for another version mean that one has been baked since, so the model stands as the XML
  // does; without any, only an edit in place leaves it so
  if (moved && !body.srcKey) return null
  const now = { ...body }
  return traceText(now, xml) ? tracedTextXml(now, xml) : null
}

function tracedTextXml(body: TextBody, xml: string): string | null {
  const span = bodyContent(xml)
  if (!span || !body.srcKey) return null
  const content = xml.slice(span.from, span.to)
  if (keyOf(content) !== body.srcKey) return null
  const { list, from, to } = readParagraphs(content)
  const paras = body.paragraphs.map((p) => paragraphXml(p, list)).join('') || '<a:p/>'
  return (
    xml.slice(0, span.from) +
    content.slice(0, from) +
    paras +
    content.slice(to) +
    xml.slice(span.to)
  )
}
