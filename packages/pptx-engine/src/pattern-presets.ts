/** The preset patterns of a:pattFill (ST_PresetPatternVal). On its own for the renderer's sake. */

/** The patterns in the order of PowerPoint's pane */
export const PATTERN_PRESETS = [
  ...['pct5', 'pct10', 'pct20', 'pct25', 'pct30', 'pct40'],
  ...['pct50', 'pct60', 'pct70', 'pct75', 'pct80', 'pct90'],
  ...['ltDnDiag', 'ltUpDiag', 'dkDnDiag', 'dkUpDiag', 'wdDnDiag', 'wdUpDiag'],
  ...['ltVert', 'ltHorz', 'narVert', 'narHorz', 'dkVert', 'dkHorz'],
  ...['dashDnDiag', 'dashUpDiag', 'dashHorz', 'dashVert', 'smConfetti', 'lgConfetti'],
  ...['zigZag', 'wave', 'diagBrick', 'horzBrick', 'weave', 'plaid'],
  ...['divot', 'dotGrid', 'dotDmnd', 'shingle', 'trellis', 'sphere'],
  ...['smGrid', 'lgGrid', 'smCheck', 'lgCheck', 'openDmnd', 'solidDmnd'],
] as const

/** The six more that a file may name and PowerPoint draws but does not offer */
const UNOFFERED = ['horz', 'vert', 'cross', 'dnDiag', 'upDiag', 'diagCross'] as const

export const isPatternPreset = (value: unknown): value is string =>
  ([...PATTERN_PRESETS, ...UNOFFERED] as unknown[]).includes(value)
