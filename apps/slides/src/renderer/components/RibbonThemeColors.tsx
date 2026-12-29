/** Design > Colors: the sets of theme colors, those the user made first. */
import { useI18n } from '../i18n/locale'
import { sameColors, type ThemeScheme } from '../theme-schemes'
import type { ThemeColorsRibbon } from '../use-theme-colors'
import { IconThemeColors } from './icons'
import { BIG, type RibbonTabCtx } from './ribbon-shared'
import { DropButton } from './RibbonPictureTab'
import { VariantSwatch } from './VariantSwatch'

export function RibbonThemeColors({
  rb,
  colors,
  nameOf,
}: {
  rb: RibbonTabCtx
  colors: ThemeColorsRibbon
  /** what a set that comes with the app is called here */
  nameOf: (name: string) => string
}) {
  const { t } = useI18n()
  const { scheme, own, builtin } = colors
  const done = () => rb.setInsertDrop(null)
  const row = (set: ThemeScheme, label: string, mine: boolean) => (
    <div key={`${mine}${set.name}`} className="rb-scheme-row">
      <button
        type="button"
        className={scheme && sameColors(set, scheme) ? 'active' : ''}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          done()
          colors.apply(set)
        }}
      >
        <VariantSwatch scheme={set} />
        <span>{label}</span>
      </button>
      {mine && (
        <button
          type="button"
          className="rb-scheme-remove"
          aria-label={t('ribbonTcRemove', { name: label })}
          data-tip={t('ribbonTcRemove', { name: label })}
          onClick={() => colors.forget(set.name)}
        >
          ×
        </button>
      )}
    </div>
  )
  return (
    <DropButton
      rb={rb}
      dropKey="themeColors"
      label={t('ribbonThemeColorsSection')}
      tip={t('ribbonTcTip')}
      icon={<IconThemeColors size={BIG} />}
      disabled={!scheme}
      panelClass="rb-drop rb-menu rb-schemes"
    >
      {own.length > 0 && <div className="rb-drop-title">{t('ribbonTcOwn')}</div>}
      {own.map((set) => row(set, set.name, true))}
      <div className="rb-drop-title">{t('ribbonTcBuiltin')}</div>
      {builtin.map((set) => row(set, nameOf(set.name), false))}
      <div className="rb-menu-sep" />
      <button
        type="button"
        onClick={() => {
          done()
          colors.customize()
        }}
      >
        {t('ribbonTcCustomize')}
      </button>
    </DropButton>
  )
}
