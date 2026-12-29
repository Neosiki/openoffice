// Joins what the hooks of the PDF Workspace add to it (edit mode, scanned text, bookmarks,
// reading aloud, …) into the one chrome it draws.
import { createElement, Fragment, type ReactNode } from 'react'
import type { PdfWorkspaceChrome } from '../view'

type HiddenAnnots = NonNullable<PdfWorkspaceChrome['hiddenAnnotIds']>

const unions = new WeakMap<HiddenAnnots, WeakMap<HiddenAnnots, HiddenAnnots>>()

/** The same map for the same two: the page previews are drawn again when it changes. */
export function bothHidden(a: HiddenAnnots, b: HiddenAnnots): HiddenAnnots {
  let withA = unions.get(a)
  if (!withA) unions.set(a, (withA = new WeakMap()))
  let both = withA.get(b)
  if (!both) {
    const all = new Map(a)
    for (const [page, ids] of b) all.set(page, [...new Set([...(all.get(page) ?? []), ...ids])])
    withA.set(b, (both = all))
  }
  return both
}

const isThere = (node: ReactNode) => node !== undefined && node !== null && node !== false

/**
 * Lists (`quickActions`, `moreItems`, `viewTools`) follow one another in the order given, what is
 * drawn over the pages is drawn together, `hiddenAnnotIds` are added up. There is one of everything
 * else: the first part that has it wins (`textSelection` field by field).
 */
export function joinPdfChrome(
  base: PdfWorkspaceChrome,
  ...parts: readonly PdfWorkspaceChrome[]
): PdfWorkspaceChrome {
  const all = [base, ...parts]
  const having = <K extends keyof PdfWorkspaceChrome>(key: K) =>
    all.flatMap((part) => {
      const value = part[key]
      return value === undefined ? [] : [value as NonNullable<PdfWorkspaceChrome[K]>]
    })

  const joined: Record<string, unknown> = {}
  for (const part of all)
    for (const [key, value] of Object.entries(part)) if (value !== undefined) joined[key] ??= value

  const list = (key: 'quickActions' | 'moreItems' | 'viewTools') => {
    const lists = having(key)
    return lists.length > 1 ? lists.flat() : lists[0]
  }
  const extras = having('stageExtras').filter(isThere)
  const overlays = having('renderPageOverlay')
  const hidden = having('hiddenAnnotIds')
  const selections = having('textSelection')
  return {
    ...(joined as PdfWorkspaceChrome),
    quickActions: list('quickActions'),
    moreItems: list('moreItems'),
    viewTools: list('viewTools'),
    notice: having('notice').find(isThere),
    bottomBar: having('bottomBar').find(isThere),
    // one that wants the shell's edit toolbar away is enough
    showDefaultEditToolbar: having('showDefaultEditToolbar').every(Boolean)
      ? having('showDefaultEditToolbar')[0]
      : false,
    hideFastScrollbar: having('hideFastScrollbar').some(Boolean) || undefined,
    stageExtras: extras.length > 1 ? createElement(Fragment, null, ...extras) : extras[0],
    renderPageOverlay:
      overlays.length > 1
        ? (page) =>
            createElement(
              Fragment,
              null,
              ...overlays.map((draw, i) => createElement(Fragment, { key: i }, draw(page))),
            )
        : overlays[0],
    hiddenAnnotIds: hidden.length > 0 ? hidden.reduce(bothHidden) : undefined,
    textSelection:
      selections.length > 1
        ? Object.assign(
            {},
            ...[...selections]
              .reverse()
              .map((s) => Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined))),
          )
        : selections[0],
  }
}
