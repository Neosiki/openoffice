/**
 * The colors guides are drawn in when their file names none: PowerPoint's own for the guides of a
 * slide, a slide master and a layout. They belong to the document, the same in both themes.
 */
import { STANDARD_COLORS } from '@genoffice/ui'
import type { ViewGuide } from '../shared/ipc'

export type GuideKind = 'slide' | 'master' | 'layout'

const GUIDE_COLORS: Record<GuideKind, string> = {
  slide: '#A4A3A4',
  master: '#F26B43',
  layout: '#FBAE40',
}

export const guideLineColor = (guide: ViewGuide, kind: GuideKind): string =>
  guide.color ?? GUIDE_COLORS[kind]

/** What a guide's Color menu offers: PowerPoint's three guide colors, then the standard row */
export const GUIDE_SWATCHES: string[] = [
  ...Object.values(GUIDE_COLORS),
  ...STANDARD_COLORS.map((c) => `#${c.hex}`),
]
