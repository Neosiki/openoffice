import { useCallback, useMemo, useState } from 'react'

import type { FontFamilyInfoMap } from './font-list'
import { familyOfFont, fontRows, type FontRow } from './font-weights'

export interface FontRowList {
  /** the rows of some of the families, as a section of the list shows them */
  rowsOf(families: readonly string[], query?: string): FontRow[]
  /** lists the weights of a family, or puts them away */
  toggle(family: string): void
  /** lists them, as when typing or the arrow keys reach one */
  show(family: string): void
}

/**
 * Which families of a font list have their weights showing. The family of the weight in use is
 * opened, so the list shows where the text stands; closing it by hand is kept.
 */
export function useFontRows(
  families: readonly string[],
  info: FontFamilyInfoMap | undefined,
  { current, korean = false }: { current?: string | null | undefined; korean?: boolean },
): FontRowList {
  const [byHand, setByHand] = useState<ReadonlyMap<string, boolean>>(new Map())
  const inUse = familyOfFont(current, families, info)
  const opened = useMemo(() => {
    const open = new Set(inUse === undefined ? [] : [inUse])
    for (const [family, on] of byHand) {
      if (on) open.add(family)
      else open.delete(family)
    }
    return open
  }, [byHand, inUse])
  const set = useCallback((family: string, on: boolean) => {
    setByHand((prev) => (prev.get(family) === on ? prev : new Map(prev).set(family, on)))
  }, [])
  return {
    rowsOf: (some, query = '') => fontRows(some, info, { opened, query, korean }),
    toggle: (family) => set(family, !opened.has(family)),
    show: (family) => set(family, true),
  }
}
