/** SmartArt Design tab of the slides ribbon: PowerPoint's controls, in its order, for a real diagram. */
import { Fragment, type MouseEvent, type ReactNode } from 'react'
import type { SmartArtBranch, SmartArtNodeAction } from '../../shared/ipc'
import { DGM_COLOR_CHOICES } from '../../../../../packages/pptx-engine/src/dgm-colors'
import { DGM_QUICK_STYLES } from '../../../../../packages/pptx-engine/src/dgm-quick-styles'
import type { StringKey } from '../i18n/locale'
import type { SmartArtCommand } from '../smartart-commands'
import {
  canRecolorPictures,
  canRelayDiagram,
  canSmartArtAction,
  canSmartArtBranch,
  changeLayoutChoices,
  colorChoiceLabel,
  colorChoiceSwatches,
  galleryLayoutOf,
  QUICK_STYLE_LABEL,
} from '../smartart-design'
import { SmartArtChoicePreview, SmartArtPreview } from './gallery-previews'
import { IconChartColors, IconIndentDec, IconIndentInc } from './icons'
import {
  BIG,
  GalleryStrip,
  Group,
  RbCaret,
  closeSiblingPanels,
  folding,
  type InsertDropKey,
  type RibbonTabCtx,
} from './ribbon-shared'
import { SmartArtIcon, type SmartArtGlyph } from './smartart-icons'

const COLOR_GROUPS = ['primary', 'colorful', 1, 2, 3, 4, 5, 6] as const

/** how many cards of a gallery the ribbon itself shows, and how wide the pictures are */
const STRIP = 5
const CARD = 62
const ROW = 14

const ADD_SHAPE: ReadonlyArray<[string, SmartArtNodeAction, StringKey]> = [
  ['after', 'addAfter', 'ribbonSmartArtAddShapeAfter'],
  ['before', 'addBefore', 'ribbonSmartArtAddShapeBefore'],
  ['above', 'addAbove', 'ribbonSmartArtAddShapeAbove'],
  ['below', 'addBelow', 'ribbonSmartArtAddShapeBelow'],
  ['assistant', 'addAssistant', 'ribbonSmartArtAddAssistant'],
]

// PowerPoint's order; none of them is ever shown checked
const BRANCHES: ReadonlyArray<[SmartArtBranch, StringKey]> = [
  ['standard', 'ribbonSmartArtBranchStandard'],
  ['both', 'ribbonSmartArtBranchBoth'],
  ['leftHanging', 'ribbonSmartArtBranchLeftHanging'],
  ['rightHanging', 'ribbonSmartArtBranchRightHanging'],
]

/**
 * A button of this tab takes no focus, and takes it from the Text Pane: what was typed there is sent
 * first, and the next key is not for a line whose item has moved.
 */
const press = (e: MouseEvent) => {
  const el = document.activeElement
  if (el instanceof HTMLElement && el.closest('.smartart-pane')) el.blur()
  e.preventDefault()
}

export function RibbonSmartArtTab({ rb }: { rb: RibbonTabCtx }) {
  const { t, closePanels, insertDrop, setInsertDrop, setCollapseOpen } = rb
  const { node, pick, paneOpen, theme, run: command } = rb.smartArt
  if (!node) return null
  const can = (action: SmartArtNodeAction): boolean => canSmartArtAction(node, pick, action)
  // a diagram in a layout this app cannot lay out: its text and Convert only
  const relay = canRelayDiagram(node)
  const layouts = changeLayoutChoices()
  const current = galleryLayoutOf(node)
  const { style, colors } = node.smartArt
  const run = (id: SmartArtCommand, payload?: string): void => {
    setInsertDrop(null)
    setCollapseOpen(null)
    command(id, payload)
  }

  const drop = (
    key: InsertDropKey,
    button: ReactNode,
    small: boolean,
    off: boolean,
    label: string,
    content: ReactNode,
  ) => (
    <div className="rb-drop-wrap">
      <button
        className={`${small ? 'rb-small' : 'rb-big'}${insertDrop === key ? ' active' : ''}`}
        disabled={off}
        data-smartart={key}
        data-tip={label}
        aria-haspopup="menu"
        aria-expanded={insertDrop === key}
        onMouseDown={(e) => {
          press(e)
          e.stopPropagation()
          closeSiblingPanels(e, closePanels, 'insert')
        }}
        onClick={() => setInsertDrop((v) => (v === key ? null : key))}
      >
        {button}
      </button>
      {insertDrop === key && (
        <div className="rb-drop" onMouseDown={(e) => e.stopPropagation()}>
          {content}
        </div>
      )}
    </div>
  )
  const big = (icon: ReactNode, label: string) => (
    <>
      <span className="rb-big-icon">
        {icon}
        <RbCaret />
      </span>
      <span>{label}</span>
    </>
  )
  const small = (
    id: SmartArtCommand,
    icon: ReactNode,
    label: string,
    enabled: boolean,
    checked?: boolean,
  ) => (
    <button
      className={`rb-small${checked ? ' active' : ''}`}
      disabled={!enabled}
      data-smartart={id}
      data-tip={label}
      aria-pressed={checked}
      onMouseDown={press}
      onClick={() => run(id)}
    >
      {icon}
      <span>{label}</span>
    </button>
  )
  const icon = (name: SmartArtGlyph) => <SmartArtIcon name={name} size={ROW} />
  const row = (key: string, on: boolean, label: string, picture: ReactNode, pickIt: () => void) => (
    <button
      key={key}
      className={on ? 'active' : ''}
      role="menuitemradio"
      data-smartart-row={key}
      aria-checked={on}
      onMouseDown={press}
      onClick={pickIt}
    >
      <span className="rb-menu-glyph rb-menu-thumb" aria-hidden="true">
        {picture}
      </span>
      {label}
    </button>
  )
  const card = (
    key: string,
    on: boolean,
    label: string,
    picture: ReactNode,
    pickIt: () => void,
  ) => (
    <button
      key={key}
      className={`rb-table-style${on ? ' active' : ''}`}
      disabled={!relay}
      data-smartart-card={key}
      data-tip={label}
      aria-label={label}
      aria-pressed={on}
      onMouseDown={press}
      onClick={pickIt}
    >
      {picture}
    </button>
  )

  // the galleries draw the diagram's own layout: each colour choice under the style it has,
  // each style in the colours it has
  const paper = `#${theme.lt1 ?? 'FFFFFF'}`
  const shownIn = current ?? 'process'
  const colorChoice = DGM_COLOR_CHOICES.find((c) => c.key === colors)
  const swatches = colorChoice
    ? colorChoiceSwatches(colorChoice, theme)
    : [{ fill: `#${theme.accent1 ?? '4472C4'}`, stroke: paper }]
  const look = DGM_QUICK_STYLES.find((q) => q.key === style) ?? DGM_QUICK_STYLES[0]!
  const styleKeys = DGM_QUICK_STYLES.map((q) => q.key)
  const stylePicture = (key: string, width: number) => (
    <SmartArtChoicePreview
      layout={shownIn}
      swatches={swatches}
      look={DGM_QUICK_STYLES.find((q) => q.key === key)!}
      paper={paper}
      width={width}
    />
  )

  const colorsButton = drop(
    'saColors',
    big(<IconChartColors size={BIG} />, t('ribbonChangeColors')),
    false,
    !relay,
    t('ribbonChangeColors'),
    <div className="rb-menu rb-menu-wide rb-menu-long" role="menu">
      {COLOR_GROUPS.map((group) => (
        <Fragment key={group}>
          <div className="rb-menu-cat">
            {group === 'primary'
              ? t('ribbonSmartArtColorsPrimary')
              : group === 'colorful'
                ? t('ribbonSmartArtColorsColorful')
                : t('ribbonSmartArtAccent', { n: group })}
          </div>
          {DGM_COLOR_CHOICES.filter((c) => c.group === group).map((c) => {
            const label = colorChoiceLabel(c)
            return row(
              c.key,
              colors === c.key,
              t(label.key, label.params),
              <SmartArtChoicePreview
                layout={shownIn}
                swatches={colorChoiceSwatches(c, theme)}
                look={look}
                paper={paper}
              />,
              () => run('smartart-colors', c.key),
            )
          })}
        </Fragment>
      ))}
      <div className="rb-menu-sep" />
      <button
        className={node.smartArt.recolor ? 'active' : ''}
        role="menuitemcheckbox"
        data-smartart="smartart-recolor-pictures"
        aria-checked={!!node.smartArt.recolor}
        disabled={!canRecolorPictures(node)}
        onMouseDown={press}
        onClick={() => run('smartart-recolor-pictures')}
      >
        {t('ribbonSmartArtRecolorPictures')}
      </button>
    </div>,
  )

  return (
    <>
      <Group
        label={t('ribbonGroupSmartArtCreate')}
        groupId="saCreate"
        collapse={folding(rb, 'saCreate', <SmartArtIcon name="addShape" size={BIG} />)}
      >
        {drop(
          'saAddShape',
          big(<SmartArtIcon name="addShape" size={BIG} />, t('ribbonSmartArtAddShape')),
          false,
          !can('addAfter') && !can('addBefore'),
          t('ribbonSmartArtAddShape'),
          <div className="rb-menu" role="menu">
            {ADD_SHAPE.map(([payload, action, key]) => (
              <button
                key={payload}
                role="menuitem"
                disabled={!can(action)}
                onMouseDown={press}
                onClick={() => run('smartart-add-shape', payload)}
              >
                {t(key)}
              </button>
            ))}
          </div>,
        )}
        <div className="rb-col">
          {small(
            'smartart-add-bullet',
            icon('addBullet'),
            t('ribbonSmartArtAddBullet'),
            can('addBullet'),
          )}
          {small(
            'smartart-text-pane',
            icon('textPane'),
            t('ribbonSmartArtTextPane'),
            true,
            paneOpen,
          )}
        </div>
        <div className="rb-col rb-stack3">
          {small(
            'smartart-promote',
            <IconIndentDec size={ROW} />,
            t('ribbonIndentDec'),
            can('promote'),
          )}
          {small(
            'smartart-demote',
            <IconIndentInc size={ROW} />,
            t('ribbonIndentInc'),
            can('demote'),
          )}
          {small(
            'smartart-right-to-left',
            icon('rightToLeft'),
            t('ribbonSmartArtRightToLeft'),
            true,
            !!node.smartArt.rtl,
          )}
        </div>
        <div className="rb-col rb-stack3">
          {small(
            'smartart-move-before',
            icon('moveBefore'),
            t('ribbonSmartArtMoveBefore'),
            can('moveBefore'),
          )}
          {small(
            'smartart-move-after',
            icon('moveAfter'),
            t('ribbonSmartArtMoveAfter'),
            can('moveAfter'),
          )}
          {drop(
            'saBranch',
            <>
              {icon('branch')}
              <span>{t('ribbonSmartArtBranchLayout')}</span>
              <RbCaret />
            </>,
            true,
            !canSmartArtBranch(node, pick),
            t('ribbonSmartArtBranchLayout'),
            <div className="rb-menu" role="menu">
              {BRANCHES.map(([branch, key]) => (
                <button
                  key={branch}
                  role="menuitem"
                  data-smartart-branch={branch}
                  onMouseDown={press}
                  onClick={() => run('smartart-branch', branch)}
                >
                  {t(key)}
                </button>
              ))}
            </div>,
          )}
        </div>
      </Group>
      <div className="ribbon-sep" />
      <GalleryStrip
        rb={rb}
        groupId="saLayouts"
        label={t('ribbonGroupSmartArtLayouts')}
        moreLabel={t('ribbonSmartArtChangeLayout')}
        dropKey="saLayouts"
        icon={<SmartArtIcon name="layouts" size={BIG} />}
        disabled={!relay}
        items={layouts.map((def) => def.layout)}
        current={current ?? null}
        shown={STRIP}
        card={(layout) =>
          card(
            layout,
            layout === current,
            layouts.find((def) => def.layout === layout)!.label,
            <SmartArtPreview layout={layout} width={CARD} />,
            () => run('smartart-layout', layout),
          )
        }
        all={
          <div className="rb-menu rb-menu-wide rb-menu-long" role="menu">
            {layouts.map((def) =>
              row(
                def.layout,
                def.layout === current,
                def.label,
                <SmartArtPreview layout={def.layout} width={40} />,
                () => run('smartart-layout', def.layout),
              ),
            )}
          </div>
        }
      />
      <div className="ribbon-sep" />
      <GalleryStrip
        rb={rb}
        groupId="saStyles"
        label={t('ribbonGroupSmartArtStyles')}
        moreLabel={t('ribbonSmartArtQuickStyles')}
        dropKey="saStyles"
        icon={<SmartArtIcon name="styles" size={BIG} />}
        lead={colorsButton}
        disabled={!relay}
        items={styleKeys}
        current={style && styleKeys.includes(style) ? style : null}
        shown={STRIP}
        card={(key) =>
          card(key, key === style, t(QUICK_STYLE_LABEL[key]!), stylePicture(key, CARD), () =>
            run('smartart-style', key),
          )
        }
        all={
          <div className="rb-menu rb-menu-wide rb-menu-long" role="menu">
            {styleKeys.map((key) =>
              row(key, key === style, t(QUICK_STYLE_LABEL[key]!), stylePicture(key, 40), () =>
                run('smartart-style', key),
              ),
            )}
          </div>
        }
      />
      <div className="ribbon-sep" />
      <Group label={t('ribbonReset')}>
        <button
          className="rb-big"
          disabled={!relay}
          data-smartart="smartart-reset"
          data-tip={t('ribbonSmartArtResetGraphic')}
          onMouseDown={press}
          onClick={() => run('smartart-reset')}
        >
          <span className="rb-big-icon">
            <SmartArtIcon name="reset" size={BIG} />
          </span>
          <span>{t('ribbonSmartArtResetGraphic')}</span>
        </button>
        {drop(
          'saConvert',
          big(<SmartArtIcon name="convert" size={BIG} />, t('ribbonSmartArtConvert')),
          false,
          false,
          t('ribbonSmartArtConvert'),
          <div className="rb-menu" role="menu">
            {(
              [
                ['text', 'ribbonSmartArtConvertToText'],
                ['shapes', 'ribbonSmartArtConvertToShapes'],
              ] as const
            ).map(([to, key]) => (
              <button
                key={to}
                role="menuitem"
                onMouseDown={press}
                onClick={() => run('smartart-convert', to)}
              >
                {t(key)}
              </button>
            ))}
          </div>,
        )}
      </Group>
    </>
  )
}
