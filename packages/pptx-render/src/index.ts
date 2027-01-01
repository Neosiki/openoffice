/**
 * @genoffice/pptx-render — high-fidelity pptx render layer (Phase 2).
 *
 * Layering (approach A: data-driven + thin adapters):
 *   coords      2.1 EMU→px coordinate system + viewport
 *   fill        2.2 fill/stroke resolution
 *   metrics     2.3 font metrics (opentype.js exact / heuristic fallback)
 *   text-layout 2.3 text layout (wrapping/line spacing/autofit/vertical alignment)
 *   build-slide aggregation: Slide → RenderTree (fidelity is locked at this layer; unit-testable without canvas)
 *
 * The Konva adapter (drawing the RenderTree) is added when apps/slides gets a frontend; not in this package.
 */
export * from './coords'
export * from './render-tree'
export * from './fill'
export * from './metrics'
export { verticalReader } from './vertical-forms'
export { boldStep, thickensPlain, type BoldStep } from './bold-step'
export { hangulSpace } from './hangul-space'
export { sfntTables, tagOf } from './sfnt'
export { standInFaces, panoseSans } from './stand-in'
export { warpSketch } from './text-art'
export * from './text-layout'
export { layoutEquation, equationFontFamily, type EquationBox } from './equation'
export * from './text-decoration'
export { sourcePieces, statedPt, type SourcePiece } from './source-text'
export * from './build-slide'
export { refitText, type RefitContext, type TextRefit } from './refit'
export { fittedColumnWidth } from './table-fit'
export * from './build-chart'
export * from './preset-geometry'
export { drawLine } from './line-ends'
export * from './scene3d'
export * from './picture-3d'
export * from './table-lines'
export * from './cell-bevel'
export * from './merge-shapes'
export * from './date-field'
export { patternGrid } from './pattern-fills'
export type { PlaneMatrix } from './pattern-anchor'
export { imageDpiFromBytes, imageSizeFromBytes, type ImageDpi, type ImageSize } from './image-dpi'
