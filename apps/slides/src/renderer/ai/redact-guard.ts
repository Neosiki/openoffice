import { placeholderSource } from './redact'
import type { RenderNode, RenderSlide, TableRenderNode, TextLine } from '@genoffice/pptx-render'

/**
 * Stop a model edit from damaging a span the reader withheld.
 *
 * ## What is at stake
 *
 * A mark is a *label plus the real words it stands for*, both in the deck. So
 * two different mistakes are possible and they are not equally bad:
 *
 * - **leaking** — the words reach the model. The prompt path already prevents
 *   this; nothing here can undo a leak that already happened.
 * - **destroying** — the model rewrites the words, or drops the element, and
 *   the reader loses data they chose to keep. Silent, and the file still opens.
 *
 * So this is a damage guard, not a secrecy guard, with one exception: an edit that
 * takes the mark off and keeps the words lets the next request carry them. The mark
 * is the reader's, so the model can neither clear nor rename it.
 *
 * ## Two shapes of check
 *
 * Ops mostly address an element by id, so a withheld element is simply refused.
 * `findReplace` is the exception: it substitutes text inside runs, and matching
 * there is per-run ("matches that span two differently formatted runs are not
 * replaced"), which makes the test exact and cheap — *if `find` occurs inside a
 * run that is withheld, that match damages the span*. No position arithmetic and
 * no before/after text comparison, which is what the same problem costs in a
 * prose editor.
 *
 * ## What is deliberately still allowed
 *
 * Moving, resizing, recolouring, reordering, restyling and writing speaker notes
 * do not touch a withheld run's text or its mark, and refusing them would make
 * the feature unusable for ordinary work. Turning the underline off is allowed
 * too: the words stay hidden, only the hint goes — the reader's own call.
 *
 * A table is refused by the cell, not as a whole: the other cells, new rows and
 * columns, and merging or splitting (which carry text and mark along) stay open.
 */

/**
 * Ops that write into an element's content, so touching a withheld element with
 * one of these costs the reader something. Anything not listed here is geometry,
 * appearance or metadata.
 */
const CONTENT_OPS = new Set([
  'setText',
  'deleteElement',
  'setTableCell',
  'tableStructure',
  'ungroupElement',
  'replacePicture',
  'addMedia',
  'insertEquation',
  'pasteElements',
  'setShapeCustomGeometry',
  // keeps one shape's text and drops the others'
  'mergeShapes',
  // rebuilds the words as a diagram, which has no marks
  'convertToSmartArt',
])

/** Ops that drop a whole page, and so any span on it. */
const PAGE_DELETE_OPS = new Set(['deleteSlide'])

/** Ops after which a page number in the same batch no longer means the page on screen. */
const PAGE_ORDER_OPS = new Set([
  'deleteSlide',
  'duplicateSlide',
  'addBlankSlide',
  'addSlideWithLayout',
  'pasteSlide',
  'insertSlidePptx',
  'moveSlide',
])

type Op = Record<string, unknown>

function labelInLines(lines: TextLine[] | undefined): string | null {
  for (const line of lines ?? []) {
    for (const run of line.runs) if (run.redact) return run.redact
  }
  return null
}

/**
 * The label of whatever this node withholds, if anything — recursing into group
 * children, because a group is a legal op target in its own right and destroying
 * or ungrouping it would take its withheld descendants with it.
 */
function labelOf(node: RenderNode): string | null {
  if (node.type === 'picture') return node.redact ?? null
  if (node.type === 'group') {
    for (const child of node.children) {
      const hit = labelOf(child)
      if (hit) return hit
    }
    return null
  }
  if (node.type === 'table') {
    for (const cell of node.cells) {
      const hit = labelInLines(cell.text?.lines)
      if (hit) return hit
    }
    return null
  }
  if (node.type !== 'shape' && node.type !== 'text') return null
  return labelInLines(node.text?.lines)
}

/**
 * The label an op would cost this table. `moved` says an earlier op of the same
 * batch changed the rows or columns, so the numbers no longer name cells on screen.
 */
function labelInTable(table: TableRenderNode, op: Op, moved: boolean): string | null {
  const structure = op.op === 'tableStructure'
  const byRow = op.kind === 'delete-row'
  if (structure && !byRow && op.kind !== 'delete-col') return null
  if (moved || !(structure || op.op === 'setTableCell')) return labelOf(table)
  const from = Number(op.index)
  const to = from + Math.max(1, Number(op.count) || 1)
  for (const cell of table.cells) {
    const start = byRow ? cell.row : cell.col
    const end = start + ((byRow ? cell.rowSpan : cell.gridSpan) ?? 1)
    const touched = structure
      ? start < to && end > from
      : cell.row === Number(op.row) && cell.col === Number(op.col)
    const hit = touched ? labelInLines(cell.text?.lines) : null
    if (hit) return hit
  }
  return null
}

const targetField = (op: Op, key: 'slide' | 'el' | 'part'): unknown =>
  (op.target as Record<string, unknown> | undefined)?.[key]

/** The elements an op addresses: one, or several for an op that takes a list. */
function refsOf(op: Op): string[] {
  const list = [op.ids, op.els].flatMap((v) => (Array.isArray(v) ? v : []))
  const refs = [...list, targetField(op, 'el') ?? op.elementId]
  return refs.filter((ref): ref is string => typeof ref === 'string' && ref !== '')
}

function findNode(nodes: RenderNode[], ref: string): RenderNode | null {
  for (const n of nodes) {
    if (n.id === ref || n.sourceId === ref || n.durableId === ref) return n
    if (n.type === 'group') {
      const hit = findNode(n.children, ref)
      if (hit) return hit
    }
  }
  return null
}

/** Any withheld span anywhere on this page, label included. */
function withheldOnSlide(slide: RenderSlide | undefined): string | null {
  if (!slide) return null
  const walk = (nodes: RenderNode[]): string | null => {
    for (const n of nodes) {
      if (n.type === 'group') {
        const hit = walk(n.children)
        if (hit) return hit
        continue
      }
      const label = labelOf(n)
      if (label) return label
    }
    return null
  }
  return walk(slide.nodes)
}

/**
 * The pages an op may be about: the one it names, or every page when the name cannot
 * be placed on the deck as it stands (refusing too much beats losing a span).
 */
function pagesOf(op: Op, slides: RenderSlide[], reordered: boolean): RenderSlide[] {
  if (targetField(op, 'part')) return []
  const ref = targetField(op, 'slide') ?? op.slideIndex
  if (typeof ref === 'number' && !reordered) return slides[ref] ? [slides[ref]] : []
  if (typeof ref === 'string') {
    const named = slides.find((s) => {
      const part = /slide(\d+)\.xml$/.exec(s.partPath ?? '')
      return part !== null && `s_${part[1]}` === ref
    })
    if (named) return [named]
  }
  return slides
}

/**
 * Check one op. Returns null when it may proceed, or a failure to hand back.
 *
 * `earlier` are the ops before it in the same batch. They have not run yet, so
 * `slides` is the deck before all of them.
 */
export function redactGuardFor(
  op: Op,
  slides: RenderSlide[],
  earlier: readonly Op[] = [],
): { reason: string; label: string } | null {
  const name = String(op.op ?? '')
  if (!name) return null

  if (name === 'findReplace') {
    const find = op.find
    if (typeof find !== 'string' || !find) return null
    // The haystack keeps its case when the search does, so the needle must too.
    // Lowercasing it unconditionally made a case-sensitive search unable to match
    // anything with a capital letter — which silently under-refuses.
    const caseSensitive = op.matchCase === true
    const needle = caseSensitive ? find : find.toLowerCase()
    // matching is per run, so a hit inside a withheld run is exactly the damage
    const walk = (nodes: RenderNode[]): string | null => {
      for (const n of nodes) {
        if (n.type === 'group') {
          const hit = walk(n.children)
          if (hit) return hit
          continue
        }
        if (n.type === 'picture' && n.redact) return n.redact
        const lines =
          n.type === 'table'
            ? n.cells.flatMap((cell) => cell.text?.lines ?? [])
            : n.type === 'shape' || n.type === 'text'
              ? (n.text?.lines ?? [])
              : []
        for (const line of lines) {
          for (const run of line.runs) {
            if (!run.redact) continue
            const hay = caseSensitive ? run.text : run.text.toLowerCase()
            if (hay.includes(needle)) return run.redact
          }
        }
      }
      return null
    }
    for (const slide of slides) {
      const label = walk(slide.nodes)
      if (label) {
        return {
          label,
          reason:
            `this replacement would rewrite text withheld from the model ({{${label}}}). ` +
            `The model was never shown those words, so it cannot have meant to change them. ` +
            `Rephrase around the placeholder instead.`,
        }
      }
    }
    return null
  }

  const pages = pagesOf(
    op,
    slides,
    earlier.some((e) => PAGE_ORDER_OPS.has(String(e.op))),
  )

  if (PAGE_DELETE_OPS.has(name)) {
    for (const page of pages) {
      const label = withheldOnSlide(page)
      if (label) {
        return {
          label,
          reason: `deleting this page would drop a span withheld from the model ({{${label}}}). Only the reader can clear the mark, or delete the page themselves.`,
        }
      }
    }
    return null
  }

  const marking = name === 'setRedaction'
  if (!marking && !CONTENT_OPS.has(name)) return null

  for (const ref of refsOf(op)) {
    const nodes = pages.flatMap((page) => findNode(page.nodes, ref) ?? [])
    if (nodes.length === 0) {
      const label = pages.map(withheldOnSlide).find((l) => l !== null)
      if (!label) continue
      return {
        label,
        reason: `"${ref}" is not an element on this page as it stands, and the page holds a span withheld from the model ({{${label}}}). Use an id that read_slide lists, in a separate call.`,
      }
    }
    const moved = earlier.some(
      (e) => (e.op === 'tableStructure' || e.op === 'tableMerge') && refsOf(e).length > 0,
    )
    for (const node of nodes) {
      const label = node.type === 'table' ? labelInTable(node, op, moved) : labelOf(node)
      if (!label) continue
      return {
        label,
        reason: marking
          ? `only the reader can clear or rename what they withheld ({{${label}}}). Tell them to right-click it on the slide.`
          : `this edit would overwrite a span withheld from the model ({{${label}}}). Its words stay in the deck; change the text around the placeholder with findReplace, or leave this one as it is.`,
      }
    }
  }

  return null
}

/** Whether building these pages anew (every page by default) would drop a withheld span. */
export function redactGuardForPages(
  slides: RenderSlide[],
  pages: readonly number[] = slides.map((_, i) => i),
): { reason: string; label: string } | null {
  for (const page of pages) {
    const label = withheldOnSlide(slides[page])
    if (label) {
      return {
        label,
        reason: `page ${page + 1} holds a span withheld from the model ({{${label}}}), and building it anew would drop it. Edit the page in place or add new pages instead; only the reader can clear the mark.`,
      }
    }
  }
  return null
}

/** The marker as the model knows it, for an error message. */
export function guardPlaceholderLabel(label: string): string {
  return placeholderSource(label)
}
