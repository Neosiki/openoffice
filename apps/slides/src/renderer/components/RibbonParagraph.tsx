/**
 * Home ▸ Paragraph: the tools of PowerPoint's group in its two rows, each a click away. On a narrow
 * window the group folds into one button (COLLAPSE_ORDER in Ribbon.tsx), which opens the same rows.
 */
import { useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  BULLET_HANG_PRESETS,
  BULLET_PRESETS,
  EXTRA_BULLET_SYMBOLS,
  NUMBER_PRESETS,
  bulletRunText,
} from '../bullet-presets'
import { armColorInput } from '../color-input'
import type { ParaAlign, ParagraphFormatPatch } from '../style-actions'
import { TEXT_ANCHORS, TEXT_DIRECTIONS } from '../text-direction'
import { saveEditSelection } from '../TextEditOverlay'
import {
  IconAlignCenter,
  IconAlignJustify,
  IconAlignLeft,
  IconAlignRight,
  IconBullets,
  IconColumns,
  IconDialog,
  IconDistributed,
  IconIndentDec,
  IconIndentInc,
  IconLineSpacing,
  IconNumbered,
  IconTextAnchor,
  IconTextDirection,
} from './icons'
import {
  RbCaret,
  TEXT_COLORS,
  closeSiblingPanels,
  type InsertDropKey,
  type RibbonTabCtx,
} from './ribbon-shared'
import { CONVERT_SMARTART } from '../insert-presets'
import { SmartArtPreview } from './gallery-previews'
import { SmartArtIcon } from './smartart-icons'

const ALIGNS = [
  ['left', IconAlignLeft, 'ribbonAlignLeft'],
  ['center', IconAlignCenter, 'ribbonAlignCenter'],
  ['right', IconAlignRight, 'ribbonAlignRight'],
  ['justify', IconAlignJustify, 'ribbonAlignJustify'],
  ['dist', IconDistributed, 'ribbonTdAlignDist'],
] as const satisfies ReadonlyArray<readonly [ParaAlign, unknown, string]>
const LINE_SPACINGS = [
  [100, '1.0'],
  [115, '1.15'],
  [150, '1.5'],
  [200, '2.0'],
  [250, '2.5'],
  [300, '3.0'],
] as const
const COLUMNS = [
  [1, 'ribbonTdColOne'],
  [2, 'ribbonTdColTwo'],
  [3, 'ribbonTdColThree'],
] as const
const EMU_PER_PX = 9525
const ICON = 18

/** A button of the row; the caret stays in the text being typed. */
export function Tool({
  label,
  on,
  disabled,
  className = '',
  onPress,
  children,
}: {
  label: string
  on?: boolean
  disabled: boolean
  className?: string
  onPress: (e: React.MouseEvent<HTMLButtonElement>) => void
  children: ReactNode
}) {
  return (
    <button
      className={`rb-icon${on ? ' active' : ''} ${className}`}
      disabled={disabled}
      data-tip={label}
      aria-label={label}
      aria-pressed={on}
      onMouseDown={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onPress(e)
      }}
    >
      {children}
    </button>
  )
}

/** A tool with a panel under it; with `onMain` the icon does its own thing and only the caret opens the panel. */
function PanelTool({
  rb,
  dropKey,
  label,
  icon,
  on,
  disabled,
  onMain,
  children,
}: {
  rb: RibbonTabCtx
  dropKey: InsertDropKey
  label: string
  icon: ReactNode
  on?: boolean
  disabled: boolean
  onMain?: () => void
  children: ReactNode
}) {
  const { closePanels, editing, insertDrop, setInsertDrop } = rb
  const open = insertDrop === dropKey
  const toggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (editing) saveEditSelection()
    closeSiblingPanels(e, closePanels, 'insert')
    setInsertDrop(open ? null : dropKey)
  }
  return (
    <div className="rb-drop-wrap">
      {onMain ? (
        <>
          <Tool label={label} on={on} disabled={disabled} onPress={onMain}>
            {icon}
          </Tool>
          <Tool
            label={label}
            on={open}
            disabled={disabled}
            className="rb-caret-tool"
            onPress={toggle}
          >
            <RbCaret />
          </Tool>
        </>
      ) : (
        <Tool label={label} on={open} disabled={disabled} onPress={toggle}>
          {icon}
          <RbCaret />
        </Tool>
      )}
      {open && (
        <div className="rb-drop" onMouseDown={(e) => e.stopPropagation()}>
          {children}
        </div>
      )}
    </div>
  )
}

/** The rows of a menu; `now` is the one in use. */
export function MenuRows<K extends string | number>({
  rows,
  now,
  onPick,
}: {
  rows: ReadonlyArray<readonly [value: K, label: string]>
  now?: K | null
  onPick: (value: K) => void
}) {
  return rows.map(([value, label]) => (
    <button
      key={value}
      role="menuitemradio"
      aria-checked={value === now}
      className={value === now ? 'active' : ''}
      onMouseDown={(e) => {
        e.preventDefault()
        onPick(value)
      }}
    >
      {label}
    </button>
  ))
}

/** A short field that applies on Enter and gives the text back on Escape. */
function EnterField({
  className = '',
  label,
  placeholder,
  onEnter,
}: {
  className?: string
  label: string
  placeholder?: string
  onEnter: (text: string) => void
}) {
  const [draft, setDraft] = useState('')
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') onEnter(draft.trim())
    else if (e.key === 'Escape') e.currentTarget.blur()
    else return
    e.preventDefault()
  }
  return (
    <input
      className={className}
      data-tip={label}
      aria-label={label}
      placeholder={placeholder}
      value={draft}
      onMouseDown={() => saveEditSelection()}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={onKeyDown}
    />
  )
}

/** What bullets and numbers share: how far they hang, their size and their colour. */
function BulletLook({ rb, apply }: { rb: RibbonTabCtx; apply: (p: ParagraphFormatPatch) => void }) {
  const { lastBulletColor, onCustomBulletColor, t } = rb
  const chip = (key: string, text: string, tip: string, patch: ParagraphFormatPatch) => (
    <button
      key={key}
      className="rb-bullet-hang"
      data-tip={tip}
      onMouseDown={(e) => {
        e.preventDefault()
        apply(patch)
      }}
    >
      {text}
    </button>
  )
  return (
    <>
      <div className="rb-para-label">{t('ribbonBulletHang')}</div>
      <div className="rb-row">
        {BULLET_HANG_PRESETS.map(([key, emu]) =>
          chip(key, t(key), t('ribbonBulletHang'), { bulletHangEmu: emu }),
        )}
        <EnterField
          className="rb-bullet-hang rb-bullet-hang-input"
          label={t('ribbonBulletHangCustomTip')}
          placeholder="px"
          onEnter={(text) => {
            const px = parseFloat(text.replace(',', '.'))
            if (px >= 0) apply({ bulletHangEmu: Math.round(px * EMU_PER_PX) })
          }}
        />
      </div>
      <div className="rb-para-label">{t('ribbonBulletSize')}</div>
      <div className="rb-row">
        {[75, 90, 100, 125, 150].map((pct) =>
          chip(String(pct), `${pct}%`, t('ribbonBulletSize'), { bulletSizePct: pct }),
        )}
      </div>
      <div className="rb-para-label">{t('ribbonBulletColor')}</div>
      <div className="rb-row rb-bullet-colors">
        {TEXT_COLORS.map((color) => (
          <button
            key={color}
            className="rb-swatch"
            style={{ background: color }}
            data-tip={color}
            aria-label={color}
            onMouseDown={(e) => {
              e.preventDefault()
              apply({ bulletColor: color })
            }}
          />
        ))}
        <label className="rb-color-more rb-bullet-color-more" data-tip={t('ribbonMoreColors')}>
          <input
            type="color"
            value={lastBulletColor}
            onPointerDown={(e) => armColorInput(e.currentTarget)}
            onChange={(e) => onCustomBulletColor(e.target.value)}
          />
          {t('ribbonMoreColors')}
        </label>
      </div>
    </>
  )
}

/** The tile of a list style: three lines of it. */
function ListTile({
  marks,
  on,
  label,
  number,
  onPick,
}: {
  marks: readonly string[]
  on: boolean
  label: string
  number?: boolean
  onPick: () => void
}) {
  return (
    <button
      className={`rb-bullet-tile ${on ? 'on' : ''}`}
      data-tip={label}
      onMouseDown={(e) => {
        e.preventDefault()
        onPick()
      }}
    >
      {marks.map((mark, i) => (
        <span key={i} className="rb-bullet-tile-row">
          <span className={`rb-bullet-tile-glyph${number ? ' rb-bullet-tile-num' : ''}`}>
            {mark}
          </span>
          <span className="rb-bullet-tile-bar" />
        </span>
      ))}
    </button>
  )
}

export function RibbonParagraph({ rb }: { rb: RibbonTabCtx }) {
  const { curAlign, curBulletChar, curRtl, editing, hasSelection, setInsertDrop, t, text } = rb
  const { onAlign, onDirection, onParagraphFormat } = rb
  const off = !editing && !hasSelection
  const close = () => setInsertDrop(null)
  const picked = (patch: ParagraphFormatPatch) => {
    close()
    onParagraphFormat(patch)
  }
  const numbered = !!curBulletChar?.startsWith('#num:')
  const none = (
    <button
      className={`rb-bullet-tile rb-bullet-tile-none ${curBulletChar === '' ? 'on' : ''}`}
      onMouseDown={(e) => {
        e.preventDefault()
        picked({ bullet: 'none' })
      }}
    >
      {t('ribbonNone')}
    </button>
  )
  const pickPicture = async () => {
    const bulletImage = await window.slidesApi.pickPictureFile()
    if (bulletImage) onParagraphFormat({ bullet: 'blip', bulletImage })
  }

  return (
    <div className="rb-col">
      <div className="rb-row">
        <PanelTool
          rb={rb}
          dropKey="bullets"
          label={t('ribbonBullets')}
          icon={<IconBullets size={ICON} />}
          on={!!curBulletChar && !numbered}
          disabled={off}
          onMain={() => onParagraphFormat({ bullet: 'char' })}
        >
          <div className="rb-bullet-grid">
            {none}
            {BULLET_PRESETS.map((p) => (
              <ListTile
                key={p.glyph}
                marks={[p.glyph, p.glyph, p.glyph]}
                on={curBulletChar === bulletRunText(p.char, p.font)}
                label={t('ribbonBulletChar')}
                onPick={() => picked({ bullet: 'char', bulletChar: p.char, bulletFont: p.font })}
              />
            ))}
          </div>
          <div className="rb-row rb-bullet-custom">
            {EXTRA_BULLET_SYMBOLS.map((ch) => (
              <button
                key={ch}
                className={`rb-bullet-sym ${curBulletChar === ch ? 'on' : ''}`}
                data-tip={t('ribbonBulletCustom')}
                onMouseDown={(e) => {
                  e.preventDefault()
                  picked({ bullet: 'char', bulletChar: ch })
                }}
              >
                {ch}
              </button>
            ))}
            <EnterField
              className="rb-bullet-hang rb-bullet-sym-input"
              label={t('ribbonBulletCustomTip')}
              placeholder={t('ribbonBulletCustom')}
              onEnter={(typed) => {
                const [ch] = [...typed]
                if (ch) picked({ bullet: 'char', bulletChar: ch })
              }}
            />
            <button
              className={`rb-bullet-hang ${curBulletChar === '#img' ? 'on' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault()
                close()
                void pickPicture()
              }}
            >
              {t('ribbonBulletPicture')}
            </button>
          </div>
          <BulletLook rb={rb} apply={onParagraphFormat} />
        </PanelTool>
        <PanelTool
          rb={rb}
          dropKey="numbering"
          label={t('ribbonNumbering')}
          icon={<IconNumbered size={ICON} />}
          on={numbered}
          disabled={off}
          onMain={() => onParagraphFormat({ bullet: 'number' })}
        >
          <div className="rb-bullet-grid">
            {none}
            {NUMBER_PRESETS.map((p) => (
              <ListTile
                key={p.numType}
                number
                marks={p.sample}
                on={curBulletChar === `#num:${p.numType}`}
                label={t('ribbonNumberStyle')}
                onPick={() => picked({ bullet: 'number', numType: p.numType })}
              />
            ))}
          </div>
          <div className="rb-row rb-bullet-custom">
            <EnterField
              className="rb-bullet-hang rb-bullet-start-input"
              label={t('ribbonNumberStartAtTip')}
              placeholder={t('ribbonNumberStartAt')}
              onEnter={(typed) => {
                const startAt = parseInt(typed, 10)
                if (startAt >= 1) picked({ startAt })
              }}
            />
          </div>
          <BulletLook rb={rb} apply={onParagraphFormat} />
        </PanelTool>
        <span className="rb-mini-sep" />
        <Tool
          label={t('ribbonIndentDec')}
          disabled={off}
          onPress={() => onParagraphFormat({ indentDelta: -1 })}
        >
          <IconIndentDec size={ICON} />
        </Tool>
        <Tool
          label={t('ribbonIndentInc')}
          disabled={off}
          onPress={() => onParagraphFormat({ indentDelta: 1 })}
        >
          <IconIndentInc size={ICON} />
        </Tool>
        <PanelTool
          rb={rb}
          dropKey="lineSpacing"
          label={t('ribbonLineSpacing')}
          icon={<IconLineSpacing size={ICON} />}
          disabled={off}
        >
          <div className="rb-menu" role="menu">
            <MenuRows
              rows={LINE_SPACINGS}
              now={text.lineSpacingPct}
              onPick={(lineSpacingPct) => picked({ lineSpacingPct })}
            />
            <div className="rb-menu-sep" />
            {(
              [
                ['ribbonSpaceBefore', 'spaceBeforePt'],
                ['ribbonSpaceAfter', 'spaceAfterPt'],
              ] as const
            ).map(([label, field]) => (
              <label key={field} className="rb-menu-input">
                <span>{t(label)}</span>
                <EnterField
                  label={t(label)}
                  placeholder="pt"
                  onEnter={(typed) => {
                    const pt = parseFloat(typed.replace(',', '.'))
                    if (pt >= 0 && pt <= 1584) picked({ [field]: pt })
                  }}
                />
              </label>
            ))}
            <div className="rb-menu-sep" />
            <MenuRows
              rows={[['options', t('ribbonLineSpacingOptions')]]}
              onPick={() => {
                close()
                text.openParagraph()
              }}
            />
          </div>
        </PanelTool>
        <PanelTool
          rb={rb}
          dropKey="textDirection"
          label={t('ribbonTextDirection')}
          icon={<IconTextDirection size={ICON} />}
          disabled={!text.body.has}
        >
          <div className="rb-menu" role="menu">
            <MenuRows
              rows={TEXT_DIRECTIONS.map(([vert, label]) => [vert, t(label)])}
              now={text.body.vert}
              onPick={(vert) => {
                close()
                text.setDirection(vert)
              }}
            />
            <div className="rb-menu-sep" />
            <MenuRows
              rows={[
                ['ltr', t('ribbonDirLtr')],
                ['rtl', t('ribbonDirRtl')],
              ]}
              now={curRtl === null ? null : curRtl ? 'rtl' : 'ltr'}
              onPick={(dir) => {
                close()
                onDirection(dir === 'rtl')
              }}
            />
            <div className="rb-menu-sep" />
            <MenuRows
              rows={[['options', t('ribbonTextDirMore')]]}
              onPick={() => {
                close()
                text.openTextOptions()
              }}
            />
          </div>
        </PanelTool>
      </div>
      <div className="rb-row">
        {ALIGNS.map(([align, Icon, label]) => (
          <Tool
            key={align}
            label={t(label)}
            on={curAlign === align}
            disabled={off}
            onPress={() => onAlign(align)}
          >
            <Icon size={ICON} />
          </Tool>
        ))}
        <span className="rb-mini-sep" />
        <PanelTool
          rb={rb}
          dropKey="columns"
          label={t('ribbonTdColumns')}
          icon={<IconColumns size={ICON} />}
          disabled={text.columns === null}
        >
          <div className="rb-menu" role="menu">
            <MenuRows
              rows={COLUMNS.map(([count, label]) => [count, t(label)])}
              now={text.columns}
              onPick={(count) => {
                close()
                text.setColumns(count)
              }}
            />
            <div className="rb-menu-sep" />
            <MenuRows
              rows={[['more', t('ribbonTdMoreColumns')]]}
              onPick={() => {
                close()
                text.openColumns()
              }}
            />
          </div>
        </PanelTool>
        <PanelTool
          rb={rb}
          dropKey="alignText"
          label={t('ribbonAlignText')}
          icon={<IconTextAnchor size={ICON} />}
          disabled={!text.body.has}
        >
          <div className="rb-menu" role="menu">
            <MenuRows
              rows={TEXT_ANCHORS.map(([anchor, label]) => [anchor, t(label)])}
              now={text.body.anchor}
              onPick={(anchor) => {
                close()
                text.setAnchor(anchor)
              }}
            />
            <div className="rb-menu-sep" />
            <MenuRows
              rows={[['options', t('ribbonAlignTextOptions')]]}
              onPick={() => {
                close()
                text.openTextOptions()
              }}
            />
          </div>
        </PanelTool>
        <PanelTool
          rb={rb}
          dropKey="convertSmartArt"
          label={t('ribbonConvertToSmartArt')}
          icon={<SmartArtIcon name="fromText" size={ICON} />}
          disabled={!rb.smartArt.canConvert}
        >
          <div className="rb-menu rb-menu-wide rb-menu-long" role="menu">
            {CONVERT_SMARTART.map((def) => (
              <button
                key={def.layout}
                role="menuitem"
                onMouseDown={(e) => {
                  e.preventDefault()
                  close()
                  rb.smartArt.run('convert-to-smartart', def.layout)
                }}
              >
                <span className="rb-menu-glyph rb-menu-thumb" aria-hidden="true">
                  <SmartArtPreview layout={def.layout} width={40} />
                </span>
                {t(def.key)}
              </button>
            ))}
          </div>
        </PanelTool>
        <Tool
          label={t('ribbonTdParagraphTitle')}
          className="rb-push-right"
          disabled={off}
          onPress={() => text.openParagraph()}
        >
          <IconDialog size={ICON} />
        </Tool>
      </div>
    </div>
  )
}
