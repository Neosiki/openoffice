import { recordedSlides } from './narration/encode'
import type { NarrationTake } from './narration/use-recording'
import { mergeSlideUpdate } from '../shared/slide-update'
/**
 * Slide-show tab actions extracted from App.tsx: starting shows,
 * presenter view, custom shows, rehearsal timings, and hiding slides.
 * Functions take the ActionCtx built fresh per call.
 */
import type { ActionCtx, PresenterState } from './action-context'
import { t } from './i18n/locale'
import { inkmlPart } from './ink'
import { showSetupOf, type ShowSetup } from './show-auto-advance'
import { editorStrokes, inkObjectsOf, type ShowInk } from './show-ink'
import { fromStoredShows, showStart, toStoredShows, type CustomShow } from './slideshow-utils'

/** Instant black curtain under the upcoming show (body::after overlay): painted on the
 *  very next frame after the click, it hides the React mount + window-snap latency.
 *  SlideShowView lifts it once the show is revealed (and on unmount, for early exits). */
export function dropShowCurtain(): void {
  document.body.classList.add('show-curtain')
}
export function liftShowCurtain(): void {
  document.body.classList.remove('show-curtain')
}

/** Where a show starts and what it plays, by Set Up Show: its range, or the custom show it names. */
function showPlan(ctx: ActionCtx, fromStart: boolean): PresenterState {
  const { range, customShow } = ctx.showSetup
  const named = ctx.customShows.find((s) => s.id === String(customShow))?.slideIndices
  return showStart(ctx.slides, ctx.current, fromStart, range, named)
}

/** Clears the way for a show; false when there is nothing to play or one is on. */
function readyForShow(ctx: ActionCtx): boolean {
  if (ctx.slides.length === 0 || ctx.slideShow || ctx.presenter) return false
  dropShowCurtain()
  ctx.setEditing(null)
  ctx.setCtxMenu(null)
  return true
}

export function startSlideShow(ctx: ActionCtx, fromStart: boolean): void {
  if (readyForShow(ctx)) ctx.setSlideShow(showPlan(ctx, fromStart))
}

export function exitSlideShow(ctx: ActionCtx, lastIndex: number, ink?: ShowInk): void {
  ctx.setSlideShow(null)
  ctx.setCurrent(lastIndex)
  if (ink) void keepShowInk(ctx, ink)
}

/**
 * Keep at the end of a show: the strokes of each slide go onto it as ink objects, the way
 * PowerPoint stores them, all in one undo step.
 */
export async function keepShowInk(ctx: ActionCtx, ink: ShowInk): Promise<void> {
  const width = ctx.slides[0]?.widthPx
  const slides = Object.entries(ink).flatMap(([index, strokes]) => {
    const slide = ctx.slides[Number(index)]
    if (!slide) return []
    return inkObjectsOf(strokes).map((kept) => ({
      slideIndex: Number(index),
      ink: inkmlPart(
        editorStrokes(kept, slide.widthPx, slide.heightPx),
        kept.map((s) => s.at),
      ),
    }))
  })
  if (!width || !slides.length) return
  const updated = await window.slidesApi.addInkToSlides({ fitWidthPx: width, slides })
  if (!updated) return
  ctx.setSlides(updated)
  ctx.setDirty(true)
}

/** Set Up Show, from its dialog or the ribbon's check boxes */
export async function applyShowSetup(ctx: ActionCtx, next: ShowSetup): Promise<void> {
  ctx.setShowSetup(next)
  const { everySec: _session, ...file } = next
  if (await window.slidesApi.setShowSetup(file)) ctx.setDirty(true)
}

/**
 * Writes the Custom Shows dialog's list into the file when it differs from `inFile`, what the
 * file has: one undo step for everything done in the dialog.
 */
export async function commitCustomShows(
  ctx: ActionCtx,
  shows: readonly CustomShow[],
  inFile: { current: string },
): Promise<void> {
  const stored = toStoredShows(shows, ctx.slides.length, (n) => t('paneCsdDefaultName', { n }))
  const json = JSON.stringify(stored)
  if (json !== inFile.current) {
    if (!(await window.slidesApi.setCustomShows(stored))) return
    inFile.current = json
    ctx.setDirty(true)
    // shows made before they were kept in the file lived here
    if (ctx.path) localStorage.removeItem(`ai-slides-custom-shows:${ctx.path}`)
    // a show taken away is no longer the one Set Up Show names
    const file = await window.slidesApi.getShowSetup()
    ctx.setShowSetup((now) => showSetupOf(file, now.everySec))
  }
  ctx.setCustomShows(fromStoredShows(stored))
}

/** Play a custom show: only its included slides (filtering out-of-range indexes stale after deletions) */
export function playCustomShow(ctx: ActionCtx, show: CustomShow): void {
  if (ctx.slideShow || ctx.presenter) return
  const order = show.slideIndices.filter((i) => i >= 0 && i < ctx.slides.length)
  if (order.length === 0) {
    ctx.setStatus(t('appStatusCustomShowEmpty'))
    return
  }
  ctx.setCustomShowDlgOpen(false)
  if (readyForShow(ctx)) ctx.setSlideShow(showStart(ctx.slides, order[0]!, true, null, order))
}

/** Rehearsal timing: show from the start and record each slide's dwell time */
export function startRehearseShow(ctx: ActionCtx): void {
  if (readyForShow(ctx)) ctx.setSlideShow({ ...showPlan(ctx, true), rehearse: true })
}

/** Rehearsal ended: stash per-slide seconds; after exiting the show, prompt "save?" */
export function onRehearseDone(ctx: ActionCtx, perPageSec: number[]): void {
  if (perPageSec.some((s) => s > 0)) ctx.setPendingRehearse(perPageSec)
}

/** Save rehearsal timings: write each slide's dwell seconds as auto-advance times (<p:transition advTm>, milliseconds) */
export async function saveRehearseTimings(ctx: ActionCtx): Promise<void> {
  if (!ctx.pendingRehearse) return
  const times = ctx.pendingRehearse
    .map((sec, i) => ({ slideIndex: i, ms: sec * 1000 }))
    .filter((t) => t.ms > 0)
  ctx.setPendingRehearse(null)
  const ok = await window.slidesApi.setAdvanceTimes({ times })
  if (ok) {
    ctx.setDirty(true)
    ctx.setStatus(t('appStatusRehearseSaved', { count: times.length }))
  }
}

/** Slide Show > Record: the show, with what is said over each slide and how long it stays up */
export function startRecordShow(ctx: ActionCtx, fromStart: boolean): void {
  if (readyForShow(ctx)) ctx.setSlideShow({ ...showPlan(ctx, fromStart), record: true })
}

/** Recording ended: once the microphone stops, prompt "keep the recording?" */
export function onRecordDone(ctx: ActionCtx, take: Promise<NarrationTake | null>): void {
  void take.then((recorded) => {
    if (recorded && recorded.endMs > 0) ctx.setPendingRecording(recorded)
  })
}

/** Keep the recording: each recorded slide gets its narration and its time as advance time */
export async function saveRecording(ctx: ActionCtx): Promise<void> {
  const take = ctx.pendingRecording
  if (!take) return
  ctx.setPendingRecording(null)
  try {
    const slides = await recordedSlides(take.audio, take.marks, take.endMs)
    const all = slides.length > 0 ? await window.slidesApi.saveRecording({ slides }) : null
    if (!all) throw new Error('the recording was not saved')
    ctx.setSlides(all)
    ctx.setDirty(true)
    ctx.setStatus(t('appStatusRecordSaved', { count: slides.length }))
    // keeping a recording turns narration and timings on in the deck's show setup
    const file = await window.slidesApi.getShowSetup()
    ctx.setShowSetup((now) => showSetupOf(file, now.everySec))
  } catch {
    ctx.setStatus(t('appStatusRecordFailed'))
  }
}

export async function clearNarration(ctx: ActionCtx, all: boolean): Promise<void> {
  const indexes = all ? ctx.slides.map((_, i) => i) : [ctx.current]
  const updated = await window.slidesApi.clearNarration(indexes)
  if (!updated) return
  ctx.setSlides(updated)
  ctx.setDirty(true)
  ctx.setStatus(t('appStatusNarrationCleared'))
}

/** Presenter view, entry aligned with the show */
export function startPresenterView(ctx: ActionCtx, fromStart: boolean): void {
  if (readyForShow(ctx)) ctx.setPresenter(showPlan(ctx, fromStart))
}

export function exitPresenterView(ctx: ActionCtx, lastIndex: number, ink?: ShowInk): void {
  ctx.setPresenter(null)
  ctx.setCurrent(lastIndex)
  if (ink) void keepShowInk(ctx, ink)
}

/** The show goes on in the other view from the slide on screen, with the slides it was playing */
const goingOn = (lastIndex: number, now: PresenterState | null): PresenterState => ({
  startAt: lastIndex,
  ...(now?.customOrder?.includes(lastIndex) ? { customOrder: now.customOrder } : {}),
})

/** "Switch to normal show" inside presenter view: seamlessly turns into a full-screen show in this window */
export function switchPresenterToShow(ctx: ActionCtx, lastIndex: number, ink?: ShowInk): void {
  ctx.setPresenter(null)
  ctx.setCurrent(lastIndex)
  ctx.setSlideShow(goingOn(lastIndex, ctx.presenter))
  if (ink) void keepShowInk(ctx, ink)
}

/** "Presenter View" in the menu of the full-screen show */
export function switchShowToPresenter(ctx: ActionCtx, lastIndex: number, ink?: ShowInk): void {
  ctx.setSlideShow(null)
  ctx.setCurrent(lastIndex)
  ctx.setPresenter(goingOn(lastIndex, ctx.slideShow))
  if (ink) void keepShowInk(ctx, ink)
}

/** Hide/unhide a thumbnail selection as one undo step; the selection stays put */
export async function setSlidesHidden(
  ctx: ActionCtx,
  indexes: number[],
  hidden: boolean,
): Promise<void> {
  const sel = [...new Set(indexes)].filter((i) => ctx.slides[i])
  if (!sel.length) return
  const r = await window.slidesApi.setSlidesHidden({ slideIndexes: sel, hidden })
  if (!r) return
  ctx.setSlides((current) => mergeSlideUpdate(current, r))
  ctx.setDirty(true)
  if (sel.length === 1) {
    const page = sel[0]! + 1
    ctx.setStatus(
      hidden ? t('appStatusSlideHidden', { page }) : t('appStatusSlideUnhidden', { page }),
    )
  } else {
    const count = sel.length
    ctx.setStatus(
      hidden ? t('appStatusSlidesHidden', { count }) : t('appStatusSlidesUnhidden', { count }),
    )
  }
}
