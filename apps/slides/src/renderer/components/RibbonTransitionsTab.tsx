/**
 * Transitions tab of the slides ribbon: PowerPoint's transitions with the choices of the one in
 * use, how long it takes and what it sounds like, and what moves the show on from the slide.
 */
import React from 'react'
import { Dropdown } from '@genoffice/ui'
import type { SetTransitionOptionsOp, TransitionInfo, TransitionKind } from '../../shared/ipc'
import { transitionSoundLabel } from '../transition-sounds'
import {
  TRANSITION_CATEGORY_LABEL,
  TRANSITION_GALLERY,
  TRANSITION_KINDS,
  TRANSITION_LABEL,
  transitionVariantLabel,
  transitionVariantsOf,
} from '../transition-options'
import { TRANSITION_PICTURE, transitionPicture } from '../transition-picture'
import {
  IconApplyAll,
  IconEffectOptions,
  IconPlayCurrent,
  IconTransNone,
  IconTransRandom,
} from './icons'
import { BIG, GalleryStrip, Group, RbCheck, SecondsInput, type RibbonTabCtx } from './ribbon-shared'

/** Everything the Transitions tab shows and does. */
export interface TransitionsRibbon {
  info: TransitionInfo
  onPick: (kind: TransitionKind) => void
  onOptions: (patch: Omit<SetTransitionOptionsOp, 'slideIndex'>) => void
  onSound: (choice: TransitionSoundChoice) => void
  onApplyAll: () => void
  onPreview: () => void
}

export type TransitionSoundChoice = 'none' | 'stop' | 'other' | { loop: boolean }

/** How many transitions the ribbon itself shows; the rest are in the list that opens from it. */
const STRIP = 9

function TransitionIcon({ kind }: { kind: TransitionKind }) {
  if (kind === 'none') return <IconTransNone size={BIG} />
  if (kind === 'random') return <IconTransRandom size={BIG} />
  const picture = transitionPicture(kind)
  return (
    <span
      className="rb-trans-picture"
      style={{
        width: TRANSITION_PICTURE.w,
        height: TRANSITION_PICTURE.h,
        ...(picture ? { maskImage: `url(${picture})` } : {}),
      }}
    />
  )
}

export function RibbonTransitionsTab({ rb, tab }: { rb: RibbonTabCtx; tab: TransitionsRibbon }) {
  const { t, hasDoc, currentSlide, dropBig, setInsertDrop, setCollapseOpen } = rb
  const { info } = tab
  const { kind } = info
  const variants = transitionVariantsOf(kind)
  const { durationMs } = info
  const sound = info.sound ?? { kind: 'none' as const }

  const card = (k: TransitionKind) => (
    <button
      key={k}
      className={`rb-big rb-card${k === kind ? ' active' : ''}`}
      disabled={!hasDoc}
      data-transition={k}
      onClick={() => {
        tab.onPick(k)
        setInsertDrop(null)
        setCollapseOpen(null)
      }}
      data-tip={
        k === 'none'
          ? t('ribbonTransNoneTip')
          : t('ribbonTransApplyTip', { name: t(TRANSITION_LABEL[k]) })
      }
    >
      <span className="rb-big-icon">
        <TransitionIcon kind={k} />
      </span>
      <span>{t(TRANSITION_LABEL[k])}</span>
    </button>
  )
  const all = (
    <div className="rb-gallery">
      {(Object.keys(TRANSITION_GALLERY) as Array<keyof typeof TRANSITION_GALLERY>).map((c) => (
        <React.Fragment key={c}>
          <div className="rb-drop-title">{t(TRANSITION_CATEGORY_LABEL[c])}</div>
          <div className="rb-gallery-grid">{TRANSITION_GALLERY[c].map(card)}</div>
        </React.Fragment>
      ))}
    </div>
  )

  return (
    <>
      <Group label={t('ribbonPreview')}>
        <button
          className="rb-big"
          disabled={!hasDoc || kind === 'none'}
          onClick={tab.onPreview}
          data-tip={t('ribbonTransPreviewTip')}
        >
          <span className="rb-big-icon">
            <IconPlayCurrent size={BIG} />
          </span>
          <span>{t('ribbonPreview')}</span>
        </button>
      </Group>
      <div className="ribbon-sep" />
      <GalleryStrip
        rb={rb}
        groupId="transitions"
        label={t('ribbonGroupTransitionToThis')}
        moreLabel={t('ribbonTransMore')}
        dropKey="transMore"
        icon={<TransitionIcon kind="wipe" />}
        disabled={!hasDoc}
        items={TRANSITION_KINDS}
        current={kind}
        shown={STRIP}
        card={card}
        all={all}
      />
      <Group label={t('ribbonEffectOptions')}>
        {dropBig(
          'transOptions',
          <IconEffectOptions size={BIG} />,
          t('ribbonEffectOptions'),
          t('ribbonEffectOptions'),
          <div className="rb-menu">
            {variants.map((variant) => (
              <button
                key={variant}
                className={info.variant === variant ? 'active' : ''}
                data-variant={variant}
                onClick={() => {
                  tab.onOptions({ variant })
                  setInsertDrop(null)
                }}
              >
                {t(transitionVariantLabel(variant))}
              </button>
            ))}
          </div>,
          !hasDoc || variants.length === 0,
        )}
      </Group>
      <div className="ribbon-sep" />
      <Group label={t('ribbonGroupTiming')}>
        <div className="rb-anim-timing">
          <label>
            {t('ribbonAnimDuration')}
            <SecondsInput
              key={`dur-${currentSlide}-${kind}`}
              ms={durationMs}
              step={0.25}
              disabled={!hasDoc || durationMs == null}
              onCommit={(ms) => tab.onOptions({ durationMs: ms })}
            />
            {t('ribbonSecondsUnit')}
          </label>
          <label>
            {t('ribbonTransSound')}
            <Dropdown
              disabled={!hasDoc}
              ariaLabel={t('ribbonTransSound')}
              value={sound.kind === 'file' ? 'current' : sound.kind}
              options={[
                ...(sound.kind === 'file'
                  ? [{ value: 'current' as const, label: transitionSoundLabel(sound.name) }]
                  : []),
                { value: 'none' as const, label: t('ribbonTransSoundNone') },
                { value: 'stop' as const, label: t('ribbonTransSoundStop') },
                { value: 'other' as const, label: t('ribbonTransSoundOther') },
              ]}
              onPick={(choice) => {
                if (choice !== 'current') tab.onSound(choice)
              }}
            />
          </label>
          {/* a loop belongs to a sound: without one there is nothing to repeat */}
          {sound.kind === 'file' && (
            <RbCheck
              label={t('ribbonTransSoundLoop')}
              on={sound.loop}
              onClick={() => tab.onSound({ loop: !sound.loop })}
            />
          )}
        </div>
        <div className="rb-anim-timing">
          <RbCheck
            label={t('ribbonOnMouseClick')}
            on={info.advanceOnClick}
            disabled={!hasDoc}
            onClick={() => tab.onOptions({ advanceOnClick: !info.advanceOnClick })}
          />
          <div className="rb-timing-row">
            <RbCheck
              label={t('ribbonAdvanceAfter')}
              on={info.advanceMs != null}
              disabled={!hasDoc}
              onClick={() => tab.onOptions({ advanceMs: info.advanceMs == null ? 0 : null })}
            />
            <SecondsInput
              key={`after-${currentSlide}`}
              ms={info.advanceMs}
              step={0.5}
              disabled={!hasDoc}
              label={t('ribbonAdvanceAfter')}
              onCommit={(ms) => tab.onOptions({ advanceMs: ms })}
            />
            {t('ribbonSecondsUnit')}
          </div>
        </div>
        <button
          className="rb-big"
          disabled={!hasDoc}
          onClick={tab.onApplyAll}
          data-tip={t('ribbonTransApplyAllTip')}
        >
          <span className="rb-big-icon">
            <IconApplyAll size={BIG} />
          </span>
          <span>{t('ribbonApplyToAll')}</span>
        </button>
      </Group>
    </>
  )
}
