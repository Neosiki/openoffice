/**
 * Arrowheads as PowerPoint offers them: the pairs of its Arrows gallery, and the type and the size
 * of each end. The previews are drawn as the slide draws them.
 */
import type { ArrowEnd } from '@genoffice/pptx-engine'
import { drawLine } from '@genoffice/pptx-render'
import { Dropdown } from '@genoffice/ui'
import { useI18n, type StringKey } from '../i18n/locale'

export interface LineEnds {
  headEnd?: ArrowEnd
  tailEnd?: ArrowEnd
}

type HeadType = ArrowEnd['type']
type HeadSize = NonNullable<ArrowEnd['w']>

const TYPES: ReadonlyArray<readonly [HeadType, StringKey]> = [
  ['none', 'paneArrowNone'],
  ['triangle', 'paneArrowPlain'],
  ['arrow', 'paneArrowOpen'],
  ['stealth', 'paneArrowStealth'],
  ['diamond', 'ribbonShapeDiamond'],
  ['oval', 'ribbonShapeEllipse'],
]

/** What the line has where it starts and where it ends, in the order of the gallery */
const STYLES: ReadonlyArray<readonly [HeadType, HeadType]> = [
  ['none', 'none'],
  ['none', 'arrow'],
  ['arrow', 'none'],
  ['arrow', 'arrow'],
  ['none', 'triangle'],
  ['triangle', 'none'],
  ['triangle', 'triangle'],
  ['diamond', 'triangle'],
  ['oval', 'triangle'],
  ['diamond', 'diamond'],
  ['oval', 'oval'],
]

/** Width and length, narrow and short ones first */
const SIZES = (['sm', 'med', 'lg'] as const).flatMap((w) =>
  (['sm', 'med', 'lg'] as const).map((len) => ({ w, len })),
)

function LinePreview(ends: LineEnds) {
  const { path, heads } = drawLine('M 8 8 L 64 8', { widthPx: 1.5, ...ends }, 0.9)
  return (
    <svg viewBox="0 0 72 16" className="fp-line-preview" aria-hidden="true">
      <path d={path} stroke="currentColor" strokeWidth="1.5" />
      <path d={heads} fill="currentColor" />
    </svg>
  )
}

/** The gallery: a pick sets both ends, at the middle size. */
export function ArrowStyles({
  ends,
  onPick,
}: {
  ends: LineEnds
  onPick: (ends: LineEnds) => void
}) {
  const { t } = useI18n()
  const name = (type: HeadType) => t(TYPES.find(([known]) => known === type)![1])
  return (
    <div className="rb-arrow-grid" role="group" aria-label={t('paneArrows')}>
      {STYLES.map(([head, tail]) => {
        const picked = { headEnd: { type: head }, tailEnd: { type: tail } }
        const on =
          (ends.headEnd?.type ?? 'none') === head && (ends.tailEnd?.type ?? 'none') === tail
        return (
          <button
            key={`${head} ${tail}`}
            className={on ? 'active' : ''}
            aria-pressed={on}
            aria-label={`${name(head)} – ${name(tail)}`}
            onClick={() => onPick(picked)}
          >
            <LinePreview {...picked} />
          </button>
        )
      })}
    </div>
  )
}

/** The four rows of the format pane. */
export function ArrowRows({ ends, onPick }: { ends: LineEnds; onPick: (ends: LineEnds) => void }) {
  const { t } = useI18n()
  const rows = (at: keyof LineEnds, typeLabel: string, sizeLabel: string) => {
    const { type = 'none', w = 'med', len = 'med' } = ends[at] ?? {}
    const put = (next: Partial<ArrowEnd>) => onPick({ [at]: { type, w, len, ...next } })
    // the sizes of an arrow that is not there yet are shown on a plain one
    const shown = type === 'none' ? 'triangle' : type
    return (
      <>
        <div className="fp-prow">
          <span>{typeLabel}</span>
          <Dropdown
            value={type}
            ariaLabel={typeLabel}
            options={TYPES.map(([value, label]) => ({
              value,
              label: t(label),
              render: <LinePreview {...{ [at]: { type: value } }} />,
            }))}
            onPick={(value) => put({ type: value })}
          />
        </div>
        <div className="fp-prow">
          <span>{sizeLabel}</span>
          <Dropdown
            value={`${w} ${len}`}
            disabled={type === 'none'}
            ariaLabel={sizeLabel}
            options={SIZES.map((size, i) => ({
              value: `${size.w} ${size.len}`,
              label: `${sizeLabel} ${i + 1}`,
              render: <LinePreview {...{ [at]: { type: shown, ...size } }} />,
            }))}
            onPick={(value) => {
              const [w, len] = value.split(' ') as [HeadSize, HeadSize]
              put({ w, len })
            }}
          />
        </div>
      </>
    )
  }
  return (
    <>
      {rows('headEnd', t('paneArrowBeginType'), t('paneArrowBeginSize'))}
      {rows('tailEnd', t('paneArrowEndType'), t('paneArrowEndSize'))}
    </>
  )
}
