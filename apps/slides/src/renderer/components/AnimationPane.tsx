/**
 * Animation pane (right side) — the current page's animation order list: select/reorder/delete/change trigger.
 * The source of truth lives in the main process (the pptx <p:timing>); the list is owned by useMotion
 * and written back wholesale (setAnimations overwrite-style); this only displays and sends back intents.
 */
import React, { useState } from 'react'
import type { AnimTrigger, AnimationItem } from '../../shared/ipc'
import { animGalleryLabel, motionPathLabel } from '../anim-gallery'
import {
  animPaneLines,
  canMoveAnimations,
  pickAnimLine,
  type AnimLineOf,
} from '../animation-actions'
import { animClassOf } from '../animation-play'
import { useI18n, type StringKey } from '../i18n/locale'
import {
  AnimEffectIcon,
  IconMoveEarlier,
  IconMoveLater,
  IconPlayCurrent,
  IconSidebarCollapse,
  IconStartAfterPrev,
  IconStartOnClick,
  IconStartWithPrev,
  IconTrash,
} from './icons'

const TRIGGER: Record<AnimTrigger, { icon: typeof IconStartOnClick; label: StringKey }> = {
  onClick: { icon: IconStartOnClick, label: 'paneAnimTrigOnClick' },
  withPrev: { icon: IconStartWithPrev, label: 'paneAnimTrigWithPrev' },
  afterPrev: { icon: IconStartAfterPrev, label: 'paneAnimTrigAfterPrev' },
}

/** The class goes with the name: Fade, for one, is both an entrance and an exit. */
const CLASS: Record<ReturnType<typeof animClassOf>, StringKey> = {
  entrance: 'ribbonAnimEntrance',
  emphasis: 'ribbonAnimEmphasis',
  exit: 'ribbonAnimExit',
  path: 'ribbonPathAnimation',
  media: 'ribbonAnimMedia',
}

/** An effect's name in the list: a path by its shape, the effects of our older versions by the names the pane had for them. */
function effectLabel(it: AnimationItem): StringKey {
  if (it.effect === 'motionPath') return motionPathLabel(it) ?? 'paneAnimEffMotionPath'
  if (it.effect === 'flipIn') return 'paneAnimEffFlipIn'
  if (it.effect === 'shrink') return 'paneAnimEffShrink'
  return animGalleryLabel(it.effect) ?? 'ribbonGroupAnimation'
}

export interface AnimationPaneProps {
  slideIndex: number
  items: AnimationItem[]
  /** The rows in hand: picked here, or the effects of the objects picked on the slide */
  selected: number[]
  /** The ones of them picked here */
  picked: number[]
  onSelect: (rows: number[]) => void
  /** Move rows one line up/down */
  onMove: (rows: number[], dir: -1 | 1, lineOf: AnimLineOf) => void
  onDelete: (rows: number[], lineOf: AnimLineOf) => void
  /** Play preview */
  onPreview: () => void
  onCollapse: () => void
}

export function AnimationPane({
  slideIndex,
  items,
  selected,
  picked,
  onSelect,
  onMove,
  onDelete,
  onPreview,
  onCollapse,
}: AnimationPaneProps) {
  const { t } = useI18n()
  // Step numbering: onClick increments; withPrev/afterPrev share the previous entry's number (0 = auto-play)
  // an object's triggered effects count their own clicks, under that object's heading
  const stepNos: number[] = []
  const heads: boolean[] = []
  let no = 0
  items.forEach((it, i) => {
    const head = it.triggerId != null && it.triggerId !== items[i - 1]?.triggerId
    if (head) no = 0
    if (it.trigger === 'onClick' || head) no++
    stepNos.push(no)
    heads.push(head)
  })
  // PowerPoint lists an effect laid out by paragraph as one line until it is opened
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const lines = animPaneLines(items, open)
  const lineOf: AnimLineOf = (row) => lines.find((l) => row >= l.from && row <= l.to)
  /** What a line's own buttons take: the whole selection when the line is part of it */
  const takes = (row: number) => (selected.includes(row) ? selected : [row])
  const toggle = (key: string) => {
    const next = new Set(open)
    if (!next.delete(key)) next.add(key)
    setOpen(next)
    // a folded effect is selected whole
    const line = animPaneLines(items, next).find((l) => l.key === key)
    if (line && line.to > line.from && picked.some((i) => i >= line.from && i <= line.to)) {
      onSelect(pickAnimLine(picked, line, {}))
    }
  }

  return (
    <aside
      className="comments-pane anim-pane"
      onKeyDown={(e) => {
        if ((e.key !== 'Delete' && e.key !== 'Backspace') || !picked.length) return
        // with the focus in the pane the key is the pane's, not the slide's
        e.preventDefault()
        e.stopPropagation()
        onDelete(picked, lineOf)
      }}
    >
      <div className="ai-panel-header">
        <span className="ai-panel-title">{t('paneAnimTitle', { n: slideIndex + 1 })}</span>
        <div className="ai-panel-header-actions">
          <button
            className="ai-header-btn"
            disabled={items.length === 0}
            onClick={onPreview}
            data-tip={t('paneAnimPreview')}
            aria-label={t('paneAnimPreview')}
          >
            <IconPlayCurrent size={16} />
          </button>
          <button
            className="ai-header-btn"
            onClick={onCollapse}
            data-tip={t('paneAnimCollapse')}
            aria-label={t('paneAnimCollapse')}
          >
            <IconSidebarCollapse size={15} />
          </button>
        </div>
      </div>

      <div className="comments-list" tabIndex={-1}>
        {items.length === 0 && (
          <div className="comments-empty">
            <p>{t('paneAnimEmpty')}</p>
            <p className="comments-empty-sub">{t('paneAnimEmptySub')}</p>
          </div>
        )}
        {lines.map((line) => {
          const i = line.from
          const it = items[i]!
          const folded = line.to > line.from
          const on = selected.some((r) => r >= line.from && r <= line.to)
          const start = TRIGGER[it.trigger]
          return (
            <React.Fragment key={i}>
              {heads[i] && (
                <div className="anim-trigger-head">
                  {t('ribbonAnimTriggerOf', { name: it.triggerName ?? '' })}
                </div>
              )}
              <div
                className={`anim-row anim-${animClassOf(it.effect)}${on ? ' selected' : ''}`}
                data-anim-rows={line.to - line.from + 1}
                onClick={(e) =>
                  onSelect(
                    pickAnimLine(picked, line, {
                      range: e.shiftKey,
                      toggle: e.metaKey || e.ctrlKey,
                    }),
                  )
                }
                data-tip={`${t(start.label)} · ${t('paneAnimSeconds', { sec: (it.durationMs / 1000).toFixed(2) })}${it.delayMs ? ` · ${t('paneAnimDelaySeconds', { sec: (it.delayMs / 1000).toFixed(2) })}` : ''}`}
              >
                {line.key ? (
                  <button
                    className={`anim-row-twisty${line.open ? ' open' : ''}`}
                    aria-expanded={!!line.open}
                    aria-label={t(line.open ? 'paneAnimHideSteps' : 'paneAnimShowSteps')}
                    onClick={(e) => {
                      e.stopPropagation()
                      toggle(line.key!)
                    }}
                  >
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path
                        d="M9.25 5.5 15.75 12l-6.5 6.5"
                        stroke="currentColor"
                        strokeWidth="2.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>
                ) : (
                  <span className="anim-row-twisty" aria-hidden />
                )}
                <span className="anim-row-no">{stepNos[i] || ''}</span>
                <span className="anim-row-trigger">
                  <start.icon size={16} />
                </span>
                <span className="anim-row-kind">
                  <AnimEffectIcon kind={it.effect} size={16} />
                </span>
                <span className="anim-row-main">
                  <span className="anim-row-effect">{t(effectLabel(it))}</span>
                  <span className="anim-row-target">
                    {`${t(CLASS[animClassOf(it.effect)])} · ${it.targetName}`}
                    {!folded &&
                      it.paragraph != null &&
                      ` · ${t('paneAnimParaN', { n: it.paragraph + 1 })}`}
                  </span>
                </span>
                <span className="anim-row-actions" onClick={(e) => e.stopPropagation()}>
                  {(
                    [
                      [-1, 'paneMoveUp', IconMoveEarlier],
                      [1, 'paneMoveDown', IconMoveLater],
                    ] as const
                  ).map(([dir, label, Icon]) => (
                    <button
                      key={label}
                      disabled={
                        !canMoveAnimations(
                          { animations: items, selAnims: picked },
                          takes(i),
                          dir,
                          lineOf,
                        )
                      }
                      data-tip={t(label)}
                      aria-label={t(label)}
                      onClick={() => onMove(takes(i), dir, lineOf)}
                    >
                      <Icon size={16} />
                    </button>
                  ))}
                  <button
                    data-tip={t('paneAnimDelete')}
                    aria-label={t('paneAnimDelete')}
                    onClick={() => onDelete(takes(i), lineOf)}
                  >
                    <IconTrash size={16} />
                  </button>
                </span>
              </div>
            </React.Fragment>
          )
        })}
      </div>
    </aside>
  )
}
