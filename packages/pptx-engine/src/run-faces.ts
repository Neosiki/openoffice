/**
 * Which faces an edited run draws with.
 *
 * A run names a face for Latin text and one for East Asian text, and reading a file settles on
 * them by what the run says (`TextRun.fontFamily`, `latinFamily`, `eaFamily`). Hangul typed into
 * Latin text therefore moves the run to its other face, which is often not the run's own but one
 * the placeholder or the theme names for that script. Only reading the element as it will be
 * saved tells, so that is what this does: the text shows and measures as it will on reopening.
 */
import { patchedElementXml, type OpenedPptx } from './index'
import { CJK_RE, CS_RE, EA_SYMBOLS_RE } from './parse'
import { readElements } from './read-elements'
import { textScript } from './text-lang'
import { csScriptOfText } from './theme'
import type { Paragraph, Slide, SlideElement, TextBody, TextRun } from './types'

/** Signs of a symbol font (a:sym) */
const SIGNS_RE = /[\uf000-\uf0ff]/

/** What of a text the choice of its faces goes by. */
const faceClass = (text: string): string =>
  [
    CS_RE.test(text) ? (csScriptOfText(text) ?? 'cs') : '',
    CJK_RE.test(text) ? textScript(text) : '',
    EA_SYMBOLS_RE.test(text) ? 'symbols' : '',
    SIGNS_RE.test(text) ? (/^[\uf000-\uf0ff\s]+$/.test(text) ? 'signs' : 'signs in text') : '',
  ].join('|')

/** Whether a run that said `before` may draw with other faces now that it says `after`. */
export function textFacesChanged(before: string, after: string): boolean {
  return before !== after && (!before || faceClass(before) !== faceClass(after))
}

/** Whether any run of an edited body took the faces of a run that said another kind of text. */
export function runFacesMoved(before: Paragraph[], after: Paragraph[]): boolean {
  return after.some((p) =>
    p.runs.some(({ src, text }) => {
      const from = src && before[src[0]]?.runs[src[1]]
      return textFacesChanged(from?.text ?? '', text)
    }),
  )
}

const FACES = [
  'fontFamily',
  'latinFamily',
  'eaFamily',
  'symFamily',
  'fontScriptHint',
  'latinScriptHint',
  'eaLang',
] as const

/** What a run that states nothing of its own takes from the deck, and the flag that says it did */
const INHERITED = [
  ['color', 'colorInherited'],
  ['fontSize', 'fontSizeImplicit'],
  ['bold', 'boldImplicit'],
  ['italic', 'italicImplicit'],
] as const

/**
 * Text put on the slide knows nothing of the theme. Left so it is shown black whatever the
 * background, and the first edit writes that colour down.
 */
function takeInherited(run: TextRun, from: TextRun): void {
  for (const [key, implied] of INHERITED)
    if (run[key] === undefined && from[implied])
      Object.assign(run, { [key]: from[key], [implied]: true })
}

function takeFaces(run: TextRun, from: TextRun): void {
  takeInherited(run, from)
  // A font just given to the run goes into every slot, and is written from `fontFamily`
  if (run.fontFamily && !run.latinFont && !run.eaFont && !run.fontImplicit) return
  for (const key of FACES) {
    if (from[key] === undefined) delete run[key]
    else Object.assign(run, { [key]: from[key] })
  }
  if (from.fontImplicit) run.fontImplicit = true
}

const said = (runs: TextRun[]): string =>
  runs
    .map((r) => r.text)
    .join('')
    .replace(/\r\n?/g, '\n')

function settleBody(body: TextBody | undefined, read: TextBody | undefined): void {
  if (!body || !read) return
  body.paragraphs.forEach((p, i) => {
    const now = read.paragraphs[i]
    // text that is written another way than the model holds it keeps the faces it had
    if (!now || said(p.runs) !== said(now.runs)) return
    if (!said(p.runs)) {
      // an empty line is as high as the face of its mark
      if (p.runs[0] && now.runs[0]) takeFaces(p.runs[0], now.runs[0])
      return
    }
    let start = 0
    const spans = now.runs.map((run) => ({ run, from: start, to: (start += run.text.length) }))
    let at = 0
    for (const run of p.runs) {
      const from = at
      at += said([run]).length
      if (from === at) continue
      // a run that is written in parts, one for each of its lines, draws with the faces of all
      const parts = spans.filter((s) => s.from < at && s.to > from).map((s) => s.run)
      const source = parts.find((r) => r.latinFamily) ?? parts.find((r) => r.eaFamily) ?? parts[0]
      if (!source) continue
      // an equation names its own faces and is drawn in the colour of the text around it
      if (run.rawXml) takeInherited(run, source)
      else takeFaces(run, source)
    }
  })
}

function settleElement(el: SlideElement, read: SlideElement | undefined): void {
  if (el.type === 'text' || el.type === 'shape') {
    if (read?.type === 'text' || read?.type === 'shape') settleBody(el.text, read.text)
  } else if (el.type === 'table' && read?.type === 'table') {
    el.rows.forEach((row, r) =>
      row.forEach((cell, c) => settleBody(cell.text, read.rows[r]?.[c]?.text)),
    )
  } else if (el.type === 'group' && read?.type === 'group') {
    if (el.children.length === read.children.length)
      el.children.forEach((child, i) => settleElement(child, read.children[i]))
  }
}

/** Picks the faces of the text in `elements` again, from what the slide says of them as edited. */
export function settleRunFaces(opened: OpenedPptx, slide: Slide, elements: SlideElement[]): void {
  if (!elements.length) return
  const read = readElements(opened.archive, slide, elements.map(patchedElementXml))
  if (read) elements.forEach((el, i) => settleElement(el, read[i]))
}
