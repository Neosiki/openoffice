import { PRESENTATION_MIN_TEXT_PT } from '@genoffice/pipelines/slides/templates'
import { recordOf } from './command'

/** One page the model wrote, before it goes to the command. */

/** A page far beyond what the format can hold: 48 elements of a few hundred characters each */
const PAGE_CHARS = 200_000

/**
 * The page spec as an object, or why it is not taken.
 *
 * The command opens the address or the path of an image element, which would let a page send
 * a request with what the model read or pull a file of this PC into the deck. No element with
 * a source of its own gets there.
 */
export function pageSpec(raw: unknown): { spec: Record<string, unknown> } | { problem: string } {
  let given = raw
  if (typeof raw === 'string') {
    try {
      given = JSON.parse(raw)
    } catch {
      return { problem: '"spec" is not valid JSON; pass it as an object' }
    }
  }
  const spec = recordOf(given)
  if (!Array.isArray(spec.elements) || spec.elements.length === 0)
    return { problem: '"spec" needs {"background", "elements"} with at least one element' }
  if (JSON.stringify(spec).length > PAGE_CHARS)
    return { problem: 'the page is too large; keep to a few short texts and simple shapes' }
  const source = sourceIn(spec)
  if (source)
    return {
      problem: `${source}. Pictures are not available: use text, shapes and tables, and leave the picture out`,
    }
  return { spec: { background: spec.background, elements: spec.elements } }
}

function sourceIn(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null
  if (!Array.isArray(value)) {
    const { type } = value as { type?: unknown }
    if (typeof type === 'string' && /image|picture|photo|video|audio/i.test(type))
      return `the page has an element of type "${type}"`
  }
  for (const [key, inner] of Object.entries(value)) {
    if (/^(?:url|src|href)$/i.test(key)) return `the page has an element with "${key}"`
    const found = sourceIn(inner)
    if (found) return found
  }
  return null
}

/** The texts of a page, table cells included */
export function pageTexts(value: unknown): string[] {
  if (typeof value === 'string') return []
  if (Array.isArray(value)) return value.flatMap(pageTexts)
  return Object.entries(recordOf(value)).flatMap(([key, inner]) => {
    if (key === 'text' && typeof inner === 'string') return [inner]
    if (key === 'rows' && Array.isArray(inner))
      return inner.flat().flatMap((cell) => (typeof cell === 'string' ? [cell] : pageTexts(cell)))
    return pageTexts(inner)
  })
}

/** The layout audit of the command does not look at type sizes */
export function smallText(value: unknown): string | null {
  const sizes = sizesIn(value).filter((size) => size < PRESENTATION_MIN_TEXT_PT)
  return sizes.length
    ? `${sizes.length} text(s) below ${PRESENTATION_MIN_TEXT_PT}pt (smallest ${Math.min(...sizes)}pt), too small to read when projected; raise them and cut the wording`
    : null
}

function sizesIn(value: unknown): number[] {
  if (!value || typeof value !== 'object') return []
  return Object.entries(value).flatMap(([key, inner]) =>
    key === 'sizePt' && typeof inner === 'number' ? [inner] : sizesIn(inner),
  )
}
