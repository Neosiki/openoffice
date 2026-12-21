// Types of the handwriting bar and of the ink tool modules (spec S3, docs/plans/mobile-pdf-ink.md
// "approved layout"). The bar itself lives in the edit frame (edit/usePdfEditChrome.tsx); the
// tools that write on pages are modules under ./tools, hosted by the draw feature. A later task
// fills only its own module file (tools/*.tsx); the bar, the tool list and this contract stay.
import type { ReactNode } from 'react'
import type { EditorQuickActionItem } from '../../../../shell/EditorShell'
import type { PenInputRouter, PenPrefs } from '../../../shared/penInput'
import type { PdfFeatureContext, PdfFeaturePage, PdfToolId } from '../../edit/types'
import type { DrawToolChoice, Rgb } from '../draw/drawGeometry'

/** The two pens (spec S5): the fountain pen follows pressure, the ballpoint keeps one width. */
export type InkPenKind = 'fountain' | 'ballpoint'

/** One pen slot of the bar: a pen kind, a color and a width (PDF points). */
export interface InkPreset {
  readonly kind: InkPenKind
  readonly color: Rgb
  readonly width: number
}

/** The shapes of the pen menu (PC `DrawTool` names). */
export type InkShape = 'rect' | 'ellipse' | 'line' | 'arrow'

/** Tremor smoothing strength (spec S5); the ink engine's `InkSmoother` takes the same names. */
export type InkSmoothing = 'low' | 'medium' | 'high'

/** The pen menu switches kept on this device (spec S3; the finger switches live in penInput). */
export interface InkSettings {
  /** "Shape snap": a stroke held still at its end becomes a clean shape. */
  readonly shapeSnap: boolean
  /** "Hand highlighter always straight". */
  readonly handHighlighterStraight: boolean
  readonly smoothing: InkSmoothing
}

/** Bar tools that write on the pages; the last one used is remembered for writing from view mode. */
export type InkToolId = Extract<
  PdfToolId,
  'pen' | 'handHighlighter' | 'highlighter' | 'eraser' | 'lasso'
>

/**
 * What every feature sees of the handwriting state (`PdfFeatureContext.ink`). The bar changes it;
 * features read it and may call the two setters.
 */
export interface PdfInkState {
  /** The pen slots, in bar order. */
  readonly presets: readonly InkPreset[]
  /** The chosen slot (what [Pen] writes with). */
  readonly presetIndex: number
  readonly preset: InkPreset
  /** A shape picked in the pen menu: the pen draws it (once) instead of a stroke. */
  readonly shape: InkShape | null
  readonly settings: InkSettings
  /** The pen/finger state (pen seen, "draw with finger too"). */
  readonly penPrefs: PenPrefs
  /** "Undo with finger taps" (penInput `FINGER_TAP_PREFS_KEY`). */
  readonly fingerTapUndo: boolean
  /** The last writing tool used on this device. */
  readonly lastTool: InkToolId
  /** [Zoom writing] was opened from the pen menu and is still open. */
  readonly zoomWriting: boolean
  /** One pen/finger state machine for every page layer of this document. */
  readonly router: PenInputRouter
  setShape(shape: InkShape | null): void
  setZoomWriting(open: boolean): void
}

/** What the current draw layer (features/draw/DrawPageLayer.tsx) does for a module that still uses it. */
export interface InkLegacyDraw {
  readonly tool: DrawToolChoice
  readonly color: Rgb
  readonly width: number
}

/** What one ink tool module adds. Every field is optional. */
export interface InkToolChrome {
  /** Drawn inside each page box, after the draw layer. */
  readonly renderPageOverlay?: (page: PdfFeaturePage) => ReactNode
  /** Drawn in the stage (sheets, a zoom writing panel). */
  readonly stageExtras?: ReactNode
  /** The window its bar tool opens when pressed again (only while that tool is on). */
  readonly toolPanel?: ReactNode
  /** Extra [⋯] rows. */
  readonly moreItems?: readonly EditorQuickActionItem[]
  readonly blocksTextSelection?: boolean
  /** Its own bar takes the bottom bar's place on a phone (the zoom writing strip). */
  readonly hideDefaultEditToolbar?: boolean
  /** Its bar tool was turned on or off (only for a module whose `tool` is answered by the draw feature). */
  readonly onToolPress?: (active: boolean) => void
  /**
   * The tool is still served by the existing draw layer (strokes and shapes through the PC
   * `addDrawing` op, the eraser on unsaved drawings). A module that draws by itself leaves it out.
   */
  readonly legacyDraw?: InkLegacyDraw
}

/** Ids of the tool module files under ./tools. */
export type InkModuleId =
  | 'penWriting'
  | 'handHighlighter'
  | 'eraser'
  | 'lasso'
  | 'zoomWriting'
  | 'pageTools'
  | 'textBoxLink'

/** One tool module. `useTool` is a React hook called on every render, always in the same order. */
export interface InkToolModule {
  readonly id: InkModuleId
  /** The bar tool this module answers, or null (zoom writing, page tools). */
  readonly tool: PdfToolId | null
  readonly useTool: (ctx: PdfFeatureContext) => InkToolChrome
}
