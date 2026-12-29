/**
 * The text of an opened PDF for "text only" and for reading aloud. This module
 * and what it imports carry no engine code: that loads in the engine worker.
 */
export {
  createTextFlow,
  TextFlowStoppedError,
  type FlowEngine,
  type FlowSource,
  type TextFlow,
} from './textFlow'
export { splitSentences, type TextRange } from './sentences'
export { rangeBoxes } from './rects'
export type {
  FlowBlock,
  FlowBox,
  FlowCell,
  FlowHeading,
  FlowImage,
  FlowLine,
  FlowListItem,
  FlowMark,
  FlowPage,
  FlowParagraph,
  FlowStatus,
  FlowTable,
  FlowText,
  FlowTextBlock,
} from './types'
export { flowTexts, type NamedText } from './texts'
export { coveredSpans, uncoveredText, type CoveredSpan, type CoverStrip } from './cover'
export { hitRanges, rangesUnder, type FlowRange } from './hitRanges'
export { openDocumentFlow, type DocumentFlow } from './documentFlow'
