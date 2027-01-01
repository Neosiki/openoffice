/**
 * Infographic kinds, request checks, document alignment, the
 * in-figure phrases and figure math shared by the editors.
 *
 * This entry runs unchanged in a browser renderer: it imports only files of
 * its own folder, no Node module, document engine or UI package
 * (tests/infographics-catalog.test.ts walks the imports).
 */
export {
  findInfographicKind,
  INFOGRAPHIC_CATALOG,
  INFOGRAPHIC_GUIDE,
  INFOGRAPHIC_KINDS,
  INFOGRAPHIC_LIMITS,
  INFOGRAPHIC_SOURCE,
  isInfographicKind,
  type InfographicKind,
  type InfographicKindSpec,
  type InfographicValuePolicy,
} from './catalog'
export {
  formatInfographicProblems,
  isPercentUnit,
  parseInfographicRequest,
  splitCompareText,
  type InfographicParseResult,
  type InfographicProblem,
  type InfographicRequest,
  type InfographicRow,
} from './request'
export {
  verifyInfographicRequest,
  type InfographicSourceText,
  type InfographicVerification,
  type VerifyInfographicOptions,
} from './verify'
export {
  alignEvidencePieces,
  alignSequences,
  INFOGRAPHIC_ALIGN_LIMITS,
  survivingEvidence,
  WITHHELD_MARK,
  type EvidencePieceAlignment,
  type InfographicAlignLimits,
} from './align'
export {
  hasInfographicSampleNotice,
  INFOGRAPHIC_PHRASE_LANGS,
  INFOGRAPHIC_PHRASES,
  infographicPhraseForm,
  type InfographicPhraseLang,
  type InfographicPhrases,
} from './phrases'
export {
  decimalsOf,
  progressToTarget,
  roundHalfAway,
  sharesOfTotal,
  type ShareBreakdown,
  type SharePart,
  type TargetProgress,
} from './math'
