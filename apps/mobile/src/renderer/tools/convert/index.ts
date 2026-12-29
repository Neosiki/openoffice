/**
 * "Change to another format" for the screens: the choices and what comes back.
 * The work is `PdfToolsEngine.convert` (../engine), which runs office.ts and
 * pictures.ts in the tools worker; no screen imports those two.
 */
export { DEFAULT_PICTURE_DPI, JPG_QUALITY, PICTURE_DPIS } from './choices'
export type {
  ConvertedPage,
  ConvertFailure,
  ConvertFormat,
  ConvertOptions,
  ConvertOutcome,
} from '../engine/types'
