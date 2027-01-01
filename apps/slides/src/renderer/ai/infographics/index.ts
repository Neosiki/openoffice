/**
 * Slide infographics: one verified request (see `@genoffice/pipelines/infographics`)
 * laid out in a box as `apply_ops` op bodies. The kinds, request checks,
 * phrases and figure math are shared with the other editors; this folder only
 * places them on a slide.
 */
export {
  placeSlideInfographic,
  type PlaceSlideInfographicInput,
  type SlideBox,
  type SlideInfographicChart,
  type SlideInfographicDeck,
  type SlideInfographicFailure,
  type SlideInfographicGroup,
  type SlideInfographicResult,
  type VerifiedSlideInfographic,
} from './place'
export type { ChartInfographicKind, InfographicChartBody, InfographicChartStyle } from './chart'
export type {
  EmuRect,
  InfographicElementBody,
  InfographicParagraphBody,
  InfographicRunBody,
} from './model'
export { MIN_TEXT_PT } from './model'
export { infographicGroupName, type GroupInfographicKind } from './names'
export { estimateSlideTextWidth, type MeasureSlideText } from './text'
