/**
 * Infographic markers at the moment of writing: find the markers a write
 * carries, check each request against the material of the conversation, and
 * swap every marker for its static figure. A write either has all of its
 * markers drawn or is refused whole; a marker never reaches the document.
 *
 * Only the characters a marker occupies change. Nothing here parses the
 * document and writes it back, so the rest of a write (and the page around
 * it) keeps its markup exactly.
 */
import {
  ASK_QUESTIONS_TOOL,
  DRIVE_READ_TOOL,
  readQuestionRecord,
  type AgentMessage,
} from '@genoffice/agent-core'
import type { Lang } from '@genoffice/i18n'
import {
  formatInfographicProblems,
  verifyInfographicRequest,
  type InfographicSourceText,
} from '@genoffice/pipelines/infographics'
import { questionRecordText } from '@genoffice/ui'
import { INFOGRAPHIC_MARKER_ATTR } from './infographic-guide'
import { INFOGRAPHIC_PHRASES, renderInfographic, type MeasureText } from './infographics'
import type { RedactionProjection } from './redact'

const ATTR_RE = new RegExp(INFOGRAPHIC_MARKER_ATTR, 'gi')

/**
 * The one form a marker may take: an empty template with the request in its
 * single double-quoted attribute. Whitespace between the parts is the only
 * freedom; a single-quoted value, a second attribute or content is not this.
 */
const MARKER_RE = new RegExp(
  `<template\\s+${INFOGRAPHIC_MARKER_ATTR}\\s*=\\s*"([^"]*)"\\s*>\\s*</template\\s*>`,
  'gi',
)

/** How often the marker attribute's name occurs in a text, in any form. */
export function countMarkerAttributes(text: string): number {
  return text.match(ATTR_RE)?.length ?? 0
}

export interface InfographicMarker {
  start: number
  end: number
  /** the attribute value as an HTML parser reads it (entities decoded) */
  request: string
}

/** Parses markup in template context, where a fragment of any element keeps its elements. */
function fragmentOf(html: string): DocumentFragment {
  const template = document.createElement('template')
  template.innerHTML = html
  return template.content
}

/** The well-formed markers of a text, in order. */
export function findInfographicMarkers(text: string): InfographicMarker[] {
  const markers: InfographicMarker[] = []
  for (const m of text.matchAll(MARKER_RE)) {
    const element = fragmentOf(m[0]).firstElementChild
    markers.push({
      start: m.index!,
      end: m.index! + m[0].length,
      request: element?.getAttribute(INFOGRAPHIC_MARKER_ATTR) ?? '',
    })
  }
  return markers
}

/** Markers that a parser would read as elements; one inside a comment or a script is text. */
function markerElements(text: string): number {
  return fragmentOf(text).querySelectorAll(`[${INFOGRAPHIC_MARKER_ATTR}]`).length
}

export const MARKER_FORM_PROBLEM = `A diagram marker is not in the required form, so nothing was written. Write each diagram as exactly <template ${INFOGRAPHIC_MARKER_ATTR}="REQUEST"></template>: one empty template element of its own (not inside a comment, script, attribute or text), the request JSON escaped in that one double-quoted attribute (& as &amp;, " as &quot;, < as &lt;, > as &gt;, ' as &#39;), nothing inside it and no other attribute. A marker cut off at the end of a page cannot be written either.`

const CHECK_ADVICE =
  "Nothing was written. Fix the requests and send the whole write again: quote each row's evidence word for word from the material of this conversation (the user's messages, the document, attachments, pages and search results read), with the label, value, unit and period as that passage states them. When a value or relationship a diagram needs is missing or conflicts, ask the user for just those items with ask_questions and write no marker for that diagram until they answer; leave the rest of the write as it was."

export interface PrepareInfographicsOptions {
  /** the material the requests are checked against; withheld content is not in it */
  sources: () => readonly InfographicSourceText[]
  /** the `<html lang>` of the document the figures land in */
  lang: string
  /** the page's body font, for measuring line breaks */
  fontFamily?: string
  measureText?: MeasureText
  /**
   * Occurrences of the attribute name the document already holds as plain
   * text (a page about this feature, say): the new content may keep that many
   * outside markers. Documents never store markers, so this is almost always 0.
   */
  allowedStray: number
}

export type PreparedInfographics =
  | {
      ok: true
      /** the texts with every marker swapped for its figure */
      texts: string[]
      /** figures drawn */
      figures: number
      /** figures that hold example data: the person has to agree before they land */
      samples: number
    }
  | { ok: false; reason: 'marker' | 'check' | 'split'; message: string }

/**
 * Turns every marker in `texts` (the new content of one write) into its
 * figure. All markers are checked before anything is drawn; one bad marker
 * refuses the whole write. Example data passes the check here; the caller
 * asks the person before writing it (`samples`).
 */
export function prepareInfographics(
  texts: readonly string[],
  options: PrepareInfographicsOptions,
): PreparedInfographics {
  const found = texts.map(findInfographicMarkers)
  const stray = texts.reduce(
    (sum, text, i) => sum + countMarkerAttributes(text) - found[i]!.length,
    0,
  )
  if (
    stray > options.allowedStray ||
    texts.some((text, i) => found[i]!.length > 0 && markerElements(text) < found[i]!.length)
  )
    return { ok: false, reason: 'marker', message: MARKER_FORM_PROBLEM }
  const total = found.reduce((sum, list) => sum + list.length, 0)
  if (total === 0) return { ok: true, texts: [...texts], figures: 0, samples: 0 }

  const sources = options.sources()
  const failures: string[] = []
  const splits: string[] = []
  const figures: string[][] = []
  let samples = 0
  let index = 0
  for (const list of found) {
    const drawn: string[] = []
    for (const marker of list) {
      index++
      const label = `Diagram ${index} of ${total}`
      const verified = verifyInfographicRequest(marker.request, sources, { sampleAllowed: true })
      if (!verified.ok) {
        failures.push(`${label}:\n${formatInfographicProblems(verified.problems)}`)
        continue
      }
      const named = verified.sources.filter((name) => name.trim() !== '')
      const rendered = renderInfographic(
        { request: verified.request, sources: named, rowSources: verified.rowSources },
        {
          lang: options.lang,
          ...(options.fontFamily ? { fontFamily: options.fontFamily } : {}),
          ...(options.measureText ? { measureText: options.measureText } : {}),
        },
      )
      if (!rendered.ok) {
        ;(rendered.split ? splits : failures).push(
          `${label} ("${verified.request.title}"): ${rendered.reason}`,
        )
        continue
      }
      if (verified.request.sample) samples++
      drawn.push(rendered.html)
    }
    figures.push(drawn)
  }
  if (failures.length > 0)
    return {
      ok: false,
      reason: 'check',
      message: `${[...failures, ...splits].join('\n\n')}\n\n${CHECK_ADVICE}`,
    }
  if (splits.length > 0)
    return {
      ok: false,
      reason: 'split',
      message: `${splits.join('\n\n')}\n\nNothing was written.`,
    }

  const out = texts.map((text, i) => {
    let result = ''
    let cursor = 0
    found[i]!.forEach((marker, j) => {
      result += text.slice(cursor, marker.start) + figures[i]![j]!
      cursor = marker.end
    })
    return result + text.slice(cursor)
  })
  return { ok: true, texts: out, figures: total, samples }
}

/** `<html lang>` of a page; '' when it declares none. */
export function pageLang(html: string): string {
  return /<html\b[^>]*?\slang\s*=\s*["']?([^"'\s>]+)/i.exec(html)?.[1] ?? ''
}

/** The value of the page brief's `--brief-font-body`, if it declares one. */
export function pageBodyFont(html: string): string | undefined {
  return /--brief-font-body\s*:\s*([^;}]+)/.exec(html)?.[1]?.trim() || undefined
}

const ENTITY_PROBE = /&(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);/i

function decodeEntities(text: string): string {
  if (!ENTITY_PROBE.test(text)) return text
  const area = document.createElement('textarea')
  area.innerHTML = text
  return area.value
}

/** Stands where withheld content was: no evidence can be quoted across it. */
const WITHHELD = String.fromCharCode(0xfffc)
const GAP = ` ${WITHHELD} `

/** Parts of a page no reader sees as text: comments, scripts, styles, templates, noscript. */
const UNREAD_RE =
  /<!--[\s\S]*?(?:-->|$)|<(script|style|template|noscript)\b[\s\S]*?(?:<\/\1\s*>|$)/gi
const TAG_RE = /<[^>]*>/g

/** Markup as plain text: tags become spaces, entities are decoded, whitespace runs become one space. */
function plainText(html: string): string {
  return decodeEntities(html.replace(TAG_RE, ' ')).replace(/\s+/g, ' ').trim()
}

/** The form a figure's text and a generator phrase are compared in. */
function phraseForm(text: string): string {
  return text.normalize('NFKC').replace(/\s+/g, ' ').trim()
}

/** The example notice of every document language: a figure that shows one holds made-up data. */
const SAMPLE_NOTICES = [
  ...new Set(Object.values(INFOGRAPHIC_PHRASES).map((p) => phraseForm(p.sample))),
]
/** "Source: " in every document language, as a figure's source line starts. */
const SOURCE_PREFIXES = [
  ...new Set(Object.values(INFOGRAPHIC_PHRASES).map((p) => `${phraseForm(p.source)}: `)),
]

/** The unread parts of `html` and the text runs between its tags elsewhere, as [from, to). */
function readableRuns(html: string): {
  unread: Array<[number, number]>
  runs: Array<[number, number]>
} {
  const unread: Array<[number, number]> = []
  const runs: Array<[number, number]> = []
  const scan = (from: number, to: number) => {
    let cursor = from
    for (const m of html.slice(from, to).matchAll(TAG_RE)) {
      const at = from + m.index!
      if (at > cursor) runs.push([cursor, at])
      cursor = at + m[0].length
    }
    if (to > cursor) runs.push([cursor, to])
  }
  let cursor = 0
  for (const m of html.matchAll(UNREAD_RE)) {
    scan(cursor, m.index!)
    cursor = m.index! + m[0].length
    unread.push([m.index!, cursor])
  }
  scan(cursor, html.length)
  return { unread, runs }
}

const runKey = (text: string) => text.replace(/\s+/g, ' ').trim()

/** The text runs of a page, each as its whitespace-collapsed text. */
function runKeys(html: string): Set<string> {
  const { runs } = readableRuns(html)
  return new Set(runs.map(([from, to]) => runKey(html.slice(from, to))).filter(Boolean))
}

/** Top-level <figure> elements of `html`: the whole element and its inside. */
function figureRanges(
  html: string,
): Array<{ start: number; end: number; innerStart: number; innerEnd: number }> {
  const out: Array<{ start: number; end: number; innerStart: number; innerEnd: number }> = []
  let depth = 0
  let start = 0
  let innerStart = 0
  for (const m of html.matchAll(/<(\/?)figure\b[^>]*>/gi)) {
    if (!m[1]) {
      if (depth++ === 0) {
        start = m.index!
        innerStart = m.index! + m[0].length
      }
    } else if (depth > 0 && --depth === 0) {
      out.push({ start, end: m.index! + m[0].length, innerStart, innerEnd: m.index! })
    }
  }
  if (depth > 0) out.push({ start, end: html.length, innerStart, innerEnd: html.length })
  return out
}

/** The names a figure's source line gives: one name, or "[1] a; [2] b". */
function sourceNames(line: string): string[] {
  if (!/^\[1\]\s/.test(line)) return line ? [line] : []
  return line
    .split(/;\s*(?=\[\d+\]\s)/)
    .map((part) => part.replace(/^\[\d+\]\s*/, '').trim())
    .filter(Boolean)
}

/**
 * What a figure with a source line backs: its text under the names of that
 * line. With several names, a description line numbered " [1, 2]" belongs to
 * those names only; the title and notes belong to all of them.
 */
function figureSources(inner: string): InfographicSourceText[] | null {
  let line: { start: number; end: number; names: string[] } | null = null
  for (const m of inner.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p\s*>/gi)) {
    const text = phraseForm(plainText(m[1]!))
    const prefix = SOURCE_PREFIXES.find((p) => text.startsWith(p))
    if (!prefix) continue
    const names = sourceNames(text.slice(prefix.length).trim())
    if (names.length) line = { start: m.index!, end: m.index! + m[0].length, names }
  }
  if (!line) return null
  const rest = inner.slice(0, line.start) + GAP + inner.slice(line.end)
  if (line.names.length === 1) return [{ name: line.names[0]!, text: plainText(rest) }]
  const own = line.names.map((): string[] => [])
  const common = rest
    .replace(/<svg\b[\s\S]*?(?:<\/svg\s*>|$)/gi, GAP)
    .replace(/<li\b[^>]*>([\s\S]*?)<\/li\s*>/gi, (whole, body: string) => {
      const text = plainText(body)
      const refs = /\s\[(\d+(?:,\s*\d+)*)\]$/.exec(text)
      if (!refs) return whole
      const quoted = text.slice(0, refs.index)
      for (const n of refs[1]!.split(',')) own[Number(n) - 1]?.push(quoted)
      return GAP
    })
  const shared = plainText(common)
  return line.names.map((name, i) => ({ name, text: [shared, ...own[i]!].join(GAP) }))
}

/**
 * The document as diagram evidence (see `documentInfographicSources`): the
 * text no source line names, and the named text of figures with a source line.
 */
function readDocument(
  projection: RedactionProjection,
  since: string | null,
): { body: string; named: InfographicSourceText[] } {
  const { raw, spans } = projection
  const { unread, runs } = readableRuns(raw)
  const cuts: Array<{ from: number; to: number; withheld: boolean }> = [
    ...unread.map(([from, to]) => ({ from, to, withheld: false })),
    ...spans.map((span) => ({ from: span.rawFrom, to: span.rawTo, withheld: true })),
  ]
  if (since !== null) {
    const kept = runKeys(since)
    for (const [from, to] of runs) {
      const key = runKey(raw.slice(from, to))
      if (key && !kept.has(key)) cuts.push({ from, to, withheld: true })
    }
  }
  cuts.sort((a, b) => a.from - b.from)
  let visible = ''
  let cursor = 0
  for (let i = 0; i < cuts.length;) {
    // overlapping cuts become one; it withholds when any of them does
    const { from } = cuts[i]!
    let { to, withheld } = cuts[i]!
    for (i++; i < cuts.length && cuts[i]!.from < to; i++) {
      to = Math.max(to, cuts[i]!.to)
      withheld ||= cuts[i]!.withheld
    }
    visible += raw.slice(cursor, from) + (withheld ? GAP : ' ')
    cursor = to
  }
  visible += raw.slice(cursor)

  const named: InfographicSourceText[] = []
  let body = ''
  cursor = 0
  for (const figure of figureRanges(visible)) {
    const inner = visible.slice(figure.innerStart, figure.innerEnd)
    const text = phraseForm(plainText(inner))
    const sample = SAMPLE_NOTICES.some((notice) => text.includes(notice))
    const sources = sample ? null : figureSources(inner)
    if (!sample && !sources) continue
    // an example diagram backs nothing; a sourced one backs its values under its sources' names
    if (sources) named.push(...sources)
    body += visible.slice(cursor, figure.start) + GAP
    cursor = figure.end
  }
  body += visible.slice(cursor)
  return { body: plainText(body), named }
}

/**
 * The text of the document as a reader sees it, for quoting a table or a
 * paragraph as evidence: markup becomes spaces (so table cells stay apart),
 * scripts, styles, comments and templates go, entities are decoded. Every
 * withheld span becomes a mark that matches nothing, so neither the hidden
 * text nor the placeholder the model saw can back a value. So do an example
 * diagram (it shows the example notice of the figure writer), a diagram
 * with a source line (its text is named after that line, see
 * `documentInfographicSources`) and, given `since`, every text run the page
 * did not have then.
 */
export function documentSourceText(
  projection: RedactionProjection,
  since: string | null = null,
): string {
  return readDocument(projection, since).body
}

/**
 * The open document as diagram material: its text with no name (a figure
 * drawn from it shows no source line), then the text of each diagram that
 * names its sources, under those names, so a diagram drawn again from it
 * keeps its source line. Example diagrams back nothing.
 *
 * `since` is the page when the conversation's first run started: a text run
 * (the text between two tags) that it did not hold, such as a sentence the
 * AI wrote in this conversation or a run the AI changed, backs nothing.
 * Text the person typed during the conversation is left out with it.
 */
export function documentInfographicSources(
  projection: RedactionProjection,
  since: string | null = null,
): InfographicSourceText[] {
  const { body, named } = readDocument(projection, since)
  return [...(body ? [{ name: '', text: body }] : []), ...named]
}

/** Elements whose content is text: a <figure> inside one would end it early. */
const TEXT_LEVEL = [
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'pre',
  'a',
  'abbr',
  'b',
  'bdi',
  'bdo',
  'button',
  'cite',
  'code',
  'data',
  'dfn',
  'dt',
  'em',
  'i',
  'kbd',
  'label',
  'legend',
  'mark',
  'q',
  's',
  'samp',
  'small',
  'span',
  'strong',
  'sub',
  'summary',
  'sup',
  'time',
  'u',
  'var',
].join(',')

/** Markers of a page that a parser places inside a paragraph, heading or other text-level element. */
export function markersInTextLevel(html: string): number {
  if (countMarkerAttributes(html) === 0) return 0
  const page = new DOMParser().parseFromString(html, 'text/html')
  return [...page.querySelectorAll(`template[${INFOGRAPHIC_MARKER_ATTR}]`)].filter(
    (marker) => marker.parentElement?.closest(TEXT_LEVEL) != null,
  ).length
}

export const MARKER_PLACE_PROBLEM = `A diagram marker sits inside a paragraph, heading or other text-level element (such as <p>, <h2>, <span>, <a> or <strong>), where a figure cannot stand, so nothing was written. Put each marker between blocks: insert_html before or after an element, or replace a whole element; never inside a sentence.`

/** Tools whose result starts with "<name> — …" on its first line, then the text read. */
const READ_TOOLS: ReadonlySet<string> = new Set([
  'read_attachment',
  'read_url',
  DRIVE_READ_TOOL,
  'read_knowledge_file',
])

/** One web_search result block: "N. title", the address, then the snippet. */
function searchSources(output: string): InfographicSourceText[] {
  const out: InfographicSourceText[] = []
  const lines = output.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const head = /^\d+\.\s(.*)$/.exec(lines[i]!)
    const address = lines[i + 1]?.trim() ?? ''
    if (!head || !/^https?:\/\//i.test(address)) continue
    const title = head[1]!.trim()
    const snippet: string[] = []
    let j = i + 2
    for (; j < lines.length && !/^\d+\.\s/.test(lines[j]!); j++) snippet.push(lines[j]!.trim())
    // the address stays readable text in the source line; the figure never links it
    out.push({
      name: title ? `${title} (${address})` : address,
      text: [title, ...snippet].join('\n'),
    })
    i = j - 1
  }
  return out
}

/**
 * The material of this conversation a diagram may draw on: what the user
 * wrote (and answered on question cards), and the text of the files, pages,
 * Drive files and search results the AI read, exactly as the model received
 * them. What the model itself wrote (replies, briefs, plans, tool calls) is
 * not material. User messages and answers carry no name, so a figure built
 * from them shows no source line; a file or page is named as the tool named
 * it, a search result by its title and address (as text).
 */
export function conversationInfographicSources(
  userTexts: readonly string[],
  messages: readonly AgentMessage[],
  lang: Lang,
): InfographicSourceText[] {
  const out: InfographicSourceText[] = []
  for (const text of userTexts) if (text.trim()) out.push({ name: '', text })
  const questions = new Map<string, unknown>()
  for (const message of messages) {
    if (message.role === 'assistant') {
      for (const call of message.toolCalls ?? [])
        if (call.name === ASK_QUESTIONS_TOOL) questions.set(call.id, call.input)
      continue
    }
    if (message.role !== 'tool') continue
    for (const result of message.results) {
      if (result.isError) continue
      if (result.name === ASK_QUESTIONS_TOOL) {
        const answers = questionRecordText(
          lang,
          readQuestionRecord({
            name: ASK_QUESTIONS_TOOL,
            input: questions.get(result.id),
            output: result.output,
            isError: result.isError,
          }),
        )
        if (answers.trim()) out.push({ name: '', text: answers })
      } else if (result.name === 'web_search') {
        out.push(...searchSources(result.output))
      } else if (READ_TOOLS.has(result.name)) {
        const newline = result.output.indexOf('\n')
        const head = newline < 0 ? result.output : result.output.slice(0, newline)
        const name = head.split(' — ')[0]!.trim()
        const body = newline < 0 ? '' : result.output.slice(newline + 1)
        if (body.trim()) out.push({ name, text: body })
      }
    }
  }
  return out
}

/** "Infographic: <kind> — …" lines a confirmed brief proposes; each one is a diagram the page must hold. */
export function briefDiagramCount(sections: readonly { brief: string }[]): number {
  return sections.reduce(
    (sum, section) => sum + (section.brief.match(/\bInfographic\s*:/gi)?.length ?? 0),
    0,
  )
}
