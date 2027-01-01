/** The fonts of the ribbon's list, as the options of a drop-down in a dialog. */
import { useEffect, useMemo } from 'react'
import { familiesAndWeights, splitHangulFamilies, type DropdownOption } from '@genoffice/ui'
import { FONT_FAMILIES } from './components/ribbon-shared'
import { useI18n } from './i18n/locale'
import { pickerFontSections, useSystemFontFamilies } from './system-fonts'

export function useFontOptions({
  shown,
  hangulFirst = false,
  only,
}: {
  /** the font in use, listed even when the machine lacks it */
  shown?: string
  hangulFirst?: boolean
  /** list these and no others */
  only?: readonly string[]
}): DropdownOption[] {
  const { lang } = useI18n()
  const { families, info, load } = useSystemFontFamilies()
  useEffect(load, [load])
  return useMemo(() => {
    const { builtin, system } = pickerFontSections(FONT_FAMILIES, families)
    const all = [...builtin, ...system]
    const { hangul, other } = splitHangulFamilies(all, info)
    const names =
      only ?? familiesAndWeights(hangulFirst && hangul.length ? [...hangul, ...other] : all, info)
    return (shown && !names.includes(shown) ? [shown, ...names] : names).map((value) => {
      const ko = lang === 'ko' ? info?.get(value)?.ko : undefined
      if (!ko) return { value, label: value }
      const render = (
        <span className="dlg-font-name">
          {value}
          <span>{ko}</span>
        </span>
      )
      return { value, label: value, render }
    })
  }, [families, info, shown, hangulFirst, only, lang])
}
