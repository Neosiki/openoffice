/** The color of a shape on a master, picked where its menu was: the theme's colors come first there. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ColorPicker,
  ColorPickerThemeContext,
  type ThemeColorPick,
  type ThemePaletteCell,
} from '@genoffice/ui'
import { armColorInput } from '../color-input'
import { useEscOverlay } from '../esc-overlay'
import { useI18n } from '../i18n/locale'

export function MasterColorPop({
  at,
  palette,
  onPick,
  onClose,
}: {
  at: { x: number; y: number }
  palette: ThemePaletteCell[][] | null
  onPick: (hex: string, theme?: ThemeColorPick) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const ref = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState({ left: at.x, top: at.y })
  useEscOverlay(true)
  // inside the window, whichever corner the menu was opened in
  useLayoutEffect(() => {
    const { width, height } = ref.current!.getBoundingClientRect()
    setPlace({
      left: Math.max(8, Math.min(at.x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(at.y, window.innerHeight - height - 8)),
    })
  }, [at.x, at.y])
  useEffect(() => {
    const down = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onClose()
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', key, true)
    }
  }, [onClose])
  return (
    <ColorPickerThemeContext.Provider value={palette}>
      <div ref={ref} className="master-color-pop" style={place}>
        <ColorPicker
          strings={{
            themeColors: t('ribbonThemeColorsSection'),
            standardColors: t('ribbonStandardColors'),
            moreColors: t('ribbonMoreColors'),
            eyedropper: t('ribbonEyedropper'),
          }}
          moreInputProps={{
            onPointerDown: (e) => armColorInput(e.currentTarget),
            onChange: (e) => onPick(e.currentTarget.value.toUpperCase()),
          }}
          onPick={(hex, theme) => {
            if (hex) onPick(hex, theme)
            onClose()
          }}
        />
      </div>
    </ColorPickerThemeContext.Provider>
  )
}
