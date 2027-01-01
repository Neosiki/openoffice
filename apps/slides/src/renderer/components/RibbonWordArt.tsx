/** WordArt Styles of the Shape Format tab: the fill, the outline and the effects of text. */
import { ColorPicker, type ThemeColorPick } from '@genoffice/ui'
import { warpSketch } from '@genoffice/pptx-render'
import { useMemo } from 'react'
import { armColorInput } from '../color-input'
import { textEffectSections, type EffectItem } from '../effect-presets'
import { useI18n } from '../i18n/locale'
import type { TextEffectsRibbon } from '../use-text-effects'
import { IconGlyph } from './icons'
import { Group, type RibbonTabCtx } from './ribbon-shared'
import { EffectsMenu } from './RibbonPictureMenus'
import { DropButton } from './RibbonPictureTab'

const LETTER = 'M 6.2 17.6 L 12 4.4 L 17.8 17.6 M 8.2 13.2 h 7.6'
const GLYPHS = {
  fill: `<path d="M 7.4 15.4 L 12 4.6 L 16.6 15.4 M 9 11.7 h 6"/><path d="M 5 19.3 h 14" stroke-width="2.6"/>`,
  outline:
    '<path d="M 10.4 4.4 h 3.2 L 19 19.4 h -3.5 L 14.4 16 H 9.6 l -1.1 3.4 H 5 z M 10.5 13 h 3 L 12 8.3 z"/>',
  effects: `<path d="${LETTER}"/><path d="M 4.4 20.4 h 15.2" opacity="0.55"/><path d="M 3.4 13.6 L 8 3.6 M 20.6 13.6 L 16 3.6" opacity="0.4"/>`,
}

/** Widths of the line around letters (pt), as the gallery lists them */
const WEIGHTS_PT = [0.25, 0.5, 0.75, 1, 1.5, 2.25, 3]

const WARP_THUMB = { w: 34, h: 22, pad: 5 }

/** What a transform makes of a line of text */
function warpThumb(item: EffectItem) {
  const prst = item.effects.warp?.prst
  if (!prst) return null
  const { w, h, pad } = WARP_THUMB
  return (
    <svg
      width={w + 2 * pad}
      height={h + 2 * pad}
      viewBox={`${-pad} ${-pad} ${w + 2 * pad} ${h + 2 * pad}`}
      aria-hidden="true"
    >
      <path d={warpSketch(prst, w, h)} fill="none" stroke="currentColor" strokeWidth="1" />
    </svg>
  )
}

export function RibbonWordArtGroup({
  rb,
  tools,
  onFill,
}: {
  rb: RibbonTabCtx
  tools: TextEffectsRibbon
  onFill: (hex: string, theme?: ThemeColorPick) => void
}) {
  const { t } = useI18n()
  const { setInsertDrop } = rb
  const { enabled, accents, apply, outline } = tools
  const sections = useMemo(() => textEffectSections(accents), [accents])
  const disabled = !enabled
  const palette = (onPick: (hex: string, theme?: ThemeColorPick) => void) => (
    <ColorPicker
      value={null}
      strings={{
        themeColors: t('ribbonThemeColorsSection'),
        standardColors: t('ribbonStandardColors'),
        moreColors: t('ribbonMoreColors'),
        eyedropper: t('ribbonEyedropper'),
      }}
      onPick={(hex, theme) => {
        if (!hex) return
        setInsertDrop(null)
        onPick(hex, theme)
      }}
      moreInputProps={{
        onPointerDown: (e) => armColorInput(e.currentTarget),
        onChange: (e) => onPick(e.currentTarget.value.toUpperCase()),
      }}
    />
  )
  const line = (change: Parameters<typeof outline>[0]) => () => {
    setInsertDrop(null)
    outline(change)
  }
  return (
    <Group label={t('ribbonGroupWordArt')}>
      <div className="rb-col rb-wordart">
        <DropButton
          rb={rb}
          small
          dropKey="textFill"
          label={t('ribbonTextFill')}
          icon={<IconGlyph body={GLYPHS.fill} />}
          disabled={disabled}
        >
          <div className="rb-color-pop">{palette(onFill)}</div>
        </DropButton>
        <DropButton
          rb={rb}
          small
          dropKey="textOutline"
          label={t('ribbonTextOutline')}
          icon={<IconGlyph body={GLYPHS.outline} />}
          disabled={disabled}
        >
          <div className="rb-menu rb-outline-menu" data-rb-menu="">
            <button onMouseDown={(e) => e.preventDefault()} onClick={line(null)}>
              {t('paneFormatNoOutline')}
            </button>
            <div className="rb-menu-sep" />
            {palette((color) => outline({ color }))}
            <div className="rb-menu-sep" />
            {WEIGHTS_PT.map((pt) => (
              <button
                key={pt}
                onMouseDown={(e) => e.preventDefault()}
                onClick={line({ widthEmu: Math.round(pt * 12700) })}
              >
                {pt} pt
              </button>
            ))}
          </div>
        </DropButton>
        <DropButton
          rb={rb}
          small
          dropKey="textEffects"
          label={t('ribbonTextEffects')}
          icon={<IconGlyph body={GLYPHS.effects} />}
          disabled={disabled}
        >
          <EffectsMenu
            sections={sections}
            thumb={warpThumb}
            onPick={(pick) => {
              setInsertDrop(null)
              apply(pick)
            }}
          />
        </DropButton>
      </div>
    </Group>
  )
}
