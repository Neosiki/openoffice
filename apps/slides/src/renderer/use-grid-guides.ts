/** Grid and guides: what the file keeps goes to the deck, the rest stays with the app as in PowerPoint. */
import { useCallback, useRef, useState } from 'react'
import type { DeckViewSettings, SetViewSettingsOp, ViewGuide } from '../shared/ipc'
import { newGuidePosition } from './snap-grid'

/** PowerPoint opens a deck that lists no guides with one through each center */
const CENTER_GUIDES: ViewGuide[] = [
  { axis: 'v', pos: 0.5 },
  { axis: 'h', pos: 0.5 },
]
/** a twelfth of an inch, on a slide 13.33 inches wide */
const DEFAULT_SPACING_EMU = 76200
const DEFAULT_SPACING = DEFAULT_SPACING_EMU / 12192000

const APP_KEY = 'ai-slides-grid-prefs'
const NEW_DECK_KEY = 'ai-slides-grid-default'

function load(key: string): Record<string, unknown> {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? '{}') ?? {}) as Record<string, unknown>
  } catch {
    return {}
  }
}

function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // a full store loses the choice, nothing of the document
  }
}

interface AppPrefs {
  showGrid: boolean
  showGuides: boolean
  smartGuides: boolean
}

const loadPrefs = (): AppPrefs => {
  const raw = load(APP_KEY)
  return {
    showGrid: raw.showGrid === true,
    showGuides: raw.showGuides === true,
    smartGuides: raw.smartGuides !== false,
  }
}

export interface NewDeckGrid {
  snapToGrid: boolean
  gridSpacingEmu: number
}

/** Set as Default: the snap and the spacing new blank decks start with; null keeps the template's. */
export function defaultNewGrid(): NewDeckGrid | null {
  const { snapToGrid, gridSpacingEmu } = load(NEW_DECK_KEY)
  return typeof snapToGrid === 'boolean' && typeof gridSpacingEmu === 'number' && gridSpacingEmu > 0
    ? { snapToGrid, gridSpacingEmu }
    : null
}

export const saveDefaultNewGrid = (grid: NewDeckGrid): void => save(NEW_DECK_KEY, grid)

/** Guides were kept by the app for each path before they went to the file */
function guidesOnce(path: string | null): ViewGuide[] | null {
  if (!path) return null
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(`ai-slides-guides:${path}`) ?? 'null')
    return Array.isArray(raw) ? (raw as ViewGuide[]) : null
  } catch {
    return null
  }
}

export type GridOptions = AppPrefs & NewDeckGrid

export interface GridGuides extends GridOptions {
  /** the grid spacing as a fraction of the slide's width */
  gridSpacing: number
  guides: ViewGuide[]
  /** reads the settings of the open deck */
  reload: (path: string | null) => void
  /** a guide on its way: shown, not written yet */
  previewGuides: (guides: ViewGuide[]) => void
  commitGuides: (guides: ViewGuide[]) => void
  /** at `pos`, where it was dropped, or `step` past the last one */
  addGuide: (axis: 'v' | 'h', at: { pos: number } | { step: number }) => void
  set: (patch: Partial<GridOptions>) => void
}

export function useGridGuides(onChanged: () => void): GridGuides {
  const [prefs, setPrefs] = useState<AppPrefs>(loadPrefs)
  const [view, setView] = useState<Omit<DeckViewSettings, 'guides'>>({
    showGuides: null,
    snapToGrid: false,
    gridSpacing: DEFAULT_SPACING,
    gridSpacingEmu: DEFAULT_SPACING_EMU,
  })
  const [guides, setGuides] = useState<ViewGuide[]>(CENTER_GUIDES)
  const loading = useRef(0)
  const changed = useRef(onChanged)
  changed.current = onChanged

  const reload = useCallback((path: string | null) => {
    const turn = ++loading.current
    void window.slidesApi.getViewSettings().then((now) => {
      if (loading.current !== turn || !now) return
      const { guides: listed, ...rest } = now
      setView(rest)
      setGuides(listed ?? guidesOnce(path) ?? CENTER_GUIDES)
    })
  }, [])

  const write = (op: SetViewSettingsOp) =>
    void window.slidesApi.setViewSettings(op).then((did) => did && changed.current())

  const commitGuides = (next: ViewGuide[]) => {
    setGuides(next)
    write({ guides: next })
  }

  const set = (patch: Partial<GridOptions>) => {
    const { snapToGrid, gridSpacingEmu, ...app } = patch
    if (Object.keys(app).length) {
      const next = { ...prefs, ...app }
      setPrefs(next)
      save(APP_KEY, next)
    }
    const perEmu = view.gridSpacing / view.gridSpacingEmu
    setView((v) => ({
      // a file that carries the flag opens the way it says, and from then on the choice is the app's
      showGuides: app.showGuides === undefined ? v.showGuides : null,
      snapToGrid: snapToGrid ?? v.snapToGrid,
      gridSpacing: (gridSpacingEmu ?? v.gridSpacingEmu) * perEmu,
      gridSpacingEmu: gridSpacingEmu ?? v.gridSpacingEmu,
    }))
    if (snapToGrid !== undefined || gridSpacingEmu !== undefined)
      write({
        ...(snapToGrid !== undefined ? { snapToGrid } : {}),
        ...(gridSpacingEmu !== undefined ? { gridSpacingEmu } : {}),
      })
  }

  return {
    ...prefs,
    ...view,
    showGuides: view.showGuides ?? prefs.showGuides,
    guides,
    reload,
    previewGuides: setGuides,
    commitGuides,
    addGuide: (axis, at) => {
      set({ showGuides: true })
      const pos = 'pos' in at ? at.pos : newGuidePosition(guides, axis, at.step)
      commitGuides([...guides, { axis, pos }])
    },
    set,
  }
}
