/**
 * Picture Format: corrections, colors and artistic effects, the styles, the border and the
 * effects of the pictures picked, their description, order, crop and size.
 */
import { type ReactNode } from 'react'
import { ColorPicker } from '@genoffice/ui'
import type { StrokeEdit } from '../../shared/ipc'
import { armColorInput } from '../color-input'
import { pictureEffectSections } from '../effect-presets'
import type { PictureRibbon } from '../use-picture-tools'
import { IconObjFlipH, IconObjFlipV, IconRemoveBg, IconRotateLeft, IconRotateRight } from './icons'
import {
  BIG,
  Group,
  RbCaret,
  closeSiblingPanels,
  folding,
  type RibbonTabCtx,
} from './ribbon-shared'
import type { InsertDropKey } from './ribbon-shared'
import { PictureIcon, type PictureGlyph } from './picture-icons'
import {
  ArtisticEffectsMenu,
  ChangePictureMenu,
  ColorMenu,
  CorrectionsMenu,
  CropMenu,
  EffectsMenu,
  PictureQualityMenu,
  PictureSizeFields,
  PictureStylesMenu,
  TransparencyMenu,
} from './RibbonPictureMenus'

const ICON = 18
const WEIGHTS = [0.25, 0.5, 0.75, 1, 1.5, 2.25, 3, 4.5, 6]
const DASHES = [
  ['solid', 'ribbonLineSolid'],
  ['dash', 'ribbonLineDash'],
  ['sysDot', 'ribbonLineDot'],
  ['dashDot', 'ribbonLineDashDot'],
] as const

export interface PictureTabProps {
  tools: PictureRibbon
  canCutout: boolean
  onCutout?: () => void
  onReplace?: () => void
  onRotate?: (delta: 90 | -90) => void
  stroke: { color: string; widthPt: number; dashPreset?: string } | null
  onStroke?: (stroke: StrokeEdit | null) => void
  /** a border change that waits for the color picker to settle; `now` sends it at once */
  commitBorder: (patch: Partial<StrokeEdit>, now?: boolean) => void
  /** drops a border change that still waits */
  dropBorder: () => void
}

/** A button with a panel, big or as a row of a stack */
export function DropButton({
  rb,
  dropKey,
  label,
  tip = label,
  icon,
  disabled = false,
  small = false,
  panelClass = 'rb-drop',
  children,
}: {
  rb: RibbonTabCtx
  dropKey: InsertDropKey
  label: string
  /** says more than the label */
  tip?: string
  icon: ReactNode
  disabled?: boolean
  small?: boolean
  panelClass?: string
  children: ReactNode
}) {
  const { closePanels, insertDrop, setInsertDrop } = rb
  const open = insertDrop === dropKey
  return (
    <div className="rb-drop-wrap">
      <button
        className={`${small ? 'rb-small' : 'rb-big'}${open ? ' active' : ''}`}
        disabled={disabled}
        data-tip={tip}
        aria-haspopup="menu"
        aria-expanded={open}
        onMouseDown={(e) => {
          e.preventDefault()
          e.stopPropagation()
          closeSiblingPanels(e, closePanels, 'insert')
        }}
        onClick={() => setInsertDrop(open ? null : dropKey)}
      >
        {small ? (
          <>
            {icon}
            <span>{label}</span>
            <RbCaret />
          </>
        ) : (
          <>
            <span className="rb-big-icon">
              {icon}
              <RbCaret />
            </span>
            <span>{label}</span>
          </>
        )}
      </button>
      {open && (
        <div className={panelClass} onMouseDown={(e) => e.stopPropagation()}>
          {children}
        </div>
      )}
    </div>
  )
}

export function RibbonPictureTab({ rb, tab }: { rb: RibbonTabCtx; tab: PictureTabProps }) {
  const { t, onFlip, formatOpen, onToggleFormat, setInsertDrop, contextElementType } = rb
  const { tools, stroke } = tab
  const { picture } = tools
  const none = !picture
  const alone = contextElementType === 'picture'
  /** a pick closes the panel, then does its work */
  const pick =
    <A extends unknown[]>(work: ((...args: A) => void) | undefined) =>
    (...args: A) => {
      setInsertDrop(null)
      work?.(...args)
    }
  const options = pick(() => {
    if (!formatOpen) onToggleFormat()
  })
  const big = (name: PictureGlyph) => <PictureIcon name={name} size={BIG} />
  const small = (name: PictureGlyph) => <PictureIcon name={name} size={ICON} />

  return (
    <>
      <Group
        label={t('ribbonGroupAdjust')}
        groupId="picAdjust"
        collapse={folding(rb, 'picAdjust', big('corrections'))}
      >
        <button
          className="rb-big"
          data-tip={tab.canCutout ? t('ribbonRemoveBgTip') : t('ribbonRemoveBgDisabledTip')}
          disabled={!tab.onCutout || !tab.canCutout}
          onClick={tab.onCutout}
        >
          <span className="rb-big-icon">
            <IconRemoveBg size={BIG} />
          </span>
          <span>{t('ribbonRemoveBg')}</span>
        </button>
        <DropButton
          rb={rb}
          dropKey="picCorrections"
          label={t('ribbonPicCorrections')}
          icon={big('corrections')}
          disabled={none}
        >
          <CorrectionsMenu
            url={picture?.url}
            current={picture?.lum}
            onPick={pick((lum) => tools.format({ lum }))}
          />
        </DropButton>
        <DropButton
          rb={rb}
          dropKey="picColor"
          label={t('ribbonPicColor')}
          icon={big('color')}
          disabled={none}
        >
          <ColorMenu
            url={picture?.url}
            host={{ ...tools.effects, onPick: pick(tools.effects.onPick) }}
            onRecolor={pick((recolor) => tools.format({ recolor }))}
            onMoreVariations={(color) => tools.format({ recolor: { kind: 'custom', color } })}
            single={!!picture?.single}
            onSetTransparent={pick(tools.pickTransparent)}
            onOptions={options}
          />
        </DropButton>
        <DropButton
          rb={rb}
          dropKey="picArtistic"
          label={t('ribbonPicArtistic')}
          icon={big('artistic')}
          disabled={none}
        >
          <ArtisticEffectsMenu
            host={{ ...tools.effects, onPick: pick(tools.effects.onPick) }}
            onOptions={options}
          />
        </DropButton>
        <DropButton
          rb={rb}
          dropKey="picTransparency"
          label={t('ribbonTransparency')}
          icon={big('transparency')}
          disabled={none}
        >
          <TransparencyMenu
            url={picture?.url}
            current={picture?.opacity}
            onPick={pick(tools.setOpacity)}
            onOptions={options}
          />
        </DropButton>
        <div className="rb-col rb-stack3">
          <DropButton
            rb={rb}
            small
            dropKey="picCompress"
            label={t('ribbonPicQuality')}
            icon={small('compress')}
            disabled={!tools.compress}
          >
            <PictureQualityMenu onCompress={pick(tools.compress)} />
          </DropButton>
          <DropButton
            rb={rb}
            small
            dropKey="picChange"
            label={t('ribbonReplacePicture')}
            icon={small('change')}
            disabled={!tab.onReplace || !picture?.single}
          >
            <ChangePictureMenu
              onPick={pick((from) =>
                from === 'file' ? tab.onReplace?.() : tools.replaceFromClipboard(),
              )}
            />
          </DropButton>
          <DropButton
            rb={rb}
            small
            dropKey="picReset"
            label={t('ribbonPicReset')}
            icon={small('reset')}
            disabled={none}
          >
            <div className="rb-menu">
              <button onClick={pick(() => tools.format({ reset: true }))}>
                {t('ribbonPicReset')}
              </button>
              <button disabled={!picture?.single} onClick={pick(tools.resetSize)}>
                {t('ribbonPicResetSize')}
              </button>
            </div>
          </DropButton>
        </div>
      </Group>
      <div className="ribbon-sep" />
      <Group
        label={t('ribbonPicStyles')}
        groupId="picStyles"
        collapse={folding(rb, 'picStyles', big('styles'))}
      >
        <DropButton
          rb={rb}
          dropKey="picStyles"
          label={t('ribbonQuickStyles')}
          icon={big('styles')}
          disabled={none}
        >
          <PictureStylesMenu url={picture?.url} onPick={pick((style) => tools.format({ style }))} />
        </DropButton>
        <div className="rb-col">
          <DropButton
            rb={rb}
            small
            dropKey="picBorder"
            label={t('ribbonPicBorder')}
            icon={small('border')}
            disabled={none || !tab.onStroke}
            panelClass="rb-drop rb-menu rb-pic-border rb-outline-menu"
          >
            <BorderMenu rb={rb} tab={tab} stroke={stroke} />
          </DropButton>
          <DropButton
            rb={rb}
            small
            dropKey="picEffects"
            label={t('ribbonPicEffects')}
            icon={small('effects')}
            disabled={!tools.hasEffectTargets}
          >
            <EffectsMenu
              sections={pictureEffectSections(tools.accents)}
              onPick={pick(tools.setEffects)}
              onOptions={options}
            />
          </DropButton>
        </div>
      </Group>
      <div className="ribbon-sep" />
      <Group label={t('ribbonPicAccessibility')}>
        <button className="rb-big" disabled={!picture?.single} onClick={() => tools.altText()}>
          <span className="rb-big-icon">{big('altText')}</span>
          <span>{t('ribbonPicAltText')}</span>
        </button>
      </Group>
      <div className="ribbon-sep" />
      <Group
        label={t('ribbonGroupArrange')}
        groupId="picArrange"
        collapse={folding(rb, 'picArrange', <IconRotateRight size={BIG} />, true)}
      >
        <div className="rb-col">
          {(
            [
              [90, 'ribbonRotateRight', IconRotateRight],
              [-90, 'ribbonRotateLeft', IconRotateLeft],
            ] as const
          ).map(([delta, key, Icon]) => (
            <button
              key={key}
              className="rb-small"
              disabled={!tab.onRotate || !alone}
              onClick={() => tab.onRotate?.(delta)}
            >
              <Icon size={ICON} />
              <span>{t(key)}</span>
            </button>
          ))}
        </div>
        <div className="rb-col">
          {(
            [
              ['h', 'ribbonFlipH', IconObjFlipH],
              ['v', 'ribbonFlipV', IconObjFlipV],
            ] as const
          ).map(([axis, key, Icon]) => (
            <button
              key={key}
              className="rb-small"
              disabled={!onFlip || !alone}
              onClick={() => onFlip?.(axis)}
            >
              <Icon size={ICON} />
              <span>{t(key)}</span>
            </button>
          ))}
        </div>
      </Group>
      <div className="ribbon-sep" />
      <Group label={t('ribbonGroupSize')}>
        <DropButton
          rb={rb}
          dropKey="picCrop"
          label={t('ribbonCrop')}
          icon={big('crop')}
          disabled={none || !picture.croppable}
        >
          <CropMenu
            cropping={tools.cropping}
            cropped={!!picture?.cropped}
            single={!!picture?.cropSingle}
            croppable={!!picture?.croppable}
            onCommand={pick(tools.crop)}
          />
        </DropButton>
        <PictureSizeFields
          box={picture?.box ?? null}
          scale={picture?.scale ?? 1}
          disabled={!picture?.single}
          aspectLocked={!!picture?.aspectLocked}
          onCommit={tools.setSize}
        />
      </Group>
    </>
  )
}

/** Picture Border: color, weight, dashes */
function BorderMenu({
  rb,
  tab,
  stroke,
}: {
  rb: RibbonTabCtx
  tab: PictureTabProps
  stroke: PictureTabProps['stroke']
}) {
  const { t, setInsertDrop } = rb
  const done = () => setInsertDrop(null)
  return (
    <>
      <ColorPicker
        value={stroke?.color.slice(0, 7) ?? null}
        strings={{
          auto: t('paneFormatNoOutline'),
          themeColors: t('ribbonThemeColorsSection'),
          standardColors: t('ribbonStandardColors'),
          moreColors: t('ribbonMoreColors'),
          eyedropper: t('ribbonEyedropper'),
        }}
        moreInputProps={{
          onPointerDown: (e) => armColorInput(e.currentTarget),
          onChange: (e) => tab.commitBorder({ color: e.currentTarget.value }),
        }}
        onPick={(hex, theme) => {
          done()
          tab.dropBorder()
          if (hex) tab.commitBorder(theme ? { colorScheme: theme } : { color: hex }, true)
          else tab.onStroke?.(null)
        }}
      />
      <div className="rb-drop-title">{t('ribbonPicBorderWeight')}</div>
      {WEIGHTS.map((pt) => (
        <button
          key={pt}
          className={stroke?.widthPt === pt ? 'active' : ''}
          onClick={() => {
            done()
            tab.commitBorder({ widthPt: pt }, true)
          }}
        >
          {pt} pt
        </button>
      ))}
      <div className="rb-drop-title">{t('ribbonPicBorderDashes')}</div>
      {DASHES.map(([dash, label]) => (
        <button
          key={dash}
          className={stroke && (stroke.dashPreset ?? 'solid') === dash ? 'active' : ''}
          onClick={() => {
            done()
            tab.commitBorder({ dash }, true)
          }}
        >
          {t(label)}
        </button>
      ))}
    </>
  )
}
