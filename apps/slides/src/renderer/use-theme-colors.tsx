/** The colors of the deck's theme: the grid of the pickers, and Design > Colors. */
import { useEffect, useMemo, useState, type ReactNode, type RefObject } from 'react'
import type { RenderSlide } from '@genoffice/pptx-render'
import type { ThemePaletteCell } from '@genoffice/ui'
import type { ActionCtx } from './action-context'
import { ThemeColorsDialog } from './components/ThemeColorsDialog'
import { useI18n } from './i18n/locale'
import { applyThemeColors } from './style-actions'
import {
  BUILTIN_SCHEMES,
  forgetScheme,
  keepScheme,
  ownSchemes,
  type ThemeScheme,
} from './theme-schemes'

/** What the Design tab needs of it */
export interface ThemeColorsRibbon {
  /** the deck's own; null until it is known, or when its theme has none */
  scheme: ThemeScheme | null
  builtin: readonly ThemeScheme[]
  own: readonly ThemeScheme[]
  apply: (scheme: ThemeScheme) => void
  forget: (name: string) => void
  /** opens Customize Colors */
  customize: () => void
}

export function useThemeColors({
  ctxRef,
  slides,
  current,
}: {
  ctxRef: RefObject<ActionCtx>
  slides: RenderSlide[]
  current: number
}): {
  palette: ThemePaletteCell[][] | null
  ribbon: ThemeColorsRibbon
  dialogs: ReactNode
} {
  const { t } = useI18n()
  const [palette, setPalette] = useState<ThemePaletteCell[][] | null>(null)
  const [scheme, setScheme] = useState<ThemeScheme | null>(null)
  const [own, setOwn] = useState(ownSchemes)
  const [open, setOpen] = useState(false)

  // any change of the deck can be one of its theme: a set of colors, a theme, an undo of either
  useEffect(() => {
    let live = true
    const same =
      <T,>(now: T) =>
      (was: T) =>
        JSON.stringify(was) === JSON.stringify(now) ? was : now
    void window.slidesApi.getThemeColors().then((r) => live && setScheme(same(r)))
    void window.slidesApi.getThemePalette(current).then((r) => live && setPalette(same(r)))
    return () => {
      live = false
    }
  }, [slides, current])

  const ribbon = useMemo(
    (): ThemeColorsRibbon => ({
      scheme,
      builtin: BUILTIN_SCHEMES,
      own,
      apply: (picked) => void applyThemeColors(ctxRef.current, picked),
      forget: (name) => {
        forgetScheme(name)
        setOwn(ownSchemes())
      },
      customize: () => setOpen(true),
    }),
    [scheme, own, ctxRef],
  )

  const nextName = () => {
    for (let n = 1; ; n++) {
      const name = t('ribbonTcDefaultName', { n })
      if (!own.some((s) => s.name === name)) return name
    }
  }
  const dialogs = open && scheme && (
    <ThemeColorsDialog
      from={scheme}
      name={nextName()}
      onClose={() => setOpen(false)}
      onSave={(made) => {
        setOpen(false)
        keepScheme(made)
        setOwn(ownSchemes())
        void applyThemeColors(ctxRef.current, made)
      }}
    />
  )
  return { palette, ribbon, dialogs }
}
