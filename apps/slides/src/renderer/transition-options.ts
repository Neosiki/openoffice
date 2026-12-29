import {
  TRANSITION_GALLERY,
  TRANSITION_KINDS,
  defaultTransitionVariant,
  transitionDefaultMs,
  transitionVariantsOf,
} from '@genoffice/pptx-engine/transition-kinds'
import type {
  AnimDirection,
  AnimEffectKind,
  TransitionInfo,
  TransitionKind,
  TransitionVariant,
} from '../shared/ipc'
import type { StringKey } from './i18n/locale'

export { TRANSITION_GALLERY, TRANSITION_KINDS, defaultTransitionVariant, transitionVariantsOf }

export const TRANSITION_LABEL: Record<TransitionKind, StringKey> = {
  none: 'ribbonNone',
  morph: 'ribbonTransMorph',
  fade: 'ribbonTransFade',
  push: 'ribbonTransPush',
  wipe: 'ribbonTransWipe',
  split: 'ribbonTransSplit',
  reveal: 'ribbonTransReveal',
  cut: 'ribbonTransCut',
  randomBars: 'ribbonTransRandomBars',
  shape: 'ribbonTransShape',
  pull: 'ribbonTransPull',
  cover: 'ribbonTransCover',
  flash: 'ribbonTransFlash',
  fallOver: 'ribbonTransFallOver',
  drape: 'ribbonTransDrape',
  curtains: 'ribbonTransCurtains',
  wind: 'ribbonTransWind',
  prestige: 'ribbonTransPrestige',
  fracture: 'ribbonTransFracture',
  crush: 'ribbonTransCrush',
  peelOff: 'ribbonTransPeelOff',
  pageCurl: 'ribbonTransPageCurl',
  airplane: 'ribbonTransAirplane',
  origami: 'ribbonTransOrigami',
  dissolve: 'ribbonTransDissolve',
  checkerboard: 'ribbonTransCheckerboard',
  blinds: 'ribbonTransBlinds',
  clock: 'ribbonTransClock',
  ripple: 'ribbonTransRipple',
  honeycomb: 'ribbonTransHoneycomb',
  glitter: 'ribbonTransGlitter',
  vortex: 'ribbonTransVortex',
  shred: 'ribbonTransShred',
  switch: 'ribbonTransSwitch',
  flip: 'ribbonTransFlip',
  gallery: 'ribbonTransGallery',
  cube: 'ribbonTransCube',
  doors: 'ribbonTransDoors',
  box: 'ribbonTransBox',
  comb: 'ribbonTransComb',
  zoom: 'ribbonTransZoom',
  random: 'ribbonTransRandom',
  pan: 'ribbonTransPan',
  ferrisWheel: 'ribbonTransFerrisWheel',
  conveyor: 'ribbonTransConveyor',
  rotate: 'ribbonTransRotate',
  window: 'ribbonTransWindow',
  orbit: 'ribbonTransOrbit',
  flyThrough: 'ribbonTransFlyThrough',
}

export const TRANSITION_CATEGORY_LABEL: Record<keyof typeof TRANSITION_GALLERY, StringKey> = {
  subtle: 'ribbonTransSubtle',
  exciting: 'ribbonTransExciting',
  dynamic: 'ribbonTransDynamic',
}

/** The choices Effect Options lists; a file can hold a few more, which only play */
type ListedVariant = Exclude<TransitionVariant, `clockwise${number}`>

export const TRANSITION_VARIANT_LABEL: Record<ListedVariant, StringKey> = {
  byObject: 'ribbonTransMorphObjects',
  byWord: 'ribbonTransMorphWords',
  byChar: 'ribbonTransMorphCharacters',
  fromBottom: 'ribbonFromBottom',
  fromLeft: 'ribbonFromLeft',
  fromRight: 'ribbonFromRight',
  fromTop: 'ribbonFromTop',
  fromTopRight: 'ribbonFromTopRight',
  fromBottomRight: 'ribbonFromBottomRight',
  fromTopLeft: 'ribbonFromTopLeft',
  fromBottomLeft: 'ribbonFromBottomLeft',
  verticalOut: 'ribbonSplitVerticalOut',
  horizontalIn: 'ribbonSplitHorizontalIn',
  horizontalOut: 'ribbonSplitHorizontalOut',
  verticalIn: 'ribbonSplitVerticalIn',
  smoothly: 'ribbonTransSmoothly',
  throughBlack: 'ribbonTransThroughBlack',
  plain: 'ribbonTransCutPlain',
  smoothlyFromRight: 'ribbonTransSmoothlyFromRight',
  smoothlyFromLeft: 'ribbonTransSmoothlyFromLeft',
  throughBlackFromRight: 'ribbonTransThroughBlackFromRight',
  throughBlackFromLeft: 'ribbonTransThroughBlackFromLeft',
  vertical: 'ribbonTransVertical',
  horizontal: 'ribbonTransHorizontal',
  circle: 'ribbonTransCircle',
  diamond: 'ribbonShapeDiamond',
  plus: 'ribbonPathPlus',
  in: 'ribbonTransIn',
  out: 'ribbonTransOut',
  left: 'ribbonPathLeft',
  right: 'ribbonPathRight',
  doubleLeft: 'ribbonTransDoubleLeft',
  doubleRight: 'ribbonTransDoubleRight',
  singleLeft: 'ribbonTransSingleLeft',
  singleRight: 'ribbonTransSingleRight',
  clockwise: 'ribbonTransClockwise',
  counterclockwise: 'ribbonTransCounterclockwise',
  wedge: 'ribbonTransWedge',
  center: 'ribbonTransFromCenter',
  hexagonsFromLeft: 'ribbonTransHexagonsFromLeft',
  hexagonsFromTop: 'ribbonTransHexagonsFromTop',
  hexagonsFromRight: 'ribbonTransHexagonsFromRight',
  hexagonsFromBottom: 'ribbonTransHexagonsFromBottom',
  diamondsFromLeft: 'ribbonTransDiamondsFromLeft',
  diamondsFromTop: 'ribbonTransDiamondsFromTop',
  diamondsFromRight: 'ribbonTransDiamondsFromRight',
  diamondsFromBottom: 'ribbonTransDiamondsFromBottom',
  stripsIn: 'ribbonTransStripsIn',
  stripsOut: 'ribbonTransStripsOut',
  particlesIn: 'ribbonTransParticlesIn',
  particlesOut: 'ribbonTransParticlesOut',
  inWithBounce: 'ribbonTransInWithBounce',
  outWithBounce: 'ribbonTransOutWithBounce',
  zoomAndRotate: 'ribbonTransZoomAndRotate',
}

/** The label of a choice of the menu */
export const transitionVariantLabel = (variant: TransitionVariant): StringKey =>
  TRANSITION_VARIANT_LABEL[variant as ListedVariant]

export type PlayedKind = Exclude<TransitionKind, 'none' | 'random'>

/** What "random" picks from: every transition that draws by itself. */
export const RANDOM_POOL: readonly PlayedKind[] = TRANSITION_KINDS.filter(
  (k): k is Exclude<PlayedKind, 'morph'> => k !== 'none' && k !== 'random' && k !== 'morph',
)

export interface TransitionPlay {
  kind: PlayedKind
  variant: TransitionVariant | null
  durationMs: number
}

/**
 * The transition to play on entering a slide. A "random" slide plays another kind, by its first
 * Effect Option and for the time the slide itself is set to; `pick` is 0..1 and chooses it.
 */
export function transitionPlay(
  info: Pick<TransitionInfo, 'kind' | 'variant' | 'durationMs'> | undefined,
  pick: number,
): TransitionPlay | null {
  if (!info || info.kind === 'none') return null
  if (info.kind === 'random') {
    const kind =
      RANDOM_POOL[Math.min(RANDOM_POOL.length - 1, Math.floor(pick * RANDOM_POOL.length))]!
    return { kind, variant: null, durationMs: info.durationMs ?? transitionDefaultMs('random') }
  }
  return {
    kind: info.kind,
    variant: info.variant,
    durationMs: info.durationMs ?? transitionDefaultMs(info.kind, info.variant),
  }
}

/** Animation effects whose direction the file and the player both carry. */
const DIRECTIONAL_ANIMS: ReadonlySet<AnimEffectKind> = new Set([
  'flyIn',
  'flyOut',
  'wipe',
  'wipeDown',
  'wipeOut',
])

/** Effect Options > Direction of an animation, in PowerPoint's order; empty when it has none. */
export function animDirectionsOf(effect: AnimEffectKind): readonly AnimDirection[] {
  if (!DIRECTIONAL_ANIMS.has(effect)) return []
  return effect === 'flyIn' || effect === 'flyOut'
    ? ([
        'bottom',
        'bottomLeft',
        'left',
        'topLeft',
        'top',
        'topRight',
        'right',
        'bottomRight',
      ] as const)
    : (['bottom', 'left', 'right', 'top'] as const)
}

export const ANIM_DIRECTION_LABEL: Record<AnimDirection, StringKey> = {
  bottom: 'ribbonFromBottom',
  left: 'ribbonFromLeft',
  right: 'ribbonFromRight',
  top: 'ribbonFromTop',
  bottomLeft: 'ribbonFromBottomLeft',
  topLeft: 'ribbonFromTopLeft',
  topRight: 'ribbonFromTopRight',
  bottomRight: 'ribbonFromBottomRight',
}

/** The side an animation plays from when the file names none. */
export function animDirectionOf(item: {
  effect: AnimEffectKind
  direction?: AnimDirection
}): AnimDirection {
  return item.direction ?? (item.effect === 'wipeDown' ? 'top' : 'bottom')
}

/** Names of the two parts of a played slide's stage, so a transition can snapshot them apart. */
export const STAGE_BACKDROP = 'stage-backdrop'
export const STAGE_CONTENT = 'stage-content'
