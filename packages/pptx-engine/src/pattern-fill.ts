/**
 * Pattern fills (<a:pattFill>) as an edit makes them: one of the 48 patterns PowerPoint offers
 * and two colors. What the edit leaves out stays as it is in the file, down to the theme color
 * it follows; a fill that was no pattern before starts with the two colors PowerPoint starts with.
 */
import { srgbClrXml, topLevelChildren } from './generate'
import { schemeClrNodeXml, type SchemeColorSpec } from './scheme-color'
import type { Fill } from './types'

/** #RRGGBB(AA), or a color of the theme the pattern follows */
export type PatternColor = string | SchemeColorSpec

export interface PatternFillPatch {
  /** ST_PresetPatternVal */
  pattern: string
  /** The dots; what they are now when left out */
  fg?: PatternColor
  /** What is between them */
  bg?: PatternColor
}

export function isPatternFillPatch(fill: unknown): fill is PatternFillPatch {
  return typeof fill === 'object' && fill !== null && 'pattern' in fill
}

/** The two colors a new pattern has, whatever the fill was before */
const FIRST: { fg: SchemeColorSpec; bg: SchemeColorSpec } = {
  fg: { scheme: 'accent1' },
  bg: { scheme: 'bg1' },
}

const colorXml = (color: PatternColor): string =>
  typeof color === 'string' ? srgbClrXml(color) : schemeClrNodeXml(color)

/** The color node in one of the two of a pattern. */
function hadColor(xml: string | undefined, tag: 'fgClr' | 'bgClr'): string | undefined {
  return xml && new RegExp(`<a:${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</a:${tag}>`).exec(xml)?.[1]
}

/**
 * `<a:pattFill>` for a pick. `was` is the fill it takes the place of, as the file has it, and
 * `shown` what the element shows, for a pattern that comes from a layout and not from the file.
 */
export function patternFillXml(pick: PatternFillPatch, was?: string, shown?: Fill): string {
  const had = was?.startsWith('<a:pattFill') ? was : undefined
  const from = !had && shown?.type === 'pattern' ? shown : undefined
  const part = (key: 'fg' | 'bg') =>
    (pick[key] !== undefined ? colorXml(pick[key]) : hadColor(had, `${key}Clr`)) ??
    colorXml(from?.[key] ?? FIRST[key])
  return `<a:pattFill prst="${pick.pattern}"><a:fgClr>${part('fg')}</a:fgClr><a:bgClr>${part('bg')}</a:bgClr></a:pattFill>`
}

/** What the element shows after the pick. */
export function patternFillModel(
  pick: PatternFillPatch,
  shown: Fill | undefined,
  resolve: (color: SchemeColorSpec) => string,
): Extract<Fill, { type: 'pattern' }> {
  const from = shown?.type === 'pattern' ? shown : undefined
  const part = (key: 'fg' | 'bg') => {
    const color = pick[key] ?? from?.[key] ?? FIRST[key]
    return typeof color === 'string' ? color : resolve(color)
  }
  return { type: 'pattern', preset: pick.pattern, fg: part('fg'), bg: part('bg') }
}

/** The fill of an element's own <p:spPr>, as the file has it. */
export function ownFillXml(xml: string): string | undefined {
  const open = /<p:spPr(?:\s[^>]*)?(?<!\/)>/.exec(xml)
  const end = open ? xml.indexOf('</p:spPr>', open.index) : -1
  if (!open || end < 0) return undefined
  const fill = topLevelChildren(xml, open.index + open[0].length, end).find((c) =>
    /^a:(?:no|solid|grad|blip|patt|grp)Fill$/.test(c.name),
  )
  return fill && xml.slice(fill.start, fill.end)
}
