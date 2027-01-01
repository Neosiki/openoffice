/**
 * The patterns PowerPoint offers for a fill, in its order, and the two colors of the one there
 * is. A pick names only what it changes: the colors of a pattern stay, down to the theme color
 * they follow, while another pattern is tried.
 */
import type { CSSProperties } from 'react'
import { PATTERN_PRESETS } from '@genoffice/pptx-engine/pattern-presets'
import { patternGrid } from '@genoffice/pptx-render'
import type { PatternFillSpec } from '../../shared/ipc'
import { useI18n, type StringKey } from '../i18n/locale'
import { ColorWell } from './ColorWell'

/** The name of a kind, and the patterns of that kind, which are told apart by a number */
const KINDS: ReadonlyArray<readonly [StringKey, ...string[]]> = [
  ['panePatDown', 'ltDnDiag', 'dkDnDiag', 'wdDnDiag'],
  ['panePatUp', 'ltUpDiag', 'dkUpDiag', 'wdUpDiag'],
  ['panePatVert', 'ltVert', 'narVert', 'dkVert'],
  ['panePatHorz', 'ltHorz', 'narHorz', 'dkHorz'],
  ['panePatDash', 'dashDnDiag', 'dashUpDiag', 'dashHorz', 'dashVert'],
  ['panePatConfetti', 'smConfetti', 'lgConfetti'],
  ['panePatZigzag', 'zigZag'],
  ['panePatWave', 'wave'],
  ['panePatBrick', 'diagBrick', 'horzBrick'],
  ['panePatWeave', 'weave'],
  ['panePatPlaid', 'plaid'],
  ['panePatDivot', 'divot'],
  ['panePatDotted', 'dotGrid', 'dotDmnd'],
  ['panePatShingle', 'shingle'],
  ['panePatTrellis', 'trellis'],
  ['panePatSphere', 'sphere'],
  ['panePatGrid', 'smGrid', 'lgGrid'],
  ['panePatCheck', 'smCheck', 'lgCheck'],
  ['panePatDiamond', 'openDmnd', 'solidDmnd'],
]
const NAMES = new Map(
  KINDS.flatMap(([key, ...presets]) => presets.map((preset, i) => [preset, [key, i + 1]] as const)),
)

/** A tile of the pattern as a CSS background, one dot to a pixel as PowerPoint shows it */
function tile(preset: string, fg: string, bg: string): CSSProperties {
  const dots = patternGrid(preset)
    .flatMap((row, v) => row.map((on, u) => (on ? `M${u} ${v}h1v1h-1z` : '')))
    .join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8" shape-rendering="crispEdges"><rect width="8" height="8" fill="${bg}"/><path d="${dots}" fill="${fg}"/></svg>`
  return { background: `url("data:image/svg+xml,${encodeURIComponent(svg)}") 0 0 / 8px 8px` }
}

export function PatternPicker({
  preset,
  fg,
  bg,
  onPick,
}: {
  /** the pattern there is */
  preset?: string | undefined
  /** #RRGGBB, what its two colors show */
  fg: string
  bg: string
  /** `live`: a color, of which more may follow while it is chosen; `hex` is what it shows */
  onPick: (pick: PatternFillSpec, live?: boolean, hex?: string) => void
}) {
  const { t } = useI18n()
  return (
    <>
      <div className="fp-patterns">
        {PATTERN_PRESETS.map((p) => {
          const [key, n] = NAMES.get(p) ?? (['panePatDots', p.slice(3)] as const)
          const label = t(key, { n })
          return (
            <button
              key={p}
              type="button"
              className={`fp-pattern${p === preset ? ' sel' : ''}`}
              style={tile(p, fg, bg)}
              data-tip={label}
              aria-label={label}
              aria-pressed={p === preset}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onPick({ pattern: p })}
            />
          )
        })}
      </div>
      {preset &&
        (
          [
            ['fg', fg, t('panePatternFg')],
            ['bg', bg, t('panePatternBg')],
          ] as const
        ).map(([side, color, label]) => (
          <div key={side} className="fp-prow">
            <span>{label}</span>
            <ColorWell
              value={color.slice(0, 7)}
              label={label}
              onPick={(hex, theme) => onPick({ pattern: preset, [side]: theme ?? hex }, true, hex)}
            />
          </div>
        ))}
    </>
  )
}
