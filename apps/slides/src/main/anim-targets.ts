/**
 * The objects a slide's animations name, as the renderer addresses them: a top-level
 * element by its id, a member of a group by its id and its top-level group's.
 */
import {
  animDiagramPart,
  animEffectSound,
  animOnDiagramPart,
  animTargets,
  animationTimes,
  getSlideAnimations,
  groupMemberRows,
  type AnimTarget,
  type GroupMemberRow,
  type Slide,
  type SlideAnimation,
  type SlideElement,
} from '@genoffice/pptx-engine'
import {
  animSchemeColors,
  effectProgram,
  type AnimEffectProgram,
} from '@genoffice/pptx-engine/anim-behaviors'
import type { RenderSlide } from '@genoffice/pptx-render'
import type { AnimationItem } from '../shared/ipc'
import { animBuildOf, animTextStyles, animTextVariants } from './anim-text'

export interface AnimRef {
  id: string
  /** the top-level group the object is a member of */
  groupId?: string
  name: string
  /** absent for a hidden member: the model leaves it out */
  target?: AnimTarget
}

const flat = (rows: GroupMemberRow[]): GroupMemberRow[] =>
  rows.flatMap((r) => [r, ...flat(r.children ?? [])])

/** Looks an object up by its `<p:cNvPr id>`; undefined when it is not on the slide. */
export function animRefs(
  slide: Slide,
  nameOf: (el: SlideElement) => string,
): (spid: number) => AnimRef | undefined {
  const targets = animTargets(slide)
  // a hidden member is held in its group's bytes only; its effects stay in the list so
  // that writing the list back keeps them
  const held = (spid: number): AnimRef | undefined => {
    for (const top of slide.elements) {
      if (top.type !== 'group') continue
      const row = flat(groupMemberRows(top.anchor.originalXml)).find((r) => r.nvId === String(spid))
      if (row) return { id: `nv:${row.nvId}`, groupId: top.id, name: row.name }
    }
    return undefined
  }
  return (spid) => {
    const target = targets.get(spid)
    if (!target) return held(spid)
    const top = target.groups[0]
    return {
      id: target.el.id,
      ...(top ? { groupId: top.id } : {}),
      name: nameOf(target.el),
      target,
    }
  }
}

/**
 * The shapes of a diagram an effect on one of its parts plays on, by their ids in the
 * drawing, with the part's text. Undefined for an effect on the whole object, and for a
 * diagram whose drawing does not say which part each shape draws: that one plays whole.
 */
export function diagramPartOf(
  el: SlideElement,
  presetXml: string | undefined,
): { ids: string[]; text: string } | undefined {
  if (el.type !== 'passthrough' || !animOnDiagramPart(presetXml)) return undefined
  const shapes = el.previewShapes ?? []
  if (!shapes.some((sh) => sh.modelId)) return undefined
  const part = animDiagramPart(presetXml)
  const own = part ? shapes.filter((sh) => sh.modelId === part) : []
  const text = own
    .flatMap((sh) => ('text' in sh && sh.text ? sh.text.paragraphs : []))
    .map((p) => p.runs.map((r) => r.text).join(''))
    .join(' ')
    .trim()
  return { ids: own.map((sh) => sh.id), text }
}

/** What playing the effects takes beside the slide itself */
export interface PlayContext {
  /** the deck's theme colours, slot -> RRGGBB */
  colors?: Record<string, string>
  /** lays out a slide that has one object alone */
  render: (alone: Slide) => RenderSlide
}

/** The pieces a built effect brings its target's text in by, and the text in the font styles the effect passes through */
function textPlay(
  slide: Slide,
  a: SlideAnimation,
  program: AnimEffectProgram,
  { el, groups }: AnimTarget,
  render: PlayContext['render'],
): Pick<AnimationItem, 'buildUnits' | 'buildSteps' | 'buildBody' | 'textVariants'> {
  const build =
    program.build && animBuildOf(slide, el, a.paragraph, program.build.unit, render, groups[0])
  const variants = animTextVariants(
    slide,
    el,
    a.paragraph,
    animTextStyles(program),
    render,
    groups[0],
  )
  const built =
    build && (build.units > 1 || (build.units === 1 && (build.body || program.build!.stepMs === 0)))
  return {
    ...(built
      ? {
          buildUnits: build.units,
          ...(build.steps !== build.units - 1 ? { buildSteps: build.steps } : {}),
          ...(build.body ? { buildBody: true } : {}),
        }
      : {}),
    ...(variants.length ? { textVariants: variants } : {}),
  }
}

/**
 * The slide's animations as the renderer holds them. It sends the whole list back on any edit,
 * so every field an effect has goes along: whatever is left out here is lost from the file.
 * With `play` they also carry what the player cannot know: times, colours and text layouts.
 */
export function animationItems(
  slide: Slide,
  nameOf: (el?: SlideElement) => string,
  play?: PlayContext,
): AnimationItem[] {
  const refOf = animRefs(slide, nameOf)
  // leftover animations whose target shape was deleted are not echoed back, and nothing can start
  // an effect whose trigger shape is gone
  const found = getSlideAnimations(slide).flatMap((a) => {
    const ref = refOf(a.spid)
    const by = a.triggerSpid != null ? refOf(a.triggerSpid) : undefined
    return ref && (a.triggerSpid == null || by) ? [{ a, ref, by }] : []
  })
  const times = play
    ? animationTimes(
        slide,
        found.map(({ a }) => a),
      )
    : []
  return found.map(({ a, ref, by }, i): AnimationItem => {
    const program = play ? effectProgram(a) : null
    const colors = program && play?.colors && animSchemeColors(program, play.colors)
    const part = ref.target && diagramPartOf(ref.target.el, a.presetXml)
    const sound = animEffectSound(a.presetXml)
    const name = ref.name || nameOf()
    return {
      sourceId: ref.id,
      ...(ref.groupId ? { groupId: ref.groupId } : {}),
      ...(part ? { partIds: part.ids } : {}),
      ...(sound ? { sound } : {}),
      targetName: part?.text ? `${name}: ${part.text}` : name,
      effect: a.effect,
      trigger: a.trigger,
      durationMs: a.durationMs,
      delayMs: a.delayMs,
      // a modelled directional effect carries its own direction; a top wipe must not
      // come back to the player as a bare 'wipe' and play bottom-up
      ...(a.direction != null ? { direction: a.direction } : {}),
      ...(a.variant ? { variant: a.variant } : {}),
      ...(a.motionPath != null ? { motionPath: a.motionPath } : {}),
      ...(a.pathPreset != null ? { pathPreset: a.pathPreset } : {}),
      ...(a.pathLocked ? { pathLocked: true } : {}),
      ...(a.paragraph != null ? { paragraph: a.paragraph } : {}),
      ...(a.background ? { background: true } : {}),
      ...(a.presetXml != null ? { presetXml: a.presetXml } : {}),
      ...(times[i] ? { spanMs: times[i].spanMs } : {}),
      ...(colors ? { schemeColors: colors } : {}),
      ...(play && program && ref.target
        ? textPlay(slide, a, program, ref.target, play.render)
        : {}),
      ...(by
        ? {
            triggerId: by.id,
            ...(by.groupId ? { triggerGroupId: by.groupId } : {}),
            triggerName: by.name || nameOf(),
          }
        : {}),
    }
  })
}
