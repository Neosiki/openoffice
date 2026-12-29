/**
 * Transition and animation actions extracted from App.tsx.
 * Functions take the ActionCtx built fresh per call.
 *
 * What a pick does follows PowerPoint for Windows: it is for the effects in hand, the rows
 * picked in the pane or else every effect of the shapes picked on the slide. A gallery pick
 * puts a new effect in their place with its own timing; a shape without one gets it at the end.
 */
import type { ShapeRenderNode } from '@genoffice/pptx-render'
import {
  animDefOf,
  motionPathPresetByPath,
  reverseMotionPath,
} from '@genoffice/pptx-engine/anim-presets'
import type { AnimEffectKind, AnimTrigger, AnimationItem, TransitionKind } from '../shared/ipc'
import { drawsBody } from '../shared/text-pieces'
import type { ActionCtx } from './action-context'
import { animGalleryKindOf, type AnimOptionPatch } from './anim-effect-options'
import type { AnimSelectionText } from './anim-gallery'
import { animClassOf, animGalleryItem, animGalleryKind } from './animation-play'
import { findOnSlide } from './group-members'
import { t } from './i18n/locale'

export async function applyTransition(ctx: ActionCtx, kind: TransitionKind): Promise<boolean> {
  const ok = await window.slidesApi.setTransition({ slideIndex: ctx.current, kind })
  if (!ok) return false
  ctx.setDirty(true)
  ctx.setStatus(t('appStatusTransitionSet'))
  return true
}

/** Default durations for each PowerPoint effect. */
export function animDefaultDur(effect: AnimEffectKind): number {
  if (effect === 'motionPath') return 2000
  if (animClassOf(effect) === 'media') return 0
  return animDefOf({ effect })?.dur ?? 500
}

/** The preset a gallery path is, so it is saved and eased as PowerPoint's own. */
const pathPresetOf = (path: string): Pick<AnimationItem, 'pathPreset'> => {
  const preset = motionPathPresetByPath(path)
  return preset ? { pathPreset: preset.id } : {}
}

/** An item without what the main process works out for it to be shown and played. */
const bare = ({
  targetName: _name,
  triggerName: _trigger,
  partIds: _parts,
  sound: _sound,
  spanMs: _span,
  schemeColors: _colors,
  buildUnits: _units,
  buildSteps: _steps,
  buildBody: _body,
  textVariants: _variants,
  ...rest
}: AnimationItem): AnimationItem => ({ ...rest, targetName: '' })

/** An effect that no longer is what the file wrote: it is written again from its kind. */
const unkept = (item: AnimationItem): AnimationItem => {
  const { presetXml: _xml, ...rest } = bare(item)
  return rest
}

type SlideCtx = Pick<ActionCtx, 'slides' | 'current'>
type SelectionCtx = SlideCtx & Pick<ActionCtx, 'selectedIds'>
type RowsCtx = Pick<ActionCtx, 'animations' | 'selAnims'>

const nodesOf = (ctx: SlideCtx) => ctx.slides[ctx.current]?.nodes ?? []

/** The object a new effect goes on: PowerPoint animates the top-level group of a selected member. */
export function animSubjectOf(ctx: SlideCtx, id: string): string {
  return findOnSlide(nodesOf(ctx), id)?.groups[0]?.sourceId ?? id
}

export function animSubjects(ctx: SelectionCtx): string[] {
  return [...new Set(ctx.selectedIds.map((id) => animSubjectOf(ctx, id)))]
}

function textNodeOf(ctx: SlideCtx, id: string): ShapeRenderNode | undefined {
  const node = findOnSlide(nodesOf(ctx), id)?.node
  return node && (node.type === 'text' || node.type === 'shape')
    ? (node as ShapeRenderNode)
    : undefined
}

/** The numbers of an object's paragraphs that have something in them: an empty one gets no effect of its own. */
export function animParagraphs(ctx: SlideCtx, id: string): number[] {
  const out: number[] = []
  let no = -1
  for (const line of textNodeOf(ctx, id)?.text?.lines ?? []) {
    if (line.paraStart !== false || no < 0) no++
    if (out.at(-1) !== no && line.runs.some((r) => r.text.trim())) out.push(no)
  }
  return out
}

/** One object's text as the galleries see it: a group or an object without text has none. */
function animTextOf(ctx: SlideCtx, id: string): AnimSelectionText {
  if (!animParagraphs(ctx, id).length) return 'none'
  return textNodeOf(ctx, id)!.type === 'text' ? 'textBox' : 'text'
}

/** The text the selection offers the galleries: what every selected object has. */
export function animSelectionText(ctx: SlideCtx, ids: readonly string[]): AnimSelectionText {
  const each = ids.map((id) => animTextOf(ctx, id))
  if (each.length === 0 || each.includes('none')) return 'none'
  return each.includes('text') ? 'text' : 'textBox'
}

// ── The effects in hand ─────────────────────────────────────────────────────

/** The rows the pane has selected; an index left past the end by a delete or an undo is none. */
export function selectedAnimRows(ctx: RowsCtx): number[] {
  return ctx.selAnims.filter((i) => i >= 0 && i < ctx.animations.length)
}

/** The rows the tab works on: the ones picked in the pane, else every one of the objects picked on the slide. */
export function activeAnimRows(ctx: RowsCtx & SelectionCtx): number[] {
  const picked = selectedAnimRows(ctx)
  if (picked.length) return picked
  const subjects = animSubjects(ctx)
  return ctx.animations.flatMap((a, i) => (subjects.includes(a.sourceId) ? [i] : []))
}

/** The effect the galleries show as on: the one the rows in hand all are. */
export function galleryEffectOf(
  page: AnimationItem[],
  rows: readonly number[],
): AnimEffectKind | null {
  const kinds = rows.map((i) => animGalleryKind(page[i]!))
  const entry = kinds.map(animGalleryKindOf)
  return kinds.length && entry.every((k) => k === entry[0]) ? kinds[0]! : null
}

/** Start, Duration, Delay and Trigger of the rows in hand that are not the same on all of them. */
export function mixedAnimTiming(
  page: AnimationItem[],
  rows: readonly number[],
): Record<'trigger' | 'durationMs' | 'delayMs' | 'triggerId', boolean> {
  const items = rows.map((i) => page[i]!)
  const differs = (key: 'trigger' | 'durationMs' | 'delayMs' | 'triggerId') =>
    items.some((a) => a[key] !== items[0]![key])
  return {
    // the paragraphs of one effect differ in how they start by themselves
    trigger: effectHeads(page, rows).some(
      (i, _, all) => page[i]!.trigger !== page[all[0]!]!.trigger,
    ),
    durationMs: differs('durationMs'),
    delayMs: differs('delayMs'),
    triggerId: differs('triggerId'),
  }
}

/** Commit the whole page's animation list overwrite-style, then read back on success (target names/stale items per the main process). */
export async function commitAnimations(
  ctx: ActionCtx,
  items: AnimationItem[],
): Promise<AnimationItem[] | null> {
  const ok = await window.slidesApi.setAnimations({
    slideIndex: ctx.current,
    items: items.map((a) => {
      const { targetName: _t, ...rest } = bare(a)
      return rest
    }),
  })
  if (!ok) return null
  ctx.setDirty(true)
  const page = await window.slidesApi.getAnimations(ctx.current)
  ctx.setAnimations(page)
  return page
}

// ── One effect, and the steps it is laid out in ─────────────────────────────

export type AnimSequence = 'asOne' | 'allAtOnce' | 'byParagraph'

/**
 * One effect on an object laid out as Effect Options > Sequence has it: once on the whole of
 * it, or once per paragraph, the paragraphs together or one click each. A shape with a fill or
 * a line brings that in first. The first step starts as the effect does, the others on a click
 * or with it.
 */
export function sequenceItems(
  ctx: SlideCtx,
  base: AnimationItem,
  mode: AnimSequence,
): AnimationItem[] {
  const { paragraph: _paragraph, background: _background, ...whole } = unkept(base)
  const paragraphs = animParagraphs(ctx, base.sourceId)
  if (mode === 'asOne' || !paragraphs.length) return [whole]
  const node = textNodeOf(ctx, base.sourceId)
  const steps: AnimationItem[] = [
    ...(node && drawsBody(node) ? [{ ...whole, background: true as const }] : []),
    ...paragraphs.map((paragraph) => ({ ...whole, paragraph })),
  ]
  const others: AnimTrigger = mode === 'allAtOnce' ? 'withPrev' : 'onClick'
  return steps.map((a, i) => (i === 0 ? a : { ...a, trigger: others }))
}

/** The Sequence choice the steps of one effect amount to. */
export function animSequenceOf(steps: AnimationItem[]): AnimSequence {
  if (!steps.some((a) => a.paragraph !== undefined)) return 'asOne'
  return steps.length > 1 && steps.slice(1).every((a) => a.trigger === 'withPrev')
    ? 'allAtOnce'
    : 'byParagraph'
}

const sameEffect = (a: AnimationItem, b: AnimationItem): boolean =>
  a.sourceId === b.sourceId &&
  a.effect === b.effect &&
  a.variant === b.variant &&
  a.direction === b.direction &&
  a.triggerId === b.triggerId

// one effect laid out by paragraph is its shape's own step, then neighbours with rising paragraph numbers
const follows = (a: AnimationItem, b: AnimationItem): boolean =>
  sameEffect(a, b) &&
  b.paragraph !== undefined &&
  (a.background === true || (a.paragraph !== undefined && a.paragraph < b.paragraph))

/** First and last row of the effect a row is a step of, as PowerPoint's list has it on one line. */
export function effectSpan(page: AnimationItem[], row: number): { from: number; to: number } {
  let from = row
  let to = row
  while (from > 0 && follows(page[from - 1]!, page[from]!)) from--
  while (to < page.length - 1 && follows(page[to]!, page[to + 1]!)) to++
  return { from, to }
}

export function effectSteps(page: AnimationItem[], row: number): AnimationItem[] {
  if (!page[row]) return []
  const { from, to } = effectSpan(page, row)
  return page.slice(from, to + 1)
}

/** The first row of each effect the rows have steps of. */
function effectHeads(page: AnimationItem[], rows: readonly number[]): number[] {
  return [...new Set(rows.map((i) => effectSpan(page, i).from))].sort((a, b) => a - b)
}

/** The Sequence the effects in hand are laid out in; null when they are not all in one. */
export function shownAnimSequence(
  page: AnimationItem[],
  rows: readonly number[],
): AnimSequence | null {
  const each = effectHeads(page, rows).map((i) => animSequenceOf(effectSteps(page, i)))
  return each.length && each.every((m) => m === each[0]) ? each[0]! : null
}

/** Effect Options > Sequence is there for effects on objects with text. */
export function canSequence(
  ctx: SlideCtx,
  page: AnimationItem[],
  rows: readonly number[],
): boolean {
  return (
    rows.length > 0 &&
    rows.every(
      (i) =>
        animClassOf(page[i]!.effect) !== 'media' &&
        animParagraphs(ctx, page[i]!.sourceId).length > 0,
    )
  )
}

/** How a new effect goes on an object that has none: the text of a body placeholder paragraph by paragraph. */
function newSequence(ctx: SlideCtx, id: string): AnimSequence {
  const kind = textNodeOf(ctx, id)?.placeholder
  return kind === 'body' || kind === 'subTitle' || kind === 'obj' ? 'byParagraph' : 'asOne'
}

// ── Preview ─────────────────────────────────────────────────────────────────

/** AutoPreview: what a pick changed plays once on the slide, from the list as it was read back. */
function autoPreview(ctx: ActionCtx, items: AnimationItem[]): void {
  const shown = items.filter((a) => animClassOf(a.effect) !== 'media')
  if (ctx.autoPreview && shown.length) {
    ctx.setHoverAnim({ nonce: Date.now(), items: shown, applied: true })
  }
}

const effectOf = (effect: AnimEffectKind): Partial<AnimationItem> & Pick<AnimationItem, 'effect'> =>
  animGalleryItem(effect)

const motionOf = (path: string): Partial<AnimationItem> & Pick<AnimationItem, 'effect'> => ({
  effect: 'motionPath',
  motionPath: path,
  ...pathPresetOf(path),
})

const newItem = (id: string, what: ReturnType<typeof effectOf>): AnimationItem => ({
  sourceId: id,
  targetName: '',
  ...what,
  trigger: 'onClick',
  durationMs: animDefaultDur(what.effect),
  delayMs: 0,
})

/** New effects on several objects: only the first waits for a click, the others go with it. */
const together = (steps: AnimationItem[][]): AnimationItem[][] =>
  steps.map((items, n) =>
    n === 0 ? items : items.map((a) => ({ ...a, trigger: 'withPrev' as const })),
  )

let hoverRun = 0
/** Hover preview: play the hovered effect on the objects in hand without committing it */
export async function hoverPreviewAnimation(
  ctx: ActionCtx,
  effect: AnimEffectKind,
  motionPath?: string,
): Promise<void> {
  const run = ++hoverRun
  const ids = animTargetIds(ctx)
  if (!ids.length) return
  const what = motionPath ? motionOf(motionPath) : effectOf(effect)
  const items = await window.slidesApi.previewAnimations({
    slideIndex: ctx.current,
    items: together(ids.map((id) => [newItem(id, what)])).flat(),
  })
  // the pointer has gone on meanwhile
  if (run === hoverRun && items.length) ctx.setHoverAnim({ nonce: Date.now(), items })
}

export function endHoverPreview(ctx: Pick<ActionCtx, 'setHoverAnim'>): void {
  hoverRun++
  // the preview of an effect just applied goes on under the pointer that applied it
  ctx.setHoverAnim((cur) => (cur?.applied ? cur : null))
}

// ── Picking an effect ───────────────────────────────────────────────────────

/** The objects a pick is for: the ones selected on the slide, else the ones the pane's rows animate. */
export function animTargetIds(ctx: RowsCtx & SelectionCtx): string[] {
  const rows = selectedAnimRows(ctx)
  return rows.length
    ? [...new Set(rows.map((i) => ctx.animations[i]!.sourceId))]
    : animSubjects(ctx)
}

/**
 * Commits a list the action built from the page's, and hands on what it put there: every
 * object in `fresh` is a new row of the list, found again once the list is read back.
 */
async function commitFresh(
  ctx: ActionCtx,
  next: AnimationItem[],
  fresh: ReadonlySet<AnimationItem>,
  select: boolean,
): Promise<void> {
  // until the list is read back an index would name a row of the list before the change
  if (select) ctx.setSelAnims([])
  const page = await commitAnimations(ctx, next)
  if (!page) return
  const rows = rowsReadBack(
    next,
    page,
    next.flatMap((a, i) => (fresh.has(a) ? [i] : [])),
  )
  // a row picked in the pane meanwhile stays the selected one
  if (select) ctx.setSelAnims((sel) => (sel.length ? sel : rows))
  autoPreview(
    ctx,
    rows.map((i) => page[i]!),
  )
}

/** The effects in hand become another, each where it is; an object with none gets it at the end. */
function pickEffect(ctx: ActionCtx, what: ReturnType<typeof effectOf>): void {
  const page = ctx.animations
  const picked = selectedAnimRows(ctx).length > 0
  // what each new effect takes the place of: an effect picked in the pane, or all an object has
  const places = (
    picked
      ? effectHeads(page, selectedAnimRows(ctx)).map((i) => effectSteps(page, i))
      : animSubjects(ctx).map((id) => page.filter((a) => a.sourceId === id))
  ).map((old, n) => ({ old, id: old[0]?.sourceId ?? animSubjects(ctx)[n]! }))
  if (!places.length) return
  // in the order of the list, so that its first is the one that waits for the click
  const order = (old: AnimationItem[]) => (old[0] ? page.indexOf(old[0]) : page.length)
  places.sort((a, b) => order(a.old) - order(b.old))
  const made = together(
    places.map(({ id, old: [first] }) =>
      sequenceItems(
        ctx,
        {
          ...newItem(id, what),
          ...(first?.groupId != null ? { groupId: first.groupId } : {}),
          ...(first?.triggerId != null ? { triggerId: first.triggerId } : {}),
          ...(first?.triggerGroupId != null ? { triggerGroupId: first.triggerGroupId } : {}),
        },
        first ? animSequenceOf(effectSteps(page, page.indexOf(first))) : newSequence(ctx, id),
      ),
    ),
  )
  const inPlace = new Map(places.flatMap(({ old }, n) => (old[0] ? [[old[0], made[n]!]] : [])))
  const gone = new Set(places.flatMap(({ old }) => old))
  const next = [
    ...page.flatMap((a) => inPlace.get(a) ?? (gone.has(a) ? [] : [a])),
    ...places.flatMap(({ old }, n) => (old.length ? [] : made[n]!)),
  ]
  void commitFresh(ctx, next, new Set(made.flat()), picked)
}

/** Gallery click; 'none' takes the effects in hand away. */
export function applyAnimation(ctx: ActionCtx, effect: AnimEffectKind | 'none'): void {
  if (effect === 'none') {
    const rows = activeAnimRows(ctx)
    if (!rows.length) return
    ctx.setSelAnims([])
    void commitAnimations(
      ctx,
      ctx.animations.filter((_, i) => !rows.includes(i)),
    )
    ctx.setStatus(t('appStatusAnimRemoved'))
    return
  }
  pickEffect(ctx, effectOf(effect))
  ctx.setStatus(t('appStatusAnimSet'))
}

/** "Motion path" of the gallery: like any other effect of it, along the preset path. */
export function applyMotionPath(ctx: ActionCtx, path: string): void {
  pickEffect(ctx, motionOf(path))
  ctx.setStatus(t('appStatusMotionPathAdded'))
}

/** "Add animation": append at the end of the list (existing animations kept). */
export function addAnimation(ctx: ActionCtx, effect: AnimEffectKind, motionPath?: string): void {
  addEffects(
    ctx,
    animTargetIds(ctx).map((id) => ({
      id,
      what: motionPath ? motionOf(motionPath) : effectOf(effect),
    })),
  )
  ctx.setStatus(t(motionPath ? 'appStatusMotionPathAdded' : 'appStatusAnimAdded'))
}

function addEffects(
  ctx: ActionCtx,
  on: Array<{ id: string; what: ReturnType<typeof effectOf> }>,
): void {
  if (!on.length) return
  const added = together(
    on.map(({ id, what }) =>
      sequenceItems(
        ctx,
        newItem(id, what),
        what.effect === 'motionPath' || ctx.animations.some((a) => a.sourceId === id)
          ? 'asOne'
          : newSequence(ctx, id),
      ),
    ),
  ).flat()
  // the new rows are the ones in hand: the object's other effects keep their timing
  void commitFresh(ctx, [...ctx.animations, ...added], new Set(added), true)
}

// ── Effect Options ──────────────────────────────────────────────────────────

/** Effect Options > Sequence: the effects in hand are laid out again, each in the place it has. */
export function setAnimSequence(ctx: ActionCtx, mode: AnimSequence): void {
  const picked = selectedAnimRows(ctx).length > 0
  const heads = effectHeads(ctx.animations, activeAnimRows(ctx))
  const next: AnimationItem[] = []
  const fresh = new Set<AnimationItem>()
  for (let i = 0; i < ctx.animations.length;) {
    const { to } = effectSpan(ctx.animations, i)
    const steps = ctx.animations.slice(i, to + 1)
    const relaid = heads.includes(i) && animSequenceOf(steps) !== mode
    const items = relaid ? sequenceItems(ctx, steps[0]!, mode) : steps
    next.push(...items)
    if (relaid) for (const a of items) fresh.add(a)
    i = to + 1
  }
  if (fresh.size) void commitFresh(ctx, next, fresh, picked)
}

/** The rows a change to one step is for: every step of its effect. */
const wholeEffects = (page: AnimationItem[], rows: readonly number[]): Set<AnimationItem> =>
  new Set(rows.flatMap((i) => effectSteps(page, i)))

/**
 * Effect Options on a path effect: the effect moves along another path. A preset's own
 * path makes it that preset; any other is a path of its own.
 */
export function setAnimMotionPath(ctx: ActionCtx, path: string, preview = true): void {
  if (!path) return
  const page = ctx.animations
  const steps = wholeEffects(
    page,
    activeAnimRows(ctx).filter((i) => page[i]!.effect === 'motionPath'),
  )
  const next = page.map((a) => {
    if (!steps.has(a) || a.motionPath === path) return a
    const { pathPreset: _preset, ...rest } = unkept(a)
    return { ...rest, motionPath: path, ...pathPresetOf(path) }
  })
  commitChanged(ctx, next, preview)
}

/** Effect Options > Origin: Locked keeps the path where it is on the slide when its object is moved. */
export function setAnimPathLocked(ctx: ActionCtx, locked: boolean): void {
  const steps = wholeEffects(ctx.animations, activeAnimRows(ctx))
  const next = ctx.animations.map((a) => {
    if (!steps.has(a) || a.effect !== 'motionPath' || !!a.pathLocked === locked) return a
    const { pathLocked: _locked, ...rest } = unkept(a)
    return locked ? { ...rest, pathLocked: true } : rest
  })
  commitChanged(ctx, next, false)
}

/** Effect Options > Reverse Path Direction. */
export function reverseAnimMotionPath(ctx: ActionCtx): void {
  const row = activeAnimRows(ctx).find((i) => ctx.animations[i]!.motionPath)
  if (row != null) setAnimMotionPath(ctx, reverseMotionPath(ctx.animations[row]!.motionPath!))
}

/** A list of the same rows, some of them changed: written only when one is. */
function commitChanged(ctx: ActionCtx, next: AnimationItem[], preview: boolean): void {
  const rows = next.flatMap((a, i) => (a === ctx.animations[i] ? [] : [i]))
  if (!rows.length) return
  void commitAnimations(ctx, next).then((page) => {
    if (page && preview)
      autoPreview(
        ctx,
        rowsReadBack(next, page, rows).map((i) => page[i]!),
      )
  })
}

/** Start, Duration and Delay go to every row in hand; an effect option to the ones whose options are listed. */
export function patchAnimTiming(
  ctx: ActionCtx,
  patch: { trigger?: AnimTrigger; durationMs?: number; delayMs?: number } & AnimOptionPatch,
): void {
  const { direction, variant, effect, trigger, ...timing } = patch
  const page = ctx.animations
  const rows = activeAnimRows(ctx)
  if (!rows.length) return
  const option = direction != null || variant !== undefined || effect != null
  const steps = option ? wholeEffects(page, rows) : new Set<AnimationItem>()
  // how an effect starts is its first step's: the paragraphs after it keep their places
  const heads = new Set(effectHeads(page, rows).map((i) => page[i]!))
  const alone = selectedAnimRows(ctx).length === 1
  const optioned = (a: AnimationItem): AnimationItem => {
    const { variant: had, ...rest } = unkept(a)
    const kept = variant === undefined ? had : variant
    return {
      ...rest,
      ...(direction != null ? { direction } : {}),
      ...(kept ? { variant: kept } : {}),
      ...(effect != null ? { effect } : {}),
    }
  }
  const next = page.map((a, i) => {
    const base = steps.has(a) ? optioned(a) : a
    if (!rows.includes(i)) return base
    const starts = trigger != null && (alone || heads.has(a)) ? { trigger } : {}
    const change = { ...timing, ...starts }
    const same = Object.entries(change).every(([k, v]) => a[k as keyof AnimationItem] === v)
    return same ? base : { ...base, ...change }
  })
  commitChanged(ctx, next, option)
}

/**
 * Trigger > On Click of: the effects in hand leave the slide's order for a click on that
 * object; null puts them back.
 */
export function setAnimTrigger(ctx: ActionCtx, triggerId: string | null): void {
  const steps = wholeEffects(ctx.animations, activeAnimRows(ctx))
  const next = ctx.animations.map((a) => {
    if (!steps.has(a) || (a.triggerId ?? null) === triggerId || animClassOf(a.effect) === 'media')
      return a
    const { triggerId: _id, triggerGroupId: _group, triggerName: _name, ...rest } = a
    return triggerId == null ? rest : { ...rest, triggerId }
  })
  const rows = next.flatMap((a, i) => (a === ctx.animations[i] ? [] : [i]))
  if (!rows.length) return
  const picked = selectedAnimRows(ctx)
  // the list is read back main sequence first, so the rows' places change
  ctx.setSelAnims([])
  void commitAnimations(ctx, next).then((page) => {
    if (!page || !picked.length) return
    const kept = rowsReadBack(next, page, picked)
    if (kept.length) ctx.setSelAnims((sel) => (sel.length ? sel : kept))
  })
}

/** Where rows of a committed list are in the list read back: each trigger's effects keep their order, the lists change places. */
function rowsReadBack(next: AnimationItem[], page: AnimationItem[], rows: number[]): number[] {
  const listOf = (a: AnimationItem) => a.triggerId ?? null
  if (page.length !== next.length) return []
  return rows.flatMap((i) => {
    const list = listOf(next[i]!)
    const nth = next.slice(0, i).filter((a) => listOf(a) === list).length
    const at = page.flatMap((a, k) => (listOf(a) === list ? [k] : []))[nth]
    return at === undefined ? [] : [at]
  })
}

// ── A motion path drawn on the slide ────────────────────────────────────────

/** What a path drawn on the slide is for: the objects selected, else the effects picked in the pane. */
export function pathDrawTargets(
  ctx: SelectionCtx & RowsCtx,
): { sourceIds: string[]; rows: number[] | null } | null {
  const rows = selectedAnimRows(ctx)
  const sourceIds = animTargetIds(ctx)
  return sourceIds.length ? { sourceIds, rows: rows.length ? rows : null } : null
}

/** A path drawn on the slide, given for each object it is for, is picked as one of the gallery is. */
export function applyDrawnMotionPath(ctx: ActionCtx, paths: Record<string, string>): void {
  const rows = new Set(selectedAnimRows(ctx))
  const heads = effectHeads(ctx.animations, [...rows])
  if (heads.length) {
    const fresh = new Set<AnimationItem>()
    const next = ctx.animations.flatMap((a, i) => {
      const path = paths[a.sourceId]
      if (!heads.includes(effectSpan(ctx.animations, i).from) || !path) return [a]
      if (!heads.includes(i)) return []
      const made = { ...newItem(a.sourceId, motionOf(path)), trigger: a.trigger }
      fresh.add(made)
      return [made]
    })
    void commitFresh(ctx, next, fresh, true)
  } else {
    addEffects(
      ctx,
      animSubjects(ctx).flatMap((id) => (paths[id] ? [{ id, what: motionOf(paths[id]!) }] : [])),
    )
  }
  ctx.setStatus(t('appStatusMotionPathAdded'))
}

// ── The Animation Pane's lines ──────────────────────────────────────────────

/** The pane's selection after a click on a row: that row; Shift takes the rows from the first picked one, Cmd/Ctrl adds or drops one. */
export function pickAnimRows(
  sel: number[],
  row: number,
  mod: { range?: boolean; toggle?: boolean },
): number[] {
  if (mod.range && sel.length) {
    const anchor = sel[0]!
    const step = row < anchor ? -1 : 1
    return Array.from({ length: Math.abs(row - anchor) + 1 }, (_, k) => anchor + k * step)
  }
  if (mod.toggle) return sel.includes(row) ? sel.filter((i) => i !== row) : [...sel, row]
  return [row]
}

/** One line of the Animation Pane: a row, or the rows of an effect laid out by paragraph. */
export interface AnimPaneLine {
  from: number
  to: number
  /** set for an effect listed by paragraph: what its open state is kept under */
  key?: string
  open?: boolean
}

/**
 * The pane's lines, as PowerPoint lists them: an effect laid out by paragraph is one line
 * with its steps folded under it (the shape's own step and the paragraphs), until opened.
 */
export function animPaneLines(page: AnimationItem[], open: ReadonlySet<string>): AnimPaneLine[] {
  const lines: AnimPaneLine[] = []
  const seen = new Map<string, number>()
  for (let i = 0; i < page.length;) {
    const { to } = effectSpan(page, i)
    if (to === i) {
      lines.push({ from: i, to: i })
      i++
      continue
    }
    // by shape and effect, so the state stays with the effect when others move past it
    const id = `${page[i]!.sourceId}/${page[i]!.effect}`
    const nth = seen.get(id) ?? 0
    seen.set(id, nth + 1)
    const key = `${id}/${nth}`
    if (open.has(key)) {
      for (let k = i; k <= to; k++)
        lines.push({ from: k, to: k, ...(k === i ? { key, open: true } : {}) })
    } else lines.push({ from: i, to, key, open: false })
    i = to + 1
  }
  return lines
}

const rowsOf = (line: Pick<AnimPaneLine, 'from' | 'to'>): number[] =>
  Array.from({ length: line.to - line.from + 1 }, (_, k) => line.from + k)

/** The pane's selection after a click on a line: a folded effect is picked, added and dropped with all its steps. */
export function pickAnimLine(
  sel: number[],
  line: Pick<AnimPaneLine, 'from' | 'to'>,
  mod: { range?: boolean; toggle?: boolean },
): number[] {
  if (line.from === line.to) return pickAnimRows(sel, line.from, mod)
  const rows = rowsOf(line)
  if (mod.range && sel.length) {
    return pickAnimRows(sel, sel[0]! > line.from ? line.from : line.to, mod)
  }
  if (!mod.toggle) return rows
  return rows.every((i) => sel.includes(i))
    ? sel.filter((i) => !rows.includes(i))
    : [...sel.filter((i) => !rows.includes(i)), ...rows]
}

/** The line a row is listed in; with nothing folded each effect is listed as a whole. */
export type AnimLineOf = (row: number) => Pick<AnimPaneLine, 'from' | 'to'> | undefined

/** The rows an action takes, first to last: the ones in hand, in the lines they are listed in. */
function actedAnimRows(ctx: RowsCtx, rows: readonly number[], lineOf?: AnimLineOf): number[] {
  const line = lineOf ?? ((row: number) => effectSpan(ctx.animations, row))
  const all = rows.flatMap((row) => rowsOf(line(row) ?? { from: row, to: row }))
  return [...new Set(all)].sort((a, b) => a - b)
}

/** The rows the moving block changes places with: the line next to it, whole. None at the end of its list. */
function passedAnimRows(
  page: AnimationItem[],
  rows: readonly number[],
  dir: -1 | 1,
  lineOf?: AnimLineOf,
): number[] {
  const from = rows[0]!
  const to = rows.at(-1)!
  const list = page[from]!.triggerId
  // rows apart from each other, or of two lists, do not move as one
  if (to - from !== rows.length - 1 || rows.some((i) => page[i]!.triggerId !== list)) return []
  const next = dir < 0 ? from - 1 : to + 1
  if (page[next]?.triggerId !== list || !page[next]) return []
  return actedAnimRows({ animations: page, selAnims: [] }, [next], lineOf)
}

/** Whether Move Earlier / Move Later has somewhere to take the rows in hand. */
export function canMoveAnimations(
  ctx: RowsCtx,
  rows: readonly number[],
  dir: -1 | 1,
  lineOf?: AnimLineOf,
): boolean {
  if (!rows.length) return false
  return passedAnimRows(ctx.animations, actedAnimRows(ctx, rows, lineOf), dir, lineOf).length > 0
}

/** Move Earlier / Move Later: the rows in hand change places with the line next to them. */
export function moveAnimations(
  ctx: ActionCtx,
  rows: readonly number[],
  dir: -1 | 1,
  lineOf?: AnimLineOf,
): void {
  if (!rows.length) return
  const moving = actedAnimRows(ctx, rows, lineOf)
  const over = passedAnimRows(ctx.animations, moving, dir, lineOf)
  if (!over.length) return
  const next = [...ctx.animations]
  const passed = next.splice(over[0]!, over.length)
  next.splice(dir < 0 ? moving.at(-1)! - over.length + 1 : moving[0]!, 0, ...passed)
  ctx.setSelAnims((sel) =>
    sel.map((i) =>
      moving.includes(i) ? i + dir * over.length : over.includes(i) ? i - dir * moving.length : i,
    ),
  )
  void commitAnimations(ctx, next)
}

/** Those rows go, and the row that moves up is the picked one when rows of the pane were. */
export function deleteAnimations(
  ctx: ActionCtx,
  rows: readonly number[],
  lineOf?: AnimLineOf,
): void {
  if (!rows.length) return
  const gone = new Set(actedAnimRows(ctx, rows, lineOf))
  const up = Math.min(Math.min(...gone), ctx.animations.length - gone.size - 1)
  ctx.setSelAnims((sel) => (sel.length && up >= 0 ? [up] : []))
  void commitAnimations(
    ctx,
    ctx.animations.filter((_, i) => !gone.has(i)),
  )
}

// ── Animation Painter ───────────────────────────────────────────────────────

/**
 * The animations the painter lays onto a target: the source's effects in their order. One laid
 * out by paragraph is laid out over the target's own; a target without text gets it once.
 * Media commands only reach media.
 */
export function paintedAnimations(
  ctx: SlideCtx,
  picked: AnimationItem[],
  targetId: string,
  targetIsMedia: boolean,
): AnimationItem[] {
  const out: AnimationItem[] = []
  for (let i = 0; i < picked.length;) {
    const { to } = effectSpan(picked, i)
    const steps = picked.slice(i, to + 1)
    i = to + 1
    if (animClassOf(steps[0]!.effect) === 'media' && !targetIsMedia) continue
    // a member's group is the one it came from
    const { groupId: _group, ...first } = steps[0]!
    out.push(...sequenceItems(ctx, { ...first, sourceId: targetId }, animSequenceOf(steps)))
  }
  return out
}

/** What the painter picks up: the animations of the one selected object. */
export function paintableAnimations(
  ctx: SelectionCtx & Pick<ActionCtx, 'animations'>,
): AnimationItem[] {
  const [from, ...more] = animSubjects(ctx)
  return more.length === 0 ? ctx.animations.filter((a) => a.sourceId === from) : []
}

/** Animation painter button: copy the selected element's animations (once = one target, continuous = until Esc). */
export function armAnimPainter(ctx: ActionCtx, mode: 'once' | 'continuous'): void {
  const [src, ...more] = animSubjects(ctx)
  if (src == null || more.length) return
  const items = paintableAnimations(ctx)
  if (!items.length) {
    ctx.setStatus(t('appStatusAnimPainterNone'))
    return
  }
  ctx.setAnimPainter({ slideIndex: ctx.current, sourceId: src, items, mode })
  ctx.setStatus(t(mode === 'once' ? 'appStatusAnimPainterOnce' : 'appStatusAnimPainterContinuous'))
}

/** Painter click on an element: replace its animations with the copied ones, appended to the end of the sequence (PowerPoint). */
export async function paintAnimationsOnto(ctx: ActionCtx, clickedId: string): Promise<void> {
  const painter = ctx.animPainter
  if (!painter) return
  const targetId = animSubjectOf(ctx, clickedId)
  if (painter.slideIndex === ctx.current && targetId === painter.sourceId) return
  const node = findOnSlide(nodesOf(ctx), targetId)?.node
  if (!node) return
  const copies = paintedAnimations(
    ctx,
    painter.items,
    targetId,
    node.type === 'picture' && !!node.media,
  )
  if (!copies.length) return
  ctx.setSelAnims([])
  await commitAnimations(ctx, [...ctx.animations.filter((a) => a.sourceId !== targetId), ...copies])
  if (painter.mode === 'once') {
    ctx.setAnimPainter(null)
    ctx.setStatus(t('appStatusAnimPainted'))
  }
}
