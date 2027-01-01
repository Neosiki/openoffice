import type { Lang } from '@genoffice/i18n'

import { IconChevronDown, IconChevronRight } from './icons'
import { fontWeightsLabel } from './strings-font-weights'

/**
 * The button at the end of a font's row that lists its weights below it. It does not take the
 * focus, so the text the font is for stays selected. Styles: dropdown.css.
 */
export function FontWeightToggle({
  family,
  open,
  lang,
  onToggle,
}: {
  family: string
  open: boolean
  lang: Lang
  onToggle: () => void
}) {
  const label = `${family}: ${fontWeightsLabel(lang)}`
  return (
    <button
      type="button"
      className="gs-font-weights"
      aria-label={label}
      aria-expanded={open}
      onMouseDown={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
      onClick={(e) => {
        e.stopPropagation()
        onToggle()
      }}
    >
      {open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
    </button>
  )
}
