/**
 * Review > Compare: another deck beside this one. The list is read anew after every edit, so it
 * always says what is still not the same; what is taken over is one step to undo.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import type { DeckComparison, SlideComparison } from '@genoffice/pptx-engine'
import type { SlidePick } from '@genoffice/pptx-ops'
import type { RenderSlide } from '@genoffice/pptx-render'
import type { CompareOpened, CompareTakeOp } from '../shared/ipc'
import { mergeSlideUpdate } from '../shared/slide-update'
import type { ActionCtx } from './action-context'
import { flushActiveEdit } from './active-edit'
import { ComparePane } from './components/ComparePane'
import { t } from './i18n/locale'

/** Edits that follow each other closely are compared once */
const SETTLED_MS = 250

export const isChanged = (s: SlideComparison): boolean =>
  !!s.moved ||
  s.mine === undefined ||
  s.other === undefined ||
  s.objects.length > 0 ||
  s.aspects.length > 0

export function useCompare({
  ctxRef,
  slides,
  current,
  shown,
  version,
}: {
  ctxRef: RefObject<ActionCtx>
  slides: RenderSlide[]
  current: number
  /** The pane is not behind another one */
  shown: boolean
  /** Changes with what is not in the drawn slides: notes, comments, animations */
  version: unknown
}): {
  pane: ReactNode
  /** There is a deck to compare with */
  on: boolean
  /** Asks for the file */
  start: () => Promise<boolean>
  /** Compares with an earlier version */
  startWith: (bytes: Uint8Array, name: string) => Promise<boolean>
  end: () => void
  /** The slide of the other deck in the pane, whose pictures are to be loaded */
  theirs: RenderSlide | null
} {
  const [name, setName] = useState<string | null>(null)
  const [found, setFound] = useState<DeckComparison | null>(null)
  const [theirs, setTheirs] = useState<{ index: number; slide: RenderSlide } | null>(null)
  // a slide this deck does not have has no place on the canvas: it is picked in the pane
  const [picked, setPicked] = useState<number | null>(null)
  const [reads, setReads] = useState(0)
  /** The first list is there: from then on edits are waited for */
  const settled = useRef(false)
  useEffect(() => setPicked(null), [current])

  useEffect(() => {
    if (name === null || !shown) return
    let live = true
    const timer = setTimeout(
      () =>
        void window.slidesApi.compareRead().then((c) => {
          if (!live) return
          settled.current = true
          setFound(c)
        }),
      settled.current ? SETTLED_MS : 0,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [name, shown, slides, version, reads])

  const end = useCallback(() => {
    setName(null)
    setFound(null)
    setTheirs(null)
    setPicked(null)
    void window.slidesApi.compareEnd()
  }, [])

  const begin = useCallback(
    async (open: () => Promise<CompareOpened | null>) => {
      await flushActiveEdit(ctxRef.current)
      const r = await open()
      if (r?.failed) ctxRef.current.setStatus(t('paneCmpFailed', { name: r.name }))
      if (!r || r.failed) return false
      settled.current = false
      setFound(null)
      setTheirs(null)
      setPicked(null)
      setName(r.name)
      setReads((n) => n + 1)
      return true
    },
    [ctxRef],
  )
  const start = useCallback(() => begin(() => window.slidesApi.comparePick()), [begin])
  const startWith = useCallback(
    (bytes: Uint8Array, version: string) =>
      begin(() => window.slidesApi.compareBytes(bytes, version)),
    [begin],
  )

  const list = found?.slides
  const at = useMemo(
    () => list?.findIndex((s) => (picked === null ? s.mine === current : s.other === picked)) ?? -1,
    [list, picked, current],
  )
  const there = list?.[at]?.other
  useEffect(() => {
    if (there === undefined) return setTheirs(null)
    let live = true
    void window.slidesApi
      .compareSlide(there)
      .then((slide) => live && setTheirs(slide && { index: there, slide }))
    return () => {
      live = false
    }
  }, [there, name, reads])

  const show = useCallback(
    (to: number) => {
      const s = list?.[to]
      if (!s) return
      const ctx = ctxRef.current
      if (s.mine === undefined) return setPicked(s.other!)
      setPicked(null)
      void flushActiveEdit(ctx).then(() => {
        ctxRef.current.setCurrent(s.mine!)
        ctxRef.current.setSelectedIds([])
      })
    },
    [list, ctxRef],
  )

  const take = useCallback(
    async (op: CompareTakeOp) => {
      await flushActiveEdit(ctxRef.current)
      await ctxRef.current.flushNotes()
      const r = await window.slidesApi.compareTake(op)
      if (!r) {
        ctxRef.current.setStatus(t('paneCmpStale'))
        setReads((n) => n + 1)
        return
      }
      const ctx = ctxRef.current
      const was = ctx.slides[ctx.current]?.partPath
      const now = mergeSlideUpdate(ctx.slides, r)
      const kept = r.order.indexOf(was ?? '')
      const fresh = now.findIndex((s) => !ctx.slides.some((o) => o.partPath === s.partPath))
      // one slide that came is looked at; otherwise the one in view stays in view
      const one = !op.all && op.wanted.length === 1 && picked !== null && fresh >= 0
      ctx.applyDeck(now, one ? fresh : kept >= 0 ? kept : Math.min(ctx.current, now.length - 1))
      ctx.setSections(r.sections)
      setPicked(null)
    },
    [picked, ctxRef],
  )

  const pane =
    name === null ? null : (
      <ComparePane
        name={name}
        found={found}
        at={at}
        theirs={theirs && theirs.index === there ? theirs.slide : null}
        images={ctxRef.current?.images ?? new Map()}
        onShow={show}
        onSelect={(id) => ctxRef.current.setSelectedIds([id])}
        onTake={(wanted: SlidePick[]) => void take({ wanted })}
        onTakeAll={() => void take({ all: true })}
        onOther={() => void start()}
        onClose={end}
      />
    )
  return { pane, on: name !== null, start, startWith, end, theirs: theirs?.slide ?? null }
}
