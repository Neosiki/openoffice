/**
 * The elements of an XML part as a tree, where a paragraph or a row has to be made like
 * another one. The whole part gives a tree of the few elements lines are found by; every
 * element is looked at only in the paragraphs and rows that are copied or taken out.
 */
import type { Span } from '../units'
import { attributesOf, readChars, scanXml, writeChars, type ElementHandler } from '../xml-text'

export interface Elem {
  /** as `Tag.name`: with the prefix this code knows the namespace by */
  readonly name: string
  readonly start: number
  /** the end of its start tag */
  readonly opened: number
  /** where its end tag begins; the end of the element when it is written `<a/>` */
  closes: number
  end: number
  readonly parent: Elem | null
  readonly children: Elem[]
}

/** A handler that puts elements into a tree, and the elements in the order they begin */
function collector(wants: (start: number) => boolean) {
  const all: Elem[] = []
  const open: (Elem | null)[] = []
  let current: Elem | null = null
  const handler: ElementHandler = {
    open: (tag) => {
      open.push(current)
      if (!wants(tag.start)) return
      const { name, start, end: opened } = tag
      const element: Elem = {
        name,
        start,
        opened,
        closes: opened,
        end: opened,
        parent: current,
        children: [],
      }
      current?.children.push(element)
      all.push(element)
      current = element
    },
    close: (tag) => {
      // an element that is not wanted left `current` as it was
      if (current && current !== open.at(-1)) {
        current.closes = tag.start
        current.end = tag.end
      }
      current = open.pop()!
    },
  }
  return { all, handler }
}

/** The elements with these names, in the order they begin */
export function outlineOf(xml: string, names: Iterable<string>, style?: 'local'): Elem[] {
  const { all, handler } = collector(() => true)
  const elements: Record<string, ElementHandler> = {}
  for (const name of names) elements[name] = handler
  scanXml(xml, { elements }, style)
  return all
}

/** Every element inside the spans, by where it begins */
export function detailsOf(
  xml: string,
  spans: readonly Pick<Span, 'start' | 'end'>[],
  style?: 'local',
): Map<number, Elem> {
  const wanted: { start: number; end: number }[] = []
  for (const { start, end } of [...spans].sort((a, b) => a.start - b.start)) {
    const last = wanted.at(-1)
    if (last && start < last.end) last.end = Math.max(last.end, end)
    else wanted.push({ start, end })
  }
  let next = 0
  const { all, handler } = collector((start) => {
    let at = next
    while (at < wanted.length && wanted[at]!.end <= start) at++
    next = at
    return at < wanted.length && wanted[at]!.start <= start
  })
  if (wanted.length > 0) scanXml(xml, { elements: {}, others: handler }, style)
  return new Map(all.map((element) => [element.start, element]))
}

export const rawOf = (xml: string, { start, end }: Elem) => xml.slice(start, end)

const NAME = /[^\s<>/]+/y

/** The name as the file writes it */
function rawName(xml: string, { start }: Elem): string {
  NAME.lastIndex = start + 1
  return NAME.exec(xml)![0]
}

/** The prefix, colon included, that the file gives this element: for new ones of its kind */
export function prefixOf(xml: string, element: Elem): string {
  const raw = rawName(xml, element)
  return raw.slice(0, raw.indexOf(':') + 1)
}

const localName = (name: string) => name.slice(name.indexOf(':') + 1)

function attributes(xml: string, element: Elem): [name: string, value: string][] {
  const from = element.start + 1 + rawName(xml, element).length
  return attributesOf(xml, from, element.opened - (xml[element.opened - 2] === '/' ? 2 : 1))
}

/** An attribute by its name without prefix, decoded */
export function attr(xml: string, element: Elem, name: string): string | undefined {
  const found = attributes(xml, element).find(([raw]) => localName(raw) === name)
  return found && readChars(found[1])
}

export const numberAttr = (xml: string, element: Elem | undefined, name: string, none: number) => {
  const value = Number(element ? (attr(xml, element, name) ?? none) : none)
  return Number.isInteger(value) ? value : none
}

/**
 * The start tag again, never closed in itself. `value` gives what an attribute (its whole
 * name) is to hold, as it is written; null leaves it out.
 */
export function openTag(
  xml: string,
  element: Elem,
  value: (name: string, was: string) => string | null = (_name, was) => was,
): string {
  const kept = attributes(xml, element).flatMap(([name, was]) => {
    const now = value(name, was)
    if (now === null) return []
    const quote = now.includes('"') ? "'" : '"'
    return [` ${name}=${quote}${now}${quote}`]
  })
  return `<${rawName(xml, element)}${kept.join('')}>`
}

export const closeTag = (xml: string, element: Elem) => `</${rawName(xml, element)}>`

/** A start tag as `openTag` gives it, closed in itself when the element is written so */
const asWritten = ({ opened, end }: Elem, tag: string) =>
  opened === end ? `${tag.slice(0, -1)}/>` : tag

/** Start tag with other values for the attributes named here (without prefix) */
export const openTagWith = (
  xml: string,
  element: Elem,
  values: Readonly<Record<string, string | null>>,
) =>
  openTag(xml, element, (name, was) => {
    const local = localName(name)
    return Object.hasOwn(values, local) ? values[local]! : was
  })

/** The start tag to put in place of the one that is there, with other values */
export const tagInPlace = (
  xml: string,
  element: Elem,
  values: Readonly<Record<string, string | null>>,
) => asWritten(element, openTagWith(xml, element, values))

/** As `tagInPlace`, with the attributes added that the element does not have */
export function tagWithAll(
  xml: string,
  element: Elem,
  values: Readonly<Record<string, string>>,
): string {
  const news = Object.entries(values).filter(([name]) => attr(xml, element, name) === undefined)
  const more = news.map(([name, value]) => ` ${name}="${value}"`).join('')
  return asWritten(element, `${openTagWith(xml, element, values).slice(0, -1)}${more}>`)
}

export const childOf = (element: Elem | undefined, name: string): Elem | undefined =>
  element?.children.find((child) => child.name === name)

/** The elements inside, without going into those that `stops` names */
export function* inside(element: Elem, stops?: ReadonlySet<string>): Generator<Elem> {
  for (const child of element.children) {
    yield child
    if (!stops?.has(child.name)) yield* inside(child, stops)
  }
}

/** The first element of this name inside, not counting what is in a `stop` */
export function firstInside(element: Elem, name: string, stop: string): Elem | undefined {
  for (const child of element.children) {
    if (child.name === name) return child
    const found = child.name === stop ? undefined : firstInside(child, name, stop)
    if (found) return found
  }
  return undefined
}

/** The element as it is written, without those of its children that `drops` */
export function rawWithout(xml: string, element: Elem, drops: (child: Elem) => boolean): string {
  let out = ''
  let at = element.start
  for (const child of element.children) {
    if (!drops(child)) continue
    out += xml.slice(at, child.start)
    at = child.end
  }
  return out + xml.slice(at, element.end)
}

/** Characters as XML text */
export const escaped = (text: string) => writeChars('', [{ from: 0, to: 0, text }])

/** The nearest element around this one with one of these names */
export function around(element: Elem, names: ReadonlySet<string>): Elem | null {
  let { parent } = element
  while (parent && !names.has(parent.name)) parent = parent.parent
  return parent
}

/** What stands between the tags of an element, for telling two of them apart */
export const textInside = (xml: string, { opened, closes }: Elem) =>
  xml.slice(opened, closes).replace(/<[^>]*>/g, '')

export const isInside = (element: Elem, other: Elem) =>
  element.start >= other.start && element.end <= other.end
