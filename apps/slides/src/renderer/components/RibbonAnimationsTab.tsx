/**
 * Animations tab of the slides ribbon: PowerPoint's effects for what is picked on the slide or
 * in the Animation Pane, the options of the one in use, what starts it, its timing and its place.
 */
import React, { useEffect, useRef, useState } from 'react'
import { Dropdown } from '@genoffice/ui'
import type { AnimEffectKind, AnimTrigger, AnimationItem } from '../../shared/ipc'
import type { AnimSequence } from '../animation-actions'
import { animGalleryKindOf, animOptionGroups, type AnimOptionPatch } from '../anim-effect-options'
import {
  animGalleryFor,
  MOTION_PATH_CUSTOM,
  MOTION_PATH_GALLERY,
  motionPathBox,
  motionPathFamilyEntry,
  type AnimGalleryClass,
  type AnimSelectionText,
} from '../anim-gallery'
import { animClassOf } from '../animation-play'
import type { PathDrawKind } from '../motion-path-edit'
import type { StringKey } from '../i18n/locale'
import {
  AnimEffectIcon,
  IconAnimNone,
  IconAnimPainter,
  IconAnimStar,
  IconAnimTrigger,
  IconEffectOptions,
  IconMoveEarlier,
  IconMoveLater,
  IconNavPane,
  IconPlayCurrent,
  IconSparkle,
} from './icons'
import { BIG, GalleryStrip, Group, RbCaret, SecondsInput, type RibbonTabCtx } from './ribbon-shared'
import { closeSiblingPanels } from './ribbon-shared'

/** Everything the Animations tab shows and does. */
export interface AnimationsRibbon {
  /** Something is picked an effect can go on: objects on the slide, or rows of the pane */
  canPick: boolean
  /** The text of what is picked, which some effects need */
  text: AnimSelectionText
  /** What is picked is one video or sound: PowerPoint offers the media effects only then */
  media: boolean
  /** Steps of the effects in hand, whose timing the tab shows; none when nothing picked has one */
  items: AnimationItem[]
  /** The gallery entry the effects in hand all are */
  current: AnimEffectKind | null
  /** Which of the timing values the effects in hand differ in */
  mixed: Record<'trigger' | 'durationMs' | 'delayMs' | 'triggerId', boolean>
  onApply: (effect: AnimEffectKind | 'none') => void
  onAdd: (effect: AnimEffectKind, motionPath?: string) => void
  onApplyPath: (path: string) => void
  onHover: (effect: AnimEffectKind, motionPath?: string) => void
  onHoverEnd: () => void
  onTiming: (
    patch: { trigger?: AnimTrigger; durationMs?: number; delayMs?: number } & AnimOptionPatch,
  ) => void
  /** Effect Options > Sequence; null when the effects in hand are not on text or not alike */
  sequence: AnimSequence | null
  canSequence: boolean
  onSequence: (mode: AnimSequence) => void
  onMotionPath: (path: string) => void
  onReversePath: () => void
  onPathLocked: (locked: boolean) => void
  pathEditing: boolean
  onEditPath: () => void
  /** Draws a path of one's own on the slide */
  drawing: PathDrawKind | null
  onDrawPath: (kind: PathDrawKind) => void
  /** Trigger > On Click of: the objects a click on which can start an effect */
  listObjects: () => Promise<Array<{ sourceId: string; name: string }>>
  onTrigger: (sourceId: string | null) => void
  canMove: { earlier: boolean; later: boolean }
  onMove: (dir: -1 | 1) => void
  paneOpen: boolean
  onTogglePane: () => void
  painter: 'once' | 'continuous' | null
  onPainterClick: () => void
  onPainterDoubleClick: () => void
  /** Effects on the slide, which Preview plays */
  count: number
  onPreview: () => void
  autoPreview: boolean
  onToggleAutoPreview: () => void
}

const CLASS_TITLE: Record<AnimGalleryClass, StringKey> = {
  entr: 'ribbonAnimEntrance',
  emph: 'ribbonAnimEmphasis',
  exit: 'ribbonAnimExit',
  media: 'ribbonAnimMedia',
}

/** The ribbon's own few, before the list with all of them: the entrances most decks are made of. */
const STRIP: readonly AnimEffectKind[] = [
  'appear',
  'fade',
  'flyIn',
  'ascend',
  'splitIn',
  'wipe',
  'shapeIn',
  'fadedZoom',
]

const classOf = (effect: AnimEffectKind): AnimGalleryClass => {
  const cls = animClassOf(effect)
  return cls === 'emphasis' ? 'emph' : cls === 'exit' ? 'exit' : cls === 'media' ? 'media' : 'entr'
}

/** How much taller than wide a slide's units are: a path's are parts of its width and of its height. */
const SLIDE_RATIO = 9 / 16

/** A small drawing of a motion path, in the ribbon's own lines. */
function PathIcon({ path, size = BIG }: { path: string; size?: number }) {
  const box = motionPathBox(path)
  const k = 16 / Math.max(box.w, box.h * SLIDE_RATIO, 0.001)
  const x = 12 - (box.x + box.w / 2) * k
  const y = 12 - (box.y + box.h / 2) * k * SLIDE_RATIO
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d={path.replace(/\s*E\s*$/, '')}
        transform={`translate(${x} ${y}) scale(${k} ${k * SLIDE_RATIO})`}
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

type Tab = 'entr' | 'emph' | 'exit' | 'path' | 'media'

/** The list with every effect: a tab per class, the effects under PowerPoint's headings. */
function AllEffects({
  tab,
  t,
  start,
  onPick,
  onPickPath,
}: {
  tab: AnimationsRibbon
  t: RibbonTabCtx['t']
  start: Tab
  onPick: (effect: AnimEffectKind) => void
  onPickPath: (path: string) => void
}) {
  const [open, setOpen] = useState<Tab>(start)
  const tabs: Array<[Tab, StringKey]> = [
    ['entr', 'ribbonAnimEntrance'],
    ['emph', 'ribbonAnimEmphasis'],
    ['exit', 'ribbonAnimExit'],
    ['path', 'ribbonPathAnimation'],
    ...(tab.media ? [['media', 'ribbonAnimMedia'] as [Tab, StringKey]] : []),
  ]
  // a short dwell, so that sweeping across the list does not start a preview per row
  const dwell = useRef<number | null>(null)
  const leave = () => {
    if (dwell.current) window.clearTimeout(dwell.current)
    dwell.current = null
    tab.onHoverEnd()
  }
  const hover = (effect: AnimEffectKind, path?: string) => ({
    onMouseEnter: () => {
      if (dwell.current) window.clearTimeout(dwell.current)
      dwell.current = window.setTimeout(() => tab.onHover(effect, path), 350)
    },
    onMouseLeave: leave,
  })
  useEffect(
    () => () => {
      if (dwell.current) window.clearTimeout(dwell.current)
    },
    [],
  )
  const family = tab.items[0] && motionPathFamilyEntry(tab.items[0])
  return (
    <div className="rb-gallery rb-fx-gallery" onMouseLeave={leave}>
      <div className="rb-seg" role="tablist">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={open === key}
            className={open === key ? 'active' : ''}
            onClick={() => setOpen(key)}
          >
            {t(label)}
          </button>
        ))}
      </div>
      {open === 'path' ? (
        <>
          {MOTION_PATH_GALLERY.map((section) => (
            <React.Fragment key={section.title}>
              <div className="rb-drop-title">{t(section.title)}</div>
              <div className="rb-fx-grid">
                {section.entries.map((entry) => (
                  <button
                    key={entry.id}
                    className={family?.id === entry.id ? 'active' : ''}
                    data-anim-path-family={entry.id}
                    onClick={() => onPickPath(entry.variants[0]!.path)}
                    {...hover('motionPath', entry.variants[0]!.path)}
                  >
                    <PathIcon path={entry.variants[0]!.path} size={20} />
                    <span>{t(entry.label)}</span>
                  </button>
                ))}
              </div>
            </React.Fragment>
          ))}
          <div className="rb-drop-title">{t('ribbonPathCatCustom')}</div>
          <div className="rb-fx-grid">
            {MOTION_PATH_CUSTOM.map((c) => (
              <button
                key={c.kind}
                className={tab.drawing === c.kind ? 'active' : ''}
                data-anim-path-draw={c.kind}
                onClick={() => tab.onDrawPath(c.kind)}
              >
                <PathIcon path={c.icon} size={20} />
                <span>{t(c.label)}</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        animGalleryFor(open, tab.text).map((section, i) => (
          <React.Fragment key={i}>
            {section.title && <div className="rb-drop-title">{t(section.title)}</div>}
            <div className="rb-fx-grid">
              {section.entries.map((a) => (
                <button
                  key={a.kind}
                  className={
                    tab.current && animGalleryKindOf(tab.current) === a.kind ? 'active' : ''
                  }
                  data-anim-effect={a.kind}
                  onClick={() => onPick(a.kind)}
                  {...(open === 'media' ? {} : hover(a.kind))}
                >
                  <span>{t(a.label)}</span>
                </button>
              ))}
            </div>
          </React.Fragment>
        ))
      )}
    </div>
  )
}

function TriggerMenu({
  tab,
  t,
  onDone,
}: {
  tab: AnimationsRibbon
  t: RibbonTabCtx['t']
  onDone: () => void
}) {
  const [rows, setRows] = useState<Array<{ sourceId: string; name: string }>>([])
  const list = useRef(tab.listObjects)
  useEffect(() => {
    let stale = false
    void list.current().then((r) => {
      if (!stale) setRows(r)
    })
    return () => {
      stale = true
    }
  }, [])
  const current = tab.mixed.triggerId ? null : (tab.items[0]?.triggerId ?? null)
  return (
    <div className="rb-menu rb-menu-long">
      <div className="rb-drop-title">{t('ribbonAnimTriggerOnClickOf')}</div>
      {rows.map((row) => (
        <button
          key={row.sourceId}
          className={row.sourceId === current ? 'active' : ''}
          data-anim-trigger={row.sourceId}
          onClick={() => {
            tab.onTrigger(row.sourceId === current ? null : row.sourceId)
            onDone()
          }}
        >
          {row.name}
        </button>
      ))}
    </div>
  )
}

/** Effect Options: what the effect in use can be set to, then how it takes the text. */
function EffectOptions({
  tab,
  t,
  onDone,
}: {
  tab: AnimationsRibbon
  t: RibbonTabCtx['t']
  onDone: () => void
}) {
  const item = tab.current ? tab.items[0] : undefined
  const path = item?.effect === 'motionPath' && item.motionPath ? item : undefined
  const family = path && motionPathFamilyEntry(path)
  const row = (key: string, label: string, active: boolean, run: () => void) => (
    <button
      key={key}
      className={active ? 'active' : ''}
      data-anim-option={key}
      onClick={() => {
        run()
        onDone()
      }}
    >
      {label}
    </button>
  )
  const sections: Array<{ title: StringKey; rows: React.ReactNode[] }> = [
    ...(family
      ? [
          {
            title: family.heading,
            rows: family.variants.map((v) =>
              row(`path:${v.id}`, t(v.label), path.pathPreset === v.id, () =>
                tab.onMotionPath(v.path),
              ),
            ),
          },
        ]
      : []),
    ...(path
      ? [
          {
            title: 'ribbonPathHeadOrigin' as StringKey,
            rows: [
              row('origin:unlocked', t('ribbonPathUnlocked'), !path.pathLocked, () =>
                tab.onPathLocked(false),
              ),
              row('origin:locked', t('ribbonPathLocked'), !!path.pathLocked, () =>
                tab.onPathLocked(true),
              ),
            ],
          },
          {
            title: 'ribbonPathHeadPath' as StringKey,
            rows: [
              row('path:edit', t('appCtxEditPoints'), tab.pathEditing, tab.onEditPath),
              row('path:reverse', t('ribbonPathReverse'), false, tab.onReversePath),
            ],
          },
        ]
      : []),
    ...(item
      ? animOptionGroups(item).map((g) => ({
          title: g.title,
          rows: g.rows.map((r) =>
            row(`${g.id}:${r.id}`, r.label ? t(r.label) : (r.text ?? ''), r.active, () =>
              tab.onTiming(r.patch),
            ),
          ),
        }))
      : []),
    ...(tab.canSequence
      ? [
          {
            title: 'ribbonEffectSequence' as StringKey,
            rows: (
              [
                ['asOne', 'ribbonSeqAsOneObject'],
                ['allAtOnce', 'ribbonSeqAllAtOnce'],
                ['byParagraph', 'ribbonAnimByPara'],
              ] as const
            ).map(([mode, label]) =>
              row(`sequence:${mode}`, t(label), tab.sequence === mode, () => tab.onSequence(mode)),
            ),
          },
        ]
      : []),
  ]
  return (
    <div className="rb-menu rb-menu-long">
      {sections.map((s, i) => (
        <React.Fragment key={s.title + i}>
          {i > 0 && <div className="rb-menu-sep" />}
          <div className="rb-drop-title">{t(s.title)}</div>
          {s.rows}
        </React.Fragment>
      ))}
    </div>
  )
}

export function RibbonAnimationsTab({ rb, tab }: { rb: RibbonTabCtx; tab: AnimationsRibbon }) {
  const { t, hasDoc, dropBig, insertDrop, setInsertDrop, setCollapseOpen, closePanels } = rb
  const [first] = tab.items
  const usable = hasDoc && tab.canPick
  const current = tab.current && animGalleryKindOf(tab.current)
  const labelOf = (kind: AnimEffectKind): StringKey | undefined => {
    if (kind === 'motionPath') return 'ribbonPathAnimation'
    return (['entr', 'emph', 'exit', 'media'] as const)
      .flatMap((cls) => animGalleryFor(cls, 'textBox').flatMap((s) => s.entries))
      .find((a) => a.kind === kind)?.label
  }
  const card = (kind: AnimEffectKind | 'none') =>
    kind === 'none' ? (
      <button
        key="none"
        className="rb-big rb-card"
        disabled={!hasDoc || tab.items.length === 0}
        onClick={() => tab.onApply('none')}
        data-tip={t('ribbonAnimNoneTip')}
      >
        <span className="rb-big-icon">
          <IconAnimNone size={BIG} />
        </span>
        <span>{t('ribbonNone')}</span>
      </button>
    ) : (
      <button
        key={kind}
        className={`rb-big rb-card${current === kind ? ' active' : ''}`}
        disabled={!usable}
        data-anim-effect={kind}
        onClick={() => (kind === 'motionPath' ? undefined : tab.onApply(kind))}
        onMouseEnter={() => {
          if (usable && kind !== 'motionPath') hoverStart(kind)
        }}
        onMouseLeave={hoverStop}
        data-tip={t('ribbonAnimApplyTip', {
          cls: t(kind === 'motionPath' ? 'ribbonPathAnimation' : CLASS_TITLE[classOf(kind)]),
          name: t(labelOf(kind) ?? 'ribbonGroupAnimation'),
        })}
      >
        <span className="rb-big-icon">
          <AnimEffectIcon kind={kind} size={BIG} />
        </span>
        <span>{t(labelOf(kind) ?? 'ribbonGroupAnimation')}</span>
      </button>
    )
  const dwell = useRef<number | null>(null)
  const hoverStart = (kind: AnimEffectKind) => {
    if (dwell.current) window.clearTimeout(dwell.current)
    dwell.current = window.setTimeout(() => tab.onHover(kind), 350)
  }
  const hoverStop = () => {
    if (dwell.current) window.clearTimeout(dwell.current)
    dwell.current = null
    tab.onHoverEnd()
  }
  const startTab: Tab =
    current === 'motionPath' ? 'path' : current ? classOf(current) : tab.media ? 'media' : 'entr'
  // the list closes with the pick, folded into its group or opened from the strip
  const done = () => {
    setInsertDrop(null)
    setCollapseOpen(null)
  }

  return (
    <>
      <Group label={t('ribbonPreview')}>
        <div className="rb-drop-wrap">
          <button
            className="rb-big"
            disabled={!hasDoc || tab.count === 0}
            onClick={tab.onPreview}
            data-tip={t('ribbonAnimPreviewTip')}
          >
            <span className="rb-big-icon">
              <IconPlayCurrent size={BIG} />
            </span>
            <span>{t('ribbonPreview')}</span>
          </button>
          <button
            className={`rb-split-more${insertDrop === 'animPreview' ? ' active' : ''}`}
            disabled={!hasDoc}
            aria-label={t('ribbonAutoPreview')}
            data-tip={t('ribbonAutoPreview')}
            onMouseDown={(e) => {
              e.stopPropagation()
              closeSiblingPanels(e, closePanels, 'insert')
            }}
            onClick={() => setInsertDrop((v) => (v === 'animPreview' ? null : 'animPreview'))}
          >
            <RbCaret />
          </button>
          {insertDrop === 'animPreview' && (
            <div className="rb-drop" onMouseDown={(e) => e.stopPropagation()}>
              <div className="rb-menu" role="menu">
                <button
                  role="menuitemcheckbox"
                  aria-checked={tab.autoPreview}
                  className={tab.autoPreview ? 'active' : ''}
                  onClick={() => {
                    tab.onToggleAutoPreview()
                    done()
                  }}
                >
                  {t('ribbonAutoPreview')}
                </button>
              </div>
            </div>
          )}
        </div>
      </Group>
      <div className="ribbon-sep" />
      <GalleryStrip
        rb={rb}
        groupId="animation"
        label={t('ribbonGroupAnimation')}
        moreLabel={t('ribbonAnimMore')}
        dropKey="animMore"
        icon={<IconAnimStar size={BIG} />}
        disabled={!usable}
        items={['none', ...STRIP]}
        current={current}
        shown={STRIP.length + 1}
        card={card}
        all={
          <AllEffects
            tab={tab}
            t={t}
            start={startTab}
            onPick={(effect) => {
              tab.onApply(effect)
              done()
            }}
            onPickPath={(path) => {
              tab.onApplyPath(path)
              done()
            }}
          />
        }
      />
      <Group label={t('ribbonEffectOptions')}>
        {dropBig(
          'animOptions',
          <IconEffectOptions size={BIG} />,
          t('ribbonEffectOptions'),
          t('ribbonEffectOptions'),
          <EffectOptions tab={tab} t={t} onDone={done} />,
          !hasDoc ||
            !first ||
            !(
              tab.canSequence ||
              (tab.current && (animOptionGroups(first).length > 0 || first.effect === 'motionPath'))
            ),
        )}
      </Group>
      <div className="ribbon-sep" />
      <Group label={t('ribbonGroupAdvancedAnim')}>
        {dropBig(
          'addanim',
          <IconSparkle size={BIG} />,
          t('ribbonAddAnimation'),
          t('ribbonAddAnimationTip'),
          <AllEffects
            tab={{ ...tab, current: null, items: [] }}
            t={t}
            start="entr"
            onPick={(effect) => {
              tab.onAdd(effect)
              done()
            }}
            onPickPath={(path) => {
              tab.onAdd('motionPath', path)
              done()
            }}
          />,
          !usable,
        )}
        <button
          className={`rb-big ${tab.paneOpen ? 'active' : ''}`}
          disabled={!hasDoc}
          onClick={tab.onTogglePane}
          data-tip={t('ribbonAnimPaneTip')}
        >
          <span className="rb-big-icon">
            <IconNavPane size={BIG} />
          </span>
          <span>{t('ribbonAnimPane')}</span>
        </button>
        {dropBig(
          'animTrigger',
          <IconAnimTrigger size={BIG} />,
          t('ribbonAnimTrigger'),
          t('ribbonAnimTrigger'),
          <TriggerMenu tab={tab} t={t} onDone={done} />,
          !hasDoc || !first || animClassOf(first.effect) === 'media',
        )}
        <button
          className={`rb-big ${tab.painter ? 'active' : ''}`}
          disabled={!hasDoc || tab.items.length === 0}
          data-tip={
            tab.painter === 'continuous'
              ? t('ribbonAnimPainterTipContinuous')
              : tab.painter === 'once'
                ? t('ribbonAnimPainterTipOnce')
                : t('ribbonAnimPainterTip')
          }
          onClick={tab.onPainterClick}
          onDoubleClick={(e) => {
            e.preventDefault()
            tab.onPainterDoubleClick()
          }}
        >
          <span className="rb-big-icon">
            <IconAnimPainter size={BIG} />
          </span>
          <span>{t('ribbonAnimPainter')}</span>
        </button>
      </Group>
      <div className="ribbon-sep" />
      <Group label={t('ribbonGroupTiming')}>
        <div className="rb-anim-timing">
          <label>
            {t('ribbonAnimStart')}
            <Dropdown<AnimTrigger | ''>
              disabled={!first}
              value={tab.mixed.trigger ? '' : (first?.trigger ?? 'onClick')}
              tip={t('ribbonAnimTriggerTip')}
              options={(
                [
                  ['onClick', 'ribbonAnimOnClick'],
                  ['withPrev', 'ribbonAnimWithPrev'],
                  ['afterPrev', 'ribbonAnimAfterPrev'],
                ] as const
              ).map(([value, label]) => ({ value, label: t(label) }))}
              onPick={(trigger) => trigger && tab.onTiming({ trigger })}
            />
          </label>
          <label>
            {t('ribbonAnimDuration')}
            <SecondsInput
              ms={first && !tab.mixed.durationMs ? first.durationMs : null}
              step={0.1}
              disabled={!first}
              label={t('ribbonAnimDurationTip')}
              onCommit={(durationMs) => tab.onTiming({ durationMs })}
            />
            {t('ribbonSecondsUnit')}
          </label>
          <label>
            {t('ribbonAnimDelay')}
            <SecondsInput
              ms={first && !tab.mixed.delayMs ? first.delayMs : null}
              step={0.1}
              disabled={!first}
              label={t('ribbonAnimDelayTip')}
              onCommit={(delayMs) => tab.onTiming({ delayMs })}
            />
            {t('ribbonSecondsUnit')}
          </label>
        </div>
        <div className="rb-anim-timing">
          {(
            [
              [-1, 'ribbonAnimMoveEarlier', IconMoveEarlier, tab.canMove.earlier],
              [1, 'ribbonAnimMoveLater', IconMoveLater, tab.canMove.later],
            ] as const
          ).map(([dir, label, Icon, on]) => (
            <button key={label} className="rb-check" disabled={!on} onClick={() => tab.onMove(dir)}>
              <Icon size={16} />
              <span>{t(label)}</span>
            </button>
          ))}
        </div>
      </Group>
    </>
  )
}
