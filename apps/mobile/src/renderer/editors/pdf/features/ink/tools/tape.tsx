// Ink tool module "tape": [Tape], strips over what is to be recalled (features/ink/tape). A drag lays
// a strip, a tap picks one (color, delete; the lasso moves it), [Tape] again opens its window. While
// reading, a press lifts a strip and the eye on the floating row lifts them all. Tape hides and
// removes nothing: what is under it stays in the file.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { iconPx } from '../../../../../ds'
import { cssRgb } from '../../../../../../../../pdf/src/renderer/DrawLayer'
import { pdfRectToCss } from '../../../../../../../../pdf/src/renderer/annotations'
import type { PdfRect } from '../../../../../../../../pdf/src/shared/saved-annots'
import type { EditorQuickActionItem } from '../../../../../shell/EditorShell'
import { useBackLayer } from '../../../../../shell/backStack'
import { fingerDrawsWith } from '../../../../shared/penInput'
import { useNamesOwnKey } from '../../../edit/useOwnNames'
import type { PdfFeatureContext, PdfFeaturePage } from '../../../edit/types'
import type { Rgb } from '../../draw/drawGeometry'
import { IconLassoDelete } from '../lasso/icons'
import {
  lassoSelection,
  planDelete,
  planRestyle,
  selectedAfter,
  type LassoPage,
  type LassoPlan,
} from '../lasso/lassoModel'
import { savedInkStoreFor, useInkLayer, type InkStrokeItem } from '../layer'
import { MarkMenu } from '../MarkMenu'
import { IconTapeCover, IconTapeShow } from '../tape/icons'
import { liftedTapeOf, useLiftedTape } from '../tape/liftedTape'
import { savedTapesOf } from '../tape/savedTapes'
import { TapeLayLayer } from '../tape/TapeLayLayer'
import { isLifted, liftAll, tapeAt, tapeKey, toggleTape } from '../tape/tapeModel'
import { TapeColors, TapePanel } from '../tape/TapePanel'
import { stripRect, TapeStrips } from '../tape/TapeStrips'
import type { InkToolChrome, InkToolModule } from '../types'

interface Picked {
  readonly pageIndex: number
  readonly key: string
}

const isStrip = (item: InkStrokeItem) => item.kind === 'tape'

function useTape(ctx: PdfFeatureContext): InkToolChrome {
  const { model, services, edits, ink, t, editing } = ctx
  const on = editing && ctx.activeTool === 'tape'
  const layer = useInkLayer(ctx)
  const lifted = useLiftedTape(services)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [recoloring, setRecoloring] = useState(false)

  // the file is read when it has tape, or when the tool may pick and take off what it has
  const named = useNamesOwnKey(model, 'tape')
  const wanted = on || named
  useEffect(() => {
    if (wanted) layer.readSaved([0])
  }, [wanted, layer])

  const { byPage, hidden } = savedTapesOf(
    savedInkStoreFor(model, services.engine),
    model.pages.length,
  )
  const strips = useMemo(() => {
    const pages = new Set(byPage.keys())
    for (const { input } of edits.drawings) if (input.kind === 'tape') pages.add(input.pageIndex)
    const all = new Map<number, readonly InkStrokeItem[]>()
    for (const page of [...pages].sort((a, b) => a - b)) {
      const here = edits.deleted.has(page) ? [] : layer.strokesOn(page).filter(isStrip)
      if (here.length > 0) all.set(page, here)
    }
    return all
  }, [byPage, edits.drawings, edits.deleted, layer])
  const every = useMemo(() => [...strips.values()].flat(), [strips])
  const allLifted = every.length > 0 && every.every((s) => isLifted(lifted, tapeKey(s)))

  const toggle = useCallback(
    (key: string) => {
      const store = liftedTapeOf(services)
      store.set(toggleTape(store.get(), key))
    },
    [services],
  )
  const toggleAll = useCallback(
    () => liftedTapeOf(services).set(liftAll(!allLifted)),
    [services, allLifted],
  )

  // ── the picked strip ──────────────────────────────────────────────────────

  const current =
    on && picked ? strips.get(picked.pageIndex)?.find((s) => s.key === picked.key) : undefined
  const unpick = () => {
    setPicked(null)
    setRecoloring(false)
  }
  const stale = picked !== null && !current
  useEffect(() => {
    if (!stale) return
    setPicked(null)
    setRecoloring(false)
  }, [stale])
  useBackLayer(current !== undefined, unpick)
  // the row of colors goes first
  useBackLayer(current !== undefined && recoloring, () => setRecoloring(false))

  const pageOf = (pageIndex: number): LassoPage => ({
    pageIndex,
    geom: ctx.pageGeom(pageIndex),
    strokes: layer.strokesOn(pageIndex),
    boxes: [],
    drawings: edits.drawings,
    annotMoves: edits.annotMoves ?? [],
  })
  const planOn = (pageIndex: number, plan: typeof planDelete, keys: readonly string[]) => {
    const page = pageOf(pageIndex)
    return plan(page, lassoSelection(page, new Set(keys)))
  }
  const run = (plans: readonly LassoPlan[]) => {
    const result = services.dispatch(plans.flatMap((plan) => plan.ops))
    if (result.failures.length === 0) return result
    services.showToast(t('pdfDrawRefused'))
    return null
  }

  const recolor = (color: Rgb) => {
    if (!picked) return
    const plan = planOn(picked.pageIndex, (p, s) => planRestyle(p, s, { color }), [picked.key])
    const result = plan.ops.length > 0 ? run([plan]) : null
    const [key] = result ? selectedAfter(plan, result) : []
    if (key) setPicked({ ...picked, key })
  }
  const remove = () => {
    if (picked) run([planOn(picked.pageIndex, planDelete, [picked.key])])
    unpick()
  }
  const removeAll = () => {
    const free = every.filter((s) => !s.saved?.locked)
    if (free.length === 0) {
      services.showToast(t('pdfAnnotLocked'))
      return
    }
    const plans = [...strips].map(([page, here]) =>
      planOn(
        page,
        planDelete,
        here.map((s) => s.key),
      ),
    )
    if (run(plans)) services.showToast(t('pdfTapeRemoved', { n: free.length }))
  }

  const lay = (pageIndex: number, drawn: PdfRect) => {
    unpick()
    // as fine as the file keeps it, so the strip has one name before and after a save (`tapeKey`)
    const rect = drawn.map((v) => Math.round(v * 100) / 100) as PdfRect
    const drawing = { kind: 'tape' as const, pageIndex, color: [...ink.tapeColor] as Rgb, rect }
    const result = services.dispatch([{ op: 'addDrawing', drawing }])
    if (result.failures.length > 0) {
      services.showToast(t('pdfDrawRefused'))
      return
    }
    // a new strip covers, also while all the others are lifted
    const [x1, y1, x2, y2] = rect
    const key = tapeKey({ pageIndex, points: [x1, y1, x2, y1, x2, y2] })
    if (isLifted(lifted, key)) toggle(key)
  }
  const tap = (pageIndex: number, at: [number, number]) => {
    const strip = tapeAt(strips.get(pageIndex) ?? [], at)
    setRecoloring(false)
    setPicked(null)
    if (!strip) return
    if (strip.saved?.locked) services.showToast(t('pdfAnnotLocked'))
    else setPicked({ pageIndex, key: strip.key })
  }

  // ── what it adds ──────────────────────────────────────────────────────────

  const eye = (): EditorQuickActionItem[] | undefined => {
    if (editing || every.length === 0) return undefined
    const Icon = allLifted ? IconTapeCover : IconTapeShow
    return [
      {
        id: 'pdfTape',
        label: t(allLifted ? 'pdfTapeCoverAll' : 'pdfTapeShowAll'),
        icon: <Icon size={iconPx('m')} />,
        onPress: toggleAll,
        testId: 'pdf-tape-eye',
      },
    ]
  }

  const read = layer.savedOn(0) !== undefined
  if (!on && strips.size === 0) return hidden.size > 0 ? { hiddenAnnotIds: hidden } : {}
  return {
    hiddenAnnotIds: hidden.size > 0 ? hidden : undefined,
    viewTools: eye(),
    blocksTextSelection: on || undefined,
    toolPanel: on ? (
      <TapePanel
        t={t}
        color={ink.tapeColor}
        onColor={ink.setTapeColor}
        allLifted={allLifted}
        count={every.length}
        onToggleAll={toggleAll}
        onRemoveAll={read ? removeAll : null}
      />
    ) : undefined,
    renderPageOverlay: (page: PdfFeaturePage) => {
      const { pageIndex } = page
      const here = strips.get(pageIndex)
      const mine = current && picked?.pageIndex === pageIndex ? current : null
      const box = mine && pdfRectToCss(page.geom, stripRect(mine), page.scale)
      return (
        <>
          {on && !edits.deleted.has(pageIndex) && (
            <TapeLayLayer
              page={page}
              model={model}
              color={ink.tapeColor}
              fingerDraws={fingerDrawsWith(ink.penPrefs)}
              router={ink.router}
              onLay={lay}
              onTap={tap}
            />
          )}
          {here && (
            <TapeStrips
              page={page}
              strips={here}
              lifted={lifted}
              t={t}
              onToggle={editing ? undefined : toggle}
              picked={mine?.key}
              low={editing && (ctx.activeTool === 'lasso' || ctx.activeTool === 'picture')}
            />
          )}
          {mine && box && (
            <MarkMenu
              label={t('pdfTapeTool')}
              page={page}
              anchor={{
                left: box.left,
                top: box.top,
                right: box.left + box.width,
                bottom: box.top + box.height,
              }}
              testId="pdf-tape-menu"
              items={[
                {
                  id: 'color',
                  label: t('pdfInkColor'),
                  icon: (
                    <span
                      className="m-pdf-lasso-color-dot"
                      style={{ background: cssRgb(mine.color) }}
                    />
                  ),
                  onPress: () => setRecoloring((open) => !open),
                  expanded: recoloring,
                },
                {
                  id: 'delete',
                  label: t('pdfInkLassoDelete'),
                  icon: <IconLassoDelete size={iconPx('m')} />,
                  onPress: remove,
                },
              ]}
              fold={recoloring && <TapeColors t={t} color={mine.color} onColor={recolor} />}
            />
          )}
        </>
      )
    },
  }
}

export const tapeModule: InkToolModule = { id: 'tape', tool: 'tape', useTool: useTape }
