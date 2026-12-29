import type { MobileStringKey } from '../../i18n'
import type { ScanOutputFormat } from './scanEngine'

export interface ScanOcrSwitchState {
  readonly checked: boolean
  readonly disabled: boolean
  readonly hintKey: MobileStringKey
}

/** Shared OCR switch state and hint logic of the [Create file] screen and of the place sheet in a PDF. */
export function resolveScanOcrSwitchState(params: {
  readonly format: ScanOutputFormat
  readonly ocrEnabled: boolean
  readonly ocrAllowed: boolean
  readonly ios15LatinOnly: boolean
  readonly mlKitBypassed: boolean
  readonly insertMode?: boolean
}): ScanOcrSwitchState {
  const { format, ocrEnabled, ocrAllowed, ios15LatinOnly, mlKitBypassed, insertMode } = params
  if (insertMode) {
    const hintKey: MobileStringKey = !ocrAllowed
      ? mlKitBypassed
        ? 'scanOcrHintMlKitSkipped'
        : 'scanOcrHintJpeg'
      : ios15LatinOnly
        ? 'scanOcrHintIos15'
        : 'scanOcrHintPdf'
    return { checked: ocrAllowed && ocrEnabled, disabled: !ocrAllowed, hintKey }
  }
  const checked =
    format === 'jpeg'
      ? false
      : format === 'txt' || format === 'md'
        ? true
        : ocrAllowed && ocrEnabled
  const disabled = !ocrAllowed || format === 'jpeg' || format === 'txt' || format === 'md'
  let hintKey: MobileStringKey
  if (!ocrAllowed) {
    hintKey = mlKitBypassed ? 'scanOcrHintMlKitSkipped' : 'scanOcrHintJpeg'
  } else if (format === 'jpeg') {
    hintKey = 'scanOcrHintJpeg'
  } else if (format === 'txt' || format === 'md') {
    hintKey = ios15LatinOnly ? 'scanOcrHintIos15' : 'scanOcrHintRequired'
  } else if (ios15LatinOnly) {
    hintKey = 'scanOcrHintIos15'
  } else {
    hintKey = 'scanOcrHintPdf'
  }
  return { checked, disabled, hintKey }
}
