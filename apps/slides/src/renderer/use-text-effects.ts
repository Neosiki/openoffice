/** Text Effects of the ribbon: which shapes hold text to change, and the requests. */
import { useEffect, useMemo, useState } from 'react'
import type { RenderNode, ShapeRenderNode } from '@genoffice/pptx-render'
import type { ElementTarget, SetTextEffectsOp, TextEffectsPatch } from '../shared/ipc'
import type { ActionCtx } from './action-context'
import { editCommitted, flushActiveEdit } from './active-edit'
import { accentColors, type EffectPick } from './effect-presets'
import { rememberRepeat } from './repeat-action'
import { selectionTargets } from './selection-targets'

type Sel = Pick<ActionCtx, 'selectedIds' | 'findNodeCtx'>

const holdsText = (n: RenderNode): boolean =>
  (n.type === 'shape' || n.type === 'text') &&
  !(n as ShapeRenderNode).line &&
  !!(n as ShapeRenderNode).text?.lines.some((l) => l.runs.some((r) => !r.isBullet))

/** The shapes and text boxes that hold text, those of a selected group as well */
export const textEffectTargets = (ctx: Sel): ElementTarget[] => selectionTargets(ctx, holdsText)

/** What of a gallery pick goes to text */
export function textEffectsOf(pick: EffectPick): TextEffectsPatch {
  const { shadow, glow, reflection, warp, camera, bevel, extrusion } = pick
  const all = { shadow, glow, reflection, warp, camera, bevel, extrusion }
  return Object.fromEntries(
    Object.entries(all).filter(([, v]) => v !== undefined),
  ) as TextEffectsPatch
}

export interface TextEffectsRibbon {
  enabled: boolean
  /** colours of the accents, for the glows */
  accents: readonly string[]
  apply: (pick: EffectPick) => void
  outline: (outline: { color?: string; widthEmu?: number } | null) => void
}

export function useTextEffects(
  ctxRef: { current: ActionCtx },
  view: Pick<ActionCtx, 'slide' | 'selectedIds' | 'findNodeCtx'>,
): TextEffectsRibbon {
  const { slide, selectedIds, findNodeCtx } = view
  const [accents, setAccents] = useState<readonly string[]>(() => accentColors(null))
  const enabled = useMemo(
    () => textEffectTargets({ selectedIds, findNodeCtx }).length > 0,
    [selectedIds, findNodeCtx],
  )
  // the colours of the deck's theme; read again on every slide, they may change
  useEffect(() => {
    if (!enabled) return
    let stale = false
    void window.slidesApi.getThemeColors().then((scheme) => {
      if (!stale) setAccents(accentColors(scheme))
    })
    return () => {
      stale = true
    }
  }, [enabled, slide])

  const send = async (change: Pick<SetTextEffectsOp, 'effects' | 'outline'>) => {
    await flushActiveEdit(ctxRef.current)
    await editCommitted(ctxRef.current)
    const run = async (ctx: ActionCtx) => {
      const targets = textEffectTargets(ctx)
      if (!targets.length) return
      const slideIndex = ctx.current
      const r = await window.slidesApi.setTextEffects({ slideIndex, targets, ...change })
      if (r) ctx.applySlide(slideIndex, r)
    }
    rememberRepeat(run)
    await run(ctxRef.current)
  }

  return {
    enabled,
    accents,
    apply: (pick) => void send({ effects: textEffectsOf(pick) }),
    outline: (outline) => void send({ outline }),
  }
}
