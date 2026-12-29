/**
 * No-AI live style Tweaks engine for Whiteboard (T14).
 * Applies background tone, neutral palette, text scale, corner radius, and
 * stroke width across the board via `WhiteboardSession.commitDocument` as a
 * single undoable step. Zero AI calls, zero external CDNs.
 */
import type { BoardDocument, BoardObject, PageBackground } from '@genoffice/whiteboard-engine'
import type { WhiteboardSession } from '../document/session'

export type WhiteboardBgTone = 'white' | 'paper' | 'dot-grid' | 'square-grid'
export type WhiteboardPaletteId =
  'default' | 'editorial' | 'navy' | 'forest' | 'slate' | 'warm-sand'
export type WhiteboardRadius = 'sharp' | 'normal' | 'rounded'

export interface WhiteboardTweaksPalette {
  readonly id: WhiteboardPaletteId
  readonly fill: string
  readonly stroke: string
  readonly text: string
}

export const WHITEBOARD_TWEAKS_PALETTES: readonly WhiteboardTweaksPalette[] = [
  { id: 'default', fill: '#FFFFFF', stroke: '#1E293B', text: '#0F172A' },
  { id: 'editorial', fill: '#FAF7F0', stroke: '#7C2D12', text: '#1F1D1A' },
  { id: 'navy', fill: '#F1F5F9', stroke: '#1E3A5F', text: '#0F172A' },
  { id: 'forest', fill: '#F1F6F2', stroke: '#1F6F4A', text: '#14261C' },
  { id: 'slate', fill: '#F4F4F5', stroke: '#3F3F46', text: '#18181B' },
  { id: 'warm-sand', fill: '#F6EFE4', stroke: '#92400E', text: '#292118' },
]

export interface WhiteboardTweaksState {
  background: WhiteboardBgTone
  palette: WhiteboardPaletteId
  /** 85..125 percent */
  fontScalePct: number
  radius: WhiteboardRadius
  /** 1..4 px */
  strokeWidth: number
}

export const DEFAULT_WHITEBOARD_TWEAKS: WhiteboardTweaksState = {
  background: 'white',
  palette: 'default',
  fontScalePct: 100,
  radius: 'normal',
  strokeWidth: 2,
}

function backgroundForTone(tone: WhiteboardBgTone): PageBackground {
  switch (tone) {
    case 'paper':
      return { kind: 'solid', color: '#FAF8F3' }
    case 'dot-grid':
      return { kind: 'grid', color: '#FFFFFF', pattern: 'dot' }
    case 'square-grid':
      return { kind: 'grid', color: '#FFFFFF', pattern: 'line' }
    default:
      return { kind: 'solid', color: '#FFFFFF' }
  }
}

function cornerRadiusFor(radius: WhiteboardRadius): number {
  switch (radius) {
    case 'sharp':
      return 0
    case 'rounded':
      return 16
    default:
      return 8
  }
}

function scaleFont(value: unknown, scale: number, fontScalePct: number): number | undefined {
  if (typeof value !== 'number' || fontScalePct === 100) return undefined
  return Math.max(10, Math.round(value * scale))
}

function paintFill(value: unknown, fill: string): string | undefined {
  if (typeof value !== 'string' || value === 'transparent' || value === 'none') return undefined
  return fill
}

function applyObjectTweaks(
  obj: BoardObject,
  pal: WhiteboardTweaksPalette,
  state: WhiteboardTweaksState,
  scale: number,
  strokeWidth: number,
  cornerRadius: number,
): void {
  const props = obj.props
  if (!props || typeof props !== 'object') return
  const fill = paintFill(props.fill, pal.fill)
  if (fill !== undefined) props.fill = fill
  if (typeof props.stroke === 'string') props.stroke = pal.stroke
  if (typeof props.color === 'string') {
    props.color = obj.kind === 'sticky' ? pal.fill : pal.stroke
  }
  if (typeof props.textColor === 'string') props.textColor = pal.text
  if (obj.kind === 'text' && typeof props.color === 'string') props.color = pal.text
  if (typeof props.strokeWidth === 'number') props.strokeWidth = strokeWidth
  if (typeof props.width === 'number' && obj.kind === 'stroke') props.width = strokeWidth
  if (typeof props.cornerRadius === 'number') props.cornerRadius = cornerRadius
  if (
    obj.kind === 'shape' &&
    (props.shape === 'rectangle' || props.shape === 'rounded_rectangle')
  ) {
    if (state.radius === 'sharp') props.shape = 'rectangle'
    if (state.radius === 'rounded') props.shape = 'rounded_rectangle'
  }
  const nextFont = scaleFont(props.fontSize, scale, state.fontScalePct)
  if (nextFont !== undefined) props.fontSize = nextFont
}

export function applyWhiteboardTweaksToDocument(
  doc: BoardDocument,
  state: WhiteboardTweaksState,
): BoardDocument {
  const next = structuredClone(doc)
  const pal =
    WHITEBOARD_TWEAKS_PALETTES.find((p) => p.id === state.palette) ?? WHITEBOARD_TWEAKS_PALETTES[0]!
  const bg = backgroundForTone(state.background)
  const scale = Math.min(125, Math.max(85, state.fontScalePct)) / 100
  const cornerRadius = cornerRadiusFor(state.radius)
  const strokeWidth = Math.min(4, Math.max(1, Math.round(state.strokeWidth)))

  for (const page of next.pages) {
    // Preserve imported PDF image backgrounds
    if (page.background.kind === 'image') continue
    page.background = bg
    if (bg.kind === 'grid') delete page.gridHidden
  }

  for (const obj of next.objects) {
    applyObjectTweaks(obj, pal, state, scale, strokeWidth, cornerRadius)
  }

  return next
}

export function commitWhiteboardTweaks(
  session: WhiteboardSession,
  baselineDoc: BoardDocument,
  state: WhiteboardTweaksState,
): void {
  const tweaked = applyWhiteboardTweaksToDocument(baselineDoc, state)
  session.commitDocument(tweaked)
}

export function resetWhiteboardTweaks(
  session: WhiteboardSession,
  baselineDoc: BoardDocument,
): void {
  session.commitDocument(structuredClone(baselineDoc))
}
