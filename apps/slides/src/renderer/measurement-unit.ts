/**
 * The unit lengths are typed and shown in: inches in an English window and centimetres in any other,
 * as the ruler has it.
 */
import { MEASUREMENT_UNITS, type MeasurementUnit } from '@genoffice/ui/measurement'
import { useI18n, type TFunc } from './i18n/locale'

export function useMeasurementUnit(): 'in' | 'cm' {
  return useI18n().lang === 'en' ? 'in' : 'cm'
}

/** short unit labels shown after a length (pt is the Format pane's point label) */
const UNIT_ABBR_KEYS = {
  in: 'paneSizeIn',
  cm: 'paneSizeCm',
  mm: 'paneSizeMm',
  pt: 'paneFormatPt',
  pi: 'paneSizePi',
} as const satisfies Record<MeasurementUnit, string>

/** localized unit labels, for formatLength's suffix and parseLength's local suffixes */
export function unitSuffixes(t: TFunc): Record<MeasurementUnit, string> {
  return Object.fromEntries(MEASUREMENT_UNITS.map((u) => [u, t(UNIT_ABBR_KEYS[u])])) as Record<
    MeasurementUnit,
    string
  >
}
