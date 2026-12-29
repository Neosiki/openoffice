import type {
  CheckReason,
  LeftPlace,
  ManualReason,
  PlaceArea,
  PlaceWhere,
  PreviewPlace,
} from '@genoffice/project-store/bundle-api'
import type { ProjectTabTextOf } from '../i18n/project-tab'
import type { ProjectTabKeys } from '../i18n/project-tab/types'

type AlignText = ProjectTabTextOf<'align'>
type AlignKey = ProjectTabKeys['align']

const AREAS: Record<PlaceArea, AlignKey> = {
  body: 'areaBody',
  table: 'areaTable',
  header: 'areaHeader',
  footer: 'areaFooter',
  footnote: 'areaFootnote',
  endnote: 'areaEndnote',
  textbox: 'areaTextbox',
  comment: 'areaComment',
  slide: 'areaSlide',
  notes: 'areaNotes',
  master: 'areaMaster',
  chart: 'areaChart',
  cell: 'areaCell',
  'sheet-header': 'areaSheetHeader',
  'sheet-name': 'areaSheetName',
  formula: 'areaFormula',
  field: 'areaField',
  topic: 'areaTopic',
  'topic-note': 'areaTopicNote',
  code: 'areaCode',
  'file-name': 'areaFileName',
  other: 'areaOther',
}

/** Where in its document a place is: "Table", "Slide 3, notes", "Summary C2" */
export function whereText(tx: AlignText, { area, slide, sheet, cell }: PlaceWhere): string {
  const kind = tx(AREAS[area])
  if (slide !== undefined) {
    const place = tx('slideNumber', { number: slide })
    return area === 'slide' ? place : tx('whereIn', { place, area: kind })
  }
  // the name of a sheet is itself what is looked at
  if (sheet === undefined || area === 'sheet-name') return kind
  const place = cell === undefined ? sheet : `${sheet} ${cell}`
  return area === 'cell' ? place : tx('whereIn', { place, area: kind })
}

const CHECKS: Record<CheckReason, AlignKey> = {
  'other-year-word': 'whyOtherYearWord',
  'other-year-nearby': 'whyOtherYearNearby',
  'two-digit-year': 'whyTwoDigitYear',
  'no-weekday': 'whyNoWeekday',
  'wrong-weekday': 'whyWrongWeekday',
  'unknown-weekday': 'whyUnknownWeekday',
  'day-month-order': 'whyDayMonthOrder',
  'no-meridiem': 'whyNoMeridiem',
  range: 'whyRange',
  'bare-number': 'whyBareNumber',
  inexact: 'whyInexact',
  'part-of-word': 'whyPartOfWord',
  'no-short': 'whyNoShort',
  'same-as-other': 'whySameAsOther',
  'two-items': 'whyTwoItems',
  'repeated-column': 'whyRepeatedColumn',
  'number-cell': 'whyNumberCell',
  'kept-before': 'whyKeptBefore',
}

/** Names of the shared items by their ids */
export type SharedNames = ReadonlyMap<string, string>

export const namesText = (names: SharedNames, ids: readonly string[]): string =>
  ids.map((id) => names.get(id) ?? id).join(', ')

/** Why the person has to decide about a place */
export function checkText(
  tx: AlignText,
  { reason, sharedId, others = [] }: Pick<PreviewPlace, 'reason' | 'sharedId' | 'others'>,
  names: SharedNames,
): string | null {
  if (!reason) return null
  return tx(CHECKS[reason], {
    name: namesText(names, [sharedId]),
    names: namesText(names, others),
  })
}

export const MANUAL: Record<ManualReason, AlignKey> = {
  formula: 'manualFormula',
  'sheet-name': 'manualSheetName',
  'auto-date': 'manualAutoDate',
  field: 'manualField',
  'chart-data': 'manualChartData',
  code: 'manualCode',
  encoding: 'manualEncoding',
  format: 'manualFormat',
  'file-name': 'manualFileName',
}

/** Kinds of places named in one sentence; the rest are counted */
const NAMED = 3

/** "Header (1 place), Table (2 places)": where an alignment left old content */
export function leftText(tx: AlignText, left: readonly Pick<LeftPlace, 'where'>[]): string {
  const counts = new Map<string, number>()
  for (const { where } of left) {
    const text = whereText(tx, where)
    counts.set(text, (counts.get(text) ?? 0) + 1)
  }
  const all = [...counts]
  const named = all.slice(0, NAMED).map(([where, count]) => tx('leftAt', { where, count }))
  const more = all.slice(NAMED).reduce((sum, [, count]) => sum + count, 0)
  if (more > 0) named.push(tx('leftMore', { count: more }))
  return tx('left', { list: named.join(', ') })
}
