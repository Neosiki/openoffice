/**
 * Grid and guides: what the file keeps of the View tab. PowerPoint leaves these changes out of undo,
 * so they go into the deck without a history step and are written again after one is restored.
 */
import { ipcMain } from 'electron'
import {
  guideColour,
  guideColourXml,
  guidePartKind,
  parsePartGuides,
  readViewSettings,
  setViewSettings,
  type DeckGuide,
  type ViewSettings,
} from '@genoffice/pptx-engine'
import type { DeckViewSettings, InheritedGuides, SetViewSettingsOp, ViewGuide } from '../shared/ipc'
import { markMetaDirty, sessions, type Session } from './session-state'

export type DeckViewPatch = Partial<Omit<ViewSettings, 'showGuides'>>
type Size = { cx: number; cy: number }

export const toViewGuide = (g: DeckGuide, size: Size): ViewGuide => {
  const color = guideColour(g.inner)
  return {
    axis: g.orient === 'vert' ? 'v' : 'h',
    pos: g.pos / (g.orient === 'vert' ? size.cx : size.cy),
    ...(g.inner ? { inner: g.inner } : {}),
    ...(color ? { color: `#${color}` } : {}),
    ...(g.userDrawn === false ? { userDrawn: false } : {}),
  }
}

/** A color picked for the guide takes the place of the one its XML names */
export const toDeckGuide = (g: ViewGuide, size: Size): DeckGuide => {
  const picked = /^#([0-9a-f]{6})$/i.exec(g.color ?? '')?.[1]?.toUpperCase()
  const inner = picked && picked !== guideColour(g.inner) ? guideColourXml(picked) : g.inner
  return {
    orient: g.axis === 'v' ? 'vert' : 'horz',
    pos: Math.min(1, Math.max(0, g.pos)) * (g.axis === 'v' ? size.cx : size.cy),
    ...(inner ? { inner } : {}),
    ...(g.userDrawn === false ? { userDrawn: false } : {}),
  }
}

/** The guides a slide master or a layout keeps */
export function partGuides(session: Session, partPath: string | undefined): ViewGuide[] {
  const kind = partPath ? guidePartKind(partPath) : null
  if (!partPath || !kind) return []
  return parsePartGuides(session.opened.archive.readText(partPath), kind).map((g) =>
    toViewGuide(g, session.opened.deck.size),
  )
}

export function registerViewIpc(): void {
  ipcMain.handle('slides:get-view-settings', (e): DeckViewSettings | null => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const { size } = session.opened.deck
    const now = readViewSettings(session.opened)
    return {
      showGuides: now.showGuides,
      snapToGrid: now.snapToGrid,
      gridSpacing: now.gridSpacing / size.cx,
      gridSpacingEmu: now.gridSpacing,
      guides: now.guides?.map((g) => toViewGuide(g, size)) ?? null,
    }
  })

  ipcMain.handle('slides:set-view-settings', (e, op: SetViewSettingsOp): boolean => {
    const session = sessions.get(e.sender.id)
    if (!session) return false
    const patch: DeckViewPatch = {
      ...(typeof op.snapToGrid === 'boolean' ? { snapToGrid: op.snapToGrid } : {}),
      ...(op.gridSpacingEmu ? { gridSpacing: op.gridSpacingEmu } : {}),
      ...(op.guides
        ? { guides: op.guides.map((g) => toDeckGuide(g, session.opened.deck.size)) }
        : {}),
    }
    session.deckView = { ...session.deckView, ...patch }
    if (!setViewSettings(session.opened, patch)) return false
    markMetaDirty(session)
    return true
  })

  ipcMain.handle('slides:inherited-guides', (e, slideIndex: number): InheritedGuides => {
    const session = sessions.get(e.sender.id)
    const slide = session?.opened.deck.slides[slideIndex]
    return {
      layout: session ? partGuides(session, slide?.layoutPath) : [],
      master: session ? partGuides(session, slide?.masterPath) : [],
    }
  })
}
