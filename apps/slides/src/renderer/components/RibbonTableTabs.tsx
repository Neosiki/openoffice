/**
 * The two tabs of a table. Table Design: the options of its style, the gallery of styles, shading and
 * borders. Table Layout: what is picked, rows and columns, merged cells, sizes and alignment.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ColorPicker, Dropdown, type ThemeColorPick } from '@genoffice/ui'
import type { TableBorderPreset } from '@genoffice/pptx-engine'
import type { TableStyleFlags, TableStyleSample } from '../../shared/ipc'
import { armColorInput } from '../color-input'
import { MARGIN_PRESETS } from '../table-margins'
import { TABLE_EFFECT_SECTIONS } from '../effect-presets'
import { NO_TABLE_STYLE, TABLE_STYLE_SECTIONS, tableStyleLabel } from '../table-styles'
import { TEXT_DIRECTIONS } from '../text-direction'
import { restoreEditSelection, saveEditSelection } from '../TextEditOverlay'
import { useLengths } from './dialog-parts'
import { IconAlignCenter, IconAlignLeft, IconAlignRight, IconTextDirection } from './icons'
import {
  BIG,
  GalleryStrip,
  Group,
  RbCaret,
  RbCheck,
  closeSiblingPanels,
  folding,
  type InsertDropKey,
  type RibbonTabCtx,
} from './ribbon-shared'
import { PatternPicker } from './PatternPicker'
import { PictureIcon } from './picture-icons'
import { MenuRows, Tool } from './RibbonParagraph'
import { EffectsMenu } from './RibbonPictureMenus'
import { TableIcon, type TableGlyph } from './table-icons'

const ICON = 18
/** What the text color of a theme mostly is */
const BLACK = '#000000'
/** How many styles the ribbon itself shows */
const STRIP = 7

const STYLE_OPTIONS = [
  ['firstRow', 'ribbonHeaderRow'],
  ['lastRow', 'ribbonTotalRow'],
  ['bandRow', 'ribbonBandedRows'],
  ['firstCol', 'ribbonFirstColumn'],
  ['lastCol', 'ribbonLastColumn'],
  ['bandCol', 'ribbonBandedColumns'],
] as const satisfies ReadonlyArray<readonly [keyof TableStyleFlags, unknown]>

const BORDERS = [
  ['none', 'none', 'ribbonBorderNone'],
  ['all', 'all', 'ribbonBorderAll'],
  ['outside', 'outside', 'ribbonBorderOutside'],
  ['inside', 'inside', 'ribbonBorderInside'],
  ['top', 'top', 'ribbonBorderTop'],
  ['bottom', 'bottom', 'ribbonBorderBottom'],
  ['left', 'borderLeft', 'ribbonBorderLeft'],
  ['right', 'borderRight', 'ribbonBorderRight'],
  ['insideH', 'insideH', 'ribbonBorderInsideH'],
  ['insideV', 'insideV', 'ribbonBorderInsideV'],
  ['diagonalDown', 'diagonalDown', 'ribbonBorderDiagDown'],
  ['diagonalUp', 'diagonalUp', 'ribbonBorderDiagUp'],
] as const satisfies ReadonlyArray<readonly [TableBorderPreset, TableGlyph, unknown]>
/** where PowerPoint draws a line across its menu */
const BORDERS_BREAK = new Set<TableBorderPreset>(['top', 'insideH', 'diagonalDown'])

/** a:prstDash and how it looks, in the order of PowerPoint's Pen Style */
const PEN_DASHES = [
  ['solid', undefined],
  ['sysDash', '5 2'],
  ['sysDot', '1.5 2'],
  ['sysDashDot', '5 2 1.5 2'],
  ['sysDashDotDot', '5 2 1.5 2 1.5 2'],
  ['dot', '1.5 5'],
  ['dash', '6 5'],
  ['lgDash', '12 5'],
  ['dashDot', '6 5 1.5 5'],
  ['lgDashDot', '12 5 1.5 5'],
] as const
const TOOLS = [
  ['pen', 'draw', 'ribbonTableDraw', 'ribbonTableDrawTip'],
  ['eraser', 'eraser', 'ribbonEraser', 'ribbonTableEraserTip'],
] as const
const PEN_WIDTHS = [0.25, 0.5, 0.75, 1, 1.5, 2.25, 3, 4.5, 6]
const TEXT_ALIGNS = [
  ['left', IconAlignLeft, 'ribbonAlignLeft'],
  ['center', IconAlignCenter, 'ribbonAlignCenter'],
  ['right', IconAlignRight, 'ribbonAlignRight'],
] as const
const CELL_ANCHORS = [
  ['top', 'textTop', 'ribbonAlignTop'],
  ['middle', 'textMiddle', 'ribbonAlignMiddle'],
  ['bottom', 'textBottom', 'ribbonAlignBottom'],
] as const
const NEW_LINES = [
  ['above', 'appCtxInsertRowAbove'],
  ['below', 'appCtxInsertRowBelow'],
  ['left', 'appCtxInsertColLeft'],
  ['right', 'appCtxInsertColRight'],
] as const

/** A big button that leaves the caret in the cell typed in; with `children` it has a panel. */
function Big({
  rb,
  label,
  tip = label,
  icon,
  disabled = false,
  on,
  dropKey,
  onMain,
  children,
}: {
  rb: RibbonTabCtx
  label: string
  tip?: string
  icon: ReactNode
  disabled?: boolean
  /** for a tool: whether it is in hand */
  on?: boolean
  dropKey?: InsertDropKey
  /** what the button does; with a panel as well only its caret opens that */
  onMain?: () => void
  children?: ReactNode
}) {
  const { closePanels, insertDrop, setInsertDrop } = rb
  const open = !!dropKey && insertDrop === dropKey
  const toggle = () => dropKey && !disabled && setInsertDrop(open ? null : dropKey)
  const keep = (e: React.MouseEvent<HTMLElement>) => {
    e.preventDefault()
    if (!dropKey) return
    e.stopPropagation()
    closeSiblingPanels(e, closePanels, 'insert')
  }
  const split = !!onMain && !!dropKey
  const button = (
    <button
      className={`rb-big${split ? ' rb-split' : ''}${on || (open && !split) ? ' active' : ''}`}
      disabled={disabled}
      aria-pressed={on}
      data-tip={tip}
      onMouseDown={keep}
      onClick={onMain ?? toggle}
    >
      <span className="rb-big-icon">
        {split ? <span className="rb-split-main">{icon}</span> : icon}
        {split ? (
          <span
            className={`rb-caret-hit${open ? ' active' : ''}`}
            onClick={(e) => {
              e.stopPropagation()
              toggle()
            }}
          >
            <RbCaret />
          </span>
        ) : (
          dropKey && <RbCaret />
        )}
      </span>
      <span>{label}</span>
    </button>
  )
  if (!dropKey) return button
  return (
    <div className="rb-drop-wrap">
      {button}
      {open && <div onMouseDown={(e) => e.stopPropagation()}>{children}</div>}
    </div>
  )
}

/** A style on a table the size of a stamp; the text is a dash in its color */
function StylePicture({ sample }: { sample: TableStyleSample }) {
  const [w, h] = [11, 7]
  const [width, height] = [5 * w, 5 * h]
  const line = (key: string, d: string, color: string | null) =>
    color && <path key={key} d={d} stroke={color} strokeWidth="1" fill="none" />
  return (
    <svg width={width + 1} height={height + 1} viewBox={`-0.5 -0.5 ${width + 1} ${height + 1}`}>
      <rect width={width} height={height} fill={sample.bg ?? 'var(--slides-paper)'} />
      {sample.cells.map(({ fill, ink, bold }, i) => {
        const [x, y] = [(i % 5) * w, Math.floor(i / 5) * h]
        return (
          <g key={i}>
            {fill && <rect x={x} y={y} width={w} height={h} fill={fill} />}
            <path
              d={`M ${x + 3} ${y + h / 2} h ${w - 6}`}
              stroke={ink}
              strokeWidth={bold ? 1.5 : 1}
            />
          </g>
        )
      })}
      {sample.down.flatMap((row, r) =>
        row.map((color, i) => line(`v${r}-${i}`, `M ${i * w} ${r * h} v ${h}`, color)),
      )}
      {sample.across.flatMap((row, i) =>
        row.map((color, c) => line(`h${i}-${c}`, `M ${c * w} ${i * h} h ${w}`, color)),
      )}
    </svg>
  )
}

/** The gallery's pictures: in the theme of the slide, with the options the table has on */
function useStyleSamples(slideIndex: number, flags: TableStyleFlags): TableStyleSample[] {
  const [samples, setSamples] = useState<TableStyleSample[]>([])
  const on = STYLE_OPTIONS.filter(([key]) => flags[key]).map(([key]) => key)
  const key = on.join()
  useEffect(() => {
    let stale = false
    const wanted = Object.fromEntries(key.split(',').map((flag) => [flag, true]))
    void window.slidesApi.tableStyleSamples({ slideIndex, flags: wanted }).then((all) => {
      if (!stale) setSamples(all)
    })
    return () => {
      stale = true
    }
  }, [slideIndex, key])
  return samples
}

export function RibbonTableDesignTab({ rb }: { rb: RibbonTabCtx }) {
  const { t, table: tools, setInsertDrop, setCollapseOpen } = rb
  const { target, pen } = tools
  const { styleFlags, styleId, rtl } = target?.table ?? {}
  const flags: TableStyleFlags = styleFlags ?? {}
  const samples = useStyleSamples(tools.slideIndex, flags)
  const byId = new Map(samples.map((sample) => [sample.id, sample]))
  const disabled = !target
  const done = () => {
    setInsertDrop(null)
    setCollapseOpen(null)
  }
  const palette = (
    value: string,
    auto: string | null,
    onPick: (hex: string | null, theme?: ThemeColorPick) => void,
  ) => (
    <div className="rb-color-pop">
      <ColorPicker
        value={value}
        strings={{
          ...(auto ? { auto } : {}),
          themeColors: t('ribbonThemeColorsSection'),
          standardColors: t('ribbonStandardColors'),
          moreColors: t('ribbonMoreColors'),
          eyedropper: t('ribbonEyedropper'),
        }}
        onPick={(hex, theme) => {
          setInsertDrop(null)
          onPick(hex, theme)
        }}
        moreInputProps={{
          onPointerDown: (e) => armColorInput(e.currentTarget),
          onChange: (e) => onPick(e.currentTarget.value.toUpperCase()),
        }}
      />
    </div>
  )

  const card = (id: string) => {
    const sample = byId.get(id)
    const label = sample ? tableStyleLabel(t, sample.name) : ''
    return (
      <button
        key={id}
        className={`rb-table-style${id === styleId ? ' active' : ''}`}
        disabled={disabled}
        data-tip={label}
        aria-label={label}
        aria-pressed={id === styleId}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          tools.setStyle({ styleId: id })
          done()
        }}
      >
        {sample && <StylePicture sample={sample} />}
      </button>
    )
  }
  const ids = samples.map(({ id }) => id)
  const [, mediumFrom] = TABLE_STYLE_SECTIONS[2]
  const all = (
    <div className="rb-table-styles">
      {TABLE_STYLE_SECTIONS.map(([label, from, to]) => (
        <div key={label}>
          <div className="rb-drop-title">{t(label)}</div>
          <div className="rb-table-styles-grid">{ids.slice(from, to).map(card)}</div>
        </div>
      ))}
      <div className="rb-menu">
        <div className="rb-menu-div" />
        <button
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            tools.setStyle({ styleId: NO_TABLE_STYLE })
            done()
          }}
        >
          {t('ribbonTsClear')}
        </button>
      </div>
    </div>
  )
  const picked = BORDERS.find(([preset]) => preset === tools.borders) ?? BORDERS[1]

  return (
    <>
      <Group
        label={t('ribbonGroupTableOptions')}
        groupId="tblOptions"
        collapse={folding(rb, 'tblOptions', <TableIcon name="all" size={BIG} />)}
      >
        <div className="rb-check-grid">
          {STYLE_OPTIONS.map(([key, label]) => (
            <RbCheck
              key={key}
              label={t(label)}
              on={!!flags[key]}
              disabled={disabled}
              onClick={() => tools.setStyle({ [key]: !flags[key] })}
            />
          ))}
          <RbCheck
            label={t('ribbonTableRtl')}
            on={!!rtl}
            disabled={disabled}
            onClick={() => tools.setStyle({ rtl: !rtl })}
          />
        </div>
      </Group>
      <div className="ribbon-sep" />
      <GalleryStrip
        rb={rb}
        groupId="tblStyles"
        label={t('ribbonGroupTableStyles')}
        moreLabel={t('ribbonTsMore')}
        dropKey="tableStyles"
        icon={<TableIcon name="shading" size={BIG} />}
        disabled={disabled || !samples.length}
        // those of PowerPoint's own first choice, Medium Style 2, are at hand
        items={ids.slice(mediumFrom + 7)}
        current={styleId && byId.has(styleId) ? styleId : null}
        shown={STRIP}
        card={card}
        all={all}
      />
      <div className="ribbon-sep" />
      <Group label={t('ribbonGroupShading')}>
        <Big
          rb={rb}
          label={t('ribbonGroupShading')}
          icon={
            <span className="rb-big-icon-colored">
              <TableIcon name="shading" size={BIG} />
              <span className="rb-color-bar" style={{ background: tools.shade }} />
            </span>
          }
          disabled={disabled}
          dropKey="tableShading"
          onMain={() => tools.shadeCells(tools.shade, tools.shadeTheme)}
        >
          {palette(tools.shade, t('ribbonNoShading'), (hex, theme) =>
            tools.shadeCells(hex ?? 'none', theme),
          )}
        </Big>
        <Big
          rb={rb}
          label={t('ribbonShadingPattern')}
          icon={<TableIcon name="pattern" size={BIG} />}
          disabled={disabled}
          dropKey="tablePattern"
        >
          <div className="rb-drop rb-patterns">
            <PatternPicker
              preset={tools.pattern?.preset}
              fg={tools.pattern?.fg ?? BLACK}
              bg={tools.pattern?.bg ?? '#FFFFFF'}
              onPick={tools.patternCells}
            />
          </div>
        </Big>
      </Group>
      <div className="ribbon-sep" />
      <Group label={t('ribbonGroupBorders')}>
        <Big
          rb={rb}
          label={t('ribbonGroupBorders')}
          tip={t(picked[2])}
          icon={<TableIcon name={picked[1]} size={BIG} />}
          disabled={disabled}
          dropKey="tableBorders"
          onMain={() => tools.drawBorders(picked[0])}
        >
          <div className="rb-drop rb-menu">
            {BORDERS.map(([preset, glyph, label]) => (
              <button
                key={preset}
                className={BORDERS_BREAK.has(preset) ? 'rb-menu-next' : undefined}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setInsertDrop(null)
                  tools.drawBorders(preset)
                }}
              >
                <span className="rb-menu-glyph">
                  <TableIcon name={glyph} size={20} />
                </span>
                {t(label)}
              </button>
            ))}
          </div>
        </Big>
        <div className="rb-table-pen">
          <Dropdown
            value={pen.dash}
            disabled={disabled}
            ariaLabel={t('ribbonBorderDashTip')}
            tip={t('ribbonBorderDashTip')}
            options={[
              { value: 'none', label: t('ribbonBorderNone') },
              ...PEN_DASHES.map(([value, dashes]) => ({
                value: value as string,
                label: value,
                render: (
                  <svg className="rb-pen-line" aria-hidden="true">
                    <line x1="0" y1="8" x2="100%" y2="8" strokeDasharray={dashes} />
                  </svg>
                ),
              })),
            ]}
            onPick={(dash) => tools.setPen({ dash })}
          />
          <div className="rb-row">
            <Dropdown
              value={String(pen.widthPt)}
              disabled={disabled}
              ariaLabel={t('ribbonBorderWeightTip')}
              tip={t('ribbonBorderWeightTip')}
              options={PEN_WIDTHS.map((pt) => ({ value: String(pt), label: `${pt} pt` }))}
              onPick={(pt) => tools.setPen({ widthPt: Number(pt) })}
            />
            <div className="rb-drop-wrap">
              <Tool
                label={t('ribbonBorderColorTip')}
                on={rb.insertDrop === 'tablePen'}
                disabled={disabled}
                onPress={(e) => {
                  closeSiblingPanels(e, rb.closePanels, 'insert')
                  setInsertDrop(rb.insertDrop === 'tablePen' ? null : 'tablePen')
                }}
              >
                <span className="rb-pen-color" style={{ background: pen.color ?? BLACK }} />
                <RbCaret />
              </Tool>
              {rb.insertDrop === 'tablePen' && (
                <div onMouseDown={(e) => e.stopPropagation()}>
                  {palette(pen.color ?? BLACK, t('ribbonTdAutomatic'), (color, theme) =>
                    tools.setPen({ color, theme }),
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
        {TOOLS.map(([tool, glyph, label, tip]) => (
          <Big
            key={tool}
            rb={rb}
            label={t(label)}
            tip={t(tip)}
            icon={<TableIcon name={glyph} size={BIG} />}
            on={tools.tool === tool}
            onMain={() => tools.pickTool(tool)}
          />
        ))}
      </Group>
      <div className="ribbon-sep" />
      <Group label={t('ribbonTdEffects')}>
        <Big
          rb={rb}
          label={t('ribbonTdEffects')}
          icon={<PictureIcon name="effects" size={BIG} />}
          disabled={disabled}
          dropKey="tableEffects"
        >
          <div className="rb-drop">
            <EffectsMenu
              sections={TABLE_EFFECT_SECTIONS}
              onPick={(pick) => {
                setInsertDrop(null)
                tools.addEffect(pick)
              }}
            />
          </div>
        </Big>
      </Group>
    </>
  )
}

/**
 * A length of the table, taken when Enter is pressed or the field is left; blank where the rows or
 * columns picked differ. A cell typed in stays open meanwhile.
 */
function LengthField({
  label,
  glyph,
  emu,
  onCommit,
}: {
  label: string
  glyph: TableGlyph
  emu: number | null
  onCommit: (emu: number, goOn: boolean) => void
}) {
  const { show, parse, step } = useLengths()
  const [draft, setDraft] = useState<string | null>(null)
  const shown = show(emu)
  /** the key the field is being left by; none for a click elsewhere */
  const leaving = useRef<string | null>(null)
  const onBlur = () => {
    const key = leaving.current
    leaving.current = null
    const typed = key === 'Escape' || draft === null || draft === shown ? null : parse(draft)
    setDraft(null)
    if (typed !== null && typed > 0) onCommit(typed, key === 'Enter')
    // back to the text, if there is any
    else if (key) restoreEditSelection()
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const dir = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0
    const next = dir ? step(draft ?? shown, dir) : null
    if (next !== null) setDraft(next)
    else if (e.key === 'Enter' || e.key === 'Escape') {
      leaving.current = e.key
      e.currentTarget.blur()
    } else return
    e.preventDefault()
    e.stopPropagation()
  }
  return (
    <label className="rb-length" data-tip={label}>
      <TableIcon name={glyph} size={ICON} />
      <input
        type="text"
        inputMode="decimal"
        aria-label={label}
        value={draft ?? shown}
        onMouseDown={saveEditSelection}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      />
    </label>
  )
}

export function RibbonTableLayoutTab({ rb }: { rb: RibbonTabCtx }) {
  const { t, table: tools, text, curAlign, setInsertDrop } = rb
  const { target, sizes } = tools
  const disabled = !target
  const menu = (rows: ReactNode) => <div className="rb-drop rb-menu">{rows}</div>
  const rows = <K extends string>(
    items: ReadonlyArray<readonly [value: K, label: string]>,
    onPick: (value: K) => void,
    now?: K | null,
  ) => (
    <MenuRows
      rows={items}
      now={now}
      onPick={(value) => {
        setInsertDrop(null)
        onPick(value)
      }}
    />
  )
  return (
    <>
      <Group
        label={t('ribbonGroupTable')}
        groupId="tblSelect"
        collapse={folding(rb, 'tblSelect', <TableIcon name="select" size={BIG} />)}
      >
        <Big
          rb={rb}
          label={t('ribbonTblSelect')}
          icon={<TableIcon name="select" size={BIG} />}
          disabled={disabled}
          dropKey="tableSelect"
        >
          {menu(
            rows(
              [
                ['table', t('ribbonTblSelectTable')],
                ['cols', t('ribbonTblSelectColumn')],
                ['rows', t('ribbonTblSelectRow')],
              ],
              tools.select,
            ),
          )}
        </Big>
        <RbCheck
          label={t('ribbonTblViewGridlines')}
          on={tools.gridlines}
          onClick={tools.toggleGridlines}
        />
      </Group>
      <div className="ribbon-sep" />
      <Group
        label={t('ribbonGroupRowsCols')}
        groupId="tblRows"
        collapse={folding(rb, 'tblRows', <TableIcon name="below" size={BIG} />)}
      >
        <Big
          rb={rb}
          label={t('appCtxDelete')}
          icon={<TableIcon name="delete" size={BIG} />}
          disabled={disabled}
          dropKey="tableDelete"
        >
          {menu(
            rows(
              [
                ['cols', t('ribbonTblDeleteCols')],
                ['rows', t('ribbonTblDeleteRows')],
                ['table', t('ribbonTblDeleteTable')],
              ],
              tools.remove,
            ),
          )}
        </Big>
        {NEW_LINES.map(([side, label]) => (
          <Big
            key={side}
            rb={rb}
            label={t(label)}
            icon={<TableIcon name={side} size={BIG} />}
            disabled={disabled}
            onMain={() => tools.insert(side)}
          />
        ))}
      </Group>
      <div className="ribbon-sep" />
      <Group
        label={t('ribbonGroupMerge')}
        groupId="tblMerge"
        collapse={folding(rb, 'tblMerge', <TableIcon name="merge" size={BIG} />, true)}
      >
        <Big
          rb={rb}
          label={t('ribbonTblMergeCells')}
          icon={<TableIcon name="merge" size={BIG} />}
          disabled={!tools.canMerge}
          onMain={tools.merge}
        />
        <Big
          rb={rb}
          label={`${t('ribbonTblSplitCells')}…`}
          icon={<TableIcon name="split" size={BIG} />}
          disabled={disabled}
          onMain={tools.openSplit}
        />
      </Group>
      <div className="ribbon-sep" />
      <Group
        label={t('ribbonGroupTblCellSize')}
        groupId="tblCellSize"
        inText
        collapse={folding(rb, 'tblCellSize', <TableIcon name="evenRows" size={BIG} />)}
      >
        <div className="rb-col">
          {(
            [
              ['rows', 'height', 'evenRows', 'ribbonTblRowHeight', 'ribbonTblDistributeRows'],
              ['cols', 'width', 'evenCols', 'ribbonTblColWidth', 'ribbonTblDistributeCols'],
            ] as const
          ).map(([axis, glyph, evenGlyph, label, even]) => (
            <div key={axis} className="rb-row">
              <LengthField
                label={t(label)}
                glyph={glyph}
                emu={sizes && (axis === 'rows' ? sizes.row : sizes.col)}
                onCommit={(emu, goOn) => tools.setSize(axis, emu, goOn)}
              />
              <button
                className="rb-small"
                disabled={disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => tools.distribute(axis)}
              >
                <TableIcon name={evenGlyph} size={ICON} />
                <span>{t(even)}</span>
              </button>
            </div>
          ))}
        </div>
      </Group>
      <div className="ribbon-sep" />
      <Group
        label={t('ribbonGroupAlignment')}
        groupId="tblAlign"
        inText
        collapse={folding(rb, 'tblAlign', <TableIcon name="textMiddle" size={BIG} />)}
      >
        <div className="rb-col">
          <div className="rb-row">
            {TEXT_ALIGNS.map(([align, Icon, label]) => (
              <Tool
                key={align}
                label={t(label)}
                on={curAlign === align}
                disabled={disabled}
                onPress={() => rb.onAlign(align)}
              >
                <Icon size={ICON} />
              </Tool>
            ))}
          </div>
          <div className="rb-row">
            {CELL_ANCHORS.map(([anchor, glyph, label]) => (
              <Tool
                key={anchor}
                label={t(label)}
                on={text.body.anchor === anchor}
                disabled={disabled}
                onPress={() => text.setAnchor(anchor)}
              >
                <TableIcon name={glyph} size={ICON} />
              </Tool>
            ))}
          </div>
        </div>
        <Big
          rb={rb}
          label={t('ribbonTextDirection')}
          icon={<IconTextDirection size={BIG} />}
          disabled={disabled}
          dropKey="tableDirection"
        >
          {menu(
            rows(
              TEXT_DIRECTIONS.map(([vert, label]) => [vert, t(label)] as const),
              text.setDirection,
              text.body.vert as (typeof TEXT_DIRECTIONS)[number][0] | null,
            ),
          )}
        </Big>
        <Big
          rb={rb}
          label={t('ribbonCellMargins')}
          icon={<TableIcon name="margins" size={BIG} />}
          disabled={disabled}
          dropKey="tableMargins"
        >
          {menu(
            <>
              {rows(
                MARGIN_PRESETS.map(([key, label]) => [key, t(label)] as const),
                (key) => tools.setMargins(MARGIN_PRESETS.find(([preset]) => preset === key)![2]),
                tools.margins,
              )}
              <div className="rb-menu-div" />
              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setInsertDrop(null)
                  tools.openMargins()
                }}
              >
                {t('ribbonCustomMargins')}
              </button>
            </>,
          )}
        </Big>
      </Group>
      <div className="ribbon-sep" />
      <Group
        label={t('ribbonGroupTableSize')}
        groupId="tblSize"
        inText
        collapse={folding(rb, 'tblSize', <TableIcon name="width" size={BIG} />)}
      >
        <div className="rb-col">
          <div className="rb-row">
            <LengthField
              label={t('paneSizeHeight')}
              glyph="height"
              emu={sizes && sizes.h}
              onCommit={(emu) => tools.setTableSize('h', emu)}
            />
            <LengthField
              label={t('paneSizeWidth')}
              glyph="width"
              emu={sizes && sizes.w}
              onCommit={(emu) => tools.setTableSize('w', emu)}
            />
          </div>
          <RbCheck
            label={t('paneSizeLockRatio')}
            on={tools.lockRatio}
            disabled={disabled}
            onClick={() => tools.setLockRatio(!tools.lockRatio)}
          />
        </div>
      </Group>
    </>
  )
}
