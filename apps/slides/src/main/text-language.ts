/**
 * Review > Language: the language PowerPoint lays the text out and proofs it as (a:rPr lang).
 * Hangul keeps its words whole only in text marked Korean, so an older deck that names no
 * language is repaired by marking all of it.
 */
import type { Slide, SlideElement } from '@genoffice/pptx-engine'
import type { Op } from '@genoffice/pptx-ops'
import type { SetTextLanguageOp } from '../shared/ipc'

const holdsText = (el: SlideElement): boolean => {
  const said = (body?: { paragraphs: Array<{ runs: Array<{ text: string }> }> }): boolean =>
    !!body?.paragraphs.some((p) => p.runs.some((r) => r.text.trim()))
  if (el.type === 'text' || el.type === 'shape') return said(el.text)
  return el.type === 'table' && el.rows.some((row) => row.some((cell) => said(cell.text)))
}

/** One edit for every object of the scope that says something, group members at any depth. */
export function textLanguageEdits(slides: Slide[], op: SetTextLanguageOp): Op[] {
  const font = { lang: op.lang }
  const edits: Op[] = []
  slides.forEach((slide, index) => {
    if (op.slideIndex != null && op.slideIndex !== index) return
    const wanted = op.sourceIds && new Set(op.sourceIds)
    const visit = (el: SlideElement, picked: boolean, group?: string): void => {
      const own = picked || !wanted || wanted.has(el.id)
      if (el.type === 'group') {
        for (const child of el.children) visit(child, own, group ?? el.id)
      } else if (own && holdsText(el)) {
        edits.push({
          op: 'setFont',
          target: { slide: index, el: el.id },
          font,
          ...(group ? { group } : {}),
        })
      }
    }
    for (const el of slide.elements) visit(el, false)
  })
  return edits
}
