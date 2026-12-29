/** Playback: how the videos or the sounds picked play in the show, with PowerPoint's groups. */
import { Dropdown } from '@genoffice/ui'
import type { StringKey } from '../i18n/locale'
import type { MediaPlayback, MediaStart } from '../../shared/ipc'
import type { MediaRibbon } from '../use-media-tools'
import { MediaIcon } from './media-icons'
import { BIG, Group, RbCheck, SecondsInput, folding, type RibbonTabCtx } from './ribbon-shared'
import { DropButton } from './RibbonPictureTab'

const VOLUMES: ReadonlyArray<readonly [label: StringKey, volume: number]> = [
  ['ribbonPbVolumeLow', 0.2],
  ['ribbonPbVolumeMedium', 0.5],
  ['ribbonPbVolumeHigh', 0.8],
]
const STARTS: ReadonlyArray<readonly [MediaStart, StringKey]> = [
  ['click', 'ribbonPbStartClick'],
  ['auto', 'ribbonPbStartAuto'],
  ['whenClicked', 'ribbonPbStartObject'],
]
/** A deck has no more slides than this for PowerPoint's Play Across Slides */
const EVERY_SLIDE = 999

type Flag = 'fullScreen' | 'hideWhenStopped' | 'loop' | 'rewind'

export function RibbonPlaybackTab({ rb, tab }: { rb: RibbonTabCtx; tab: MediaRibbon }) {
  const { t, setInsertDrop } = rb
  const { info } = tab
  const { playback, kind } = info
  const video = kind === 'video'
  const off = !info.editable
  const check = (key: Flag, label: StringKey) => (
    <RbCheck
      label={t(label)}
      on={playback[key]}
      disabled={off}
      onClick={() => tab.set({ [key]: !playback[key] })}
    />
  )
  const fade = (key: 'fadeInMs' | 'fadeOutMs', label: StringKey) => (
    <label>
      {t(label)}
      <SecondsInput
        key={`${key}-${tab.sourceId}`}
        ms={playback[key]}
        step={0.25}
        disabled={off}
        label={t(label)}
        onCommit={(ms) => tab.set({ [key]: ms })}
      />
      {t('ribbonSecondsUnit')}
    </label>
  )
  const inBackground =
    info.start === 'auto' && playback.loop && playback.hideWhenStopped && playback.slides > 1
  const plain =
    info.start !== 'auto' && !playback.loop && !playback.hideWhenStopped && playback.slides === 1
  const style = (
    label: StringKey,
    tip: StringKey,
    icon: 'noStyle' | 'background',
    on: boolean,
    patch: Partial<MediaPlayback>,
    start: MediaStart,
  ) => (
    <button
      className={`rb-big${on ? ' active' : ''}`}
      disabled={off}
      data-tip={t(tip)}
      onClick={() => tab.set(patch, start)}
    >
      <span className="rb-big-icon">
        <MediaIcon name={icon} size={BIG} />
      </span>
      <span>{t(label)}</span>
    </button>
  )

  return (
    <>
      <Group label={t('ribbonPreview')}>
        <button className="rb-big" data-tip={t('ribbonPbPlayTip')} onClick={tab.play}>
          <span className="rb-big-icon">
            <MediaIcon name="play" size={BIG} />
          </span>
          <span>{t('ribbonAnimMediaPlay')}</span>
        </button>
      </Group>
      <div className="ribbon-sep" />
      <Group
        label={t('ribbonGroupEditing')}
        groupId="pbEditing"
        collapse={folding(rb, 'pbEditing', <MediaIcon name="trim" size={BIG} />)}
      >
        <button className="rb-big" disabled={off || !tab.trim} onClick={tab.trim}>
          <span className="rb-big-icon">
            <MediaIcon name="trim" size={BIG} />
          </span>
          <span>{t(video ? 'ribbonPbTrimVideo' : 'ribbonPbTrimAudio')}</span>
        </button>
        <div className="rb-anim-timing">
          {fade('fadeInMs', 'ribbonPbFadeIn')}
          {fade('fadeOutMs', 'ribbonPbFadeOut')}
        </div>
      </Group>
      <div className="ribbon-sep" />
      <Group
        label={t(video ? 'ribbonPbVideoOptions' : 'ribbonPbAudioOptions')}
        groupId="pbOptions"
        collapse={folding(rb, 'pbOptions', <MediaIcon name="volume" size={BIG} />)}
      >
        <DropButton
          rb={rb}
          dropKey="mediaVolume"
          label={t('ribbonPbVolume')}
          icon={<MediaIcon name={playback.muted ? 'mute' : 'volume'} size={BIG} />}
          disabled={off}
        >
          <div className="rb-menu">
            {VOLUMES.map(([label, volume]) => (
              <button
                key={label}
                className={!playback.muted && playback.volume === volume ? 'active' : ''}
                onClick={() => {
                  setInsertDrop(null)
                  tab.set({ volume, muted: false })
                }}
              >
                {t(label)}
              </button>
            ))}
            <button
              className={playback.muted ? 'active' : ''}
              onClick={() => {
                setInsertDrop(null)
                tab.set({ muted: !playback.muted })
              }}
            >
              {t('ribbonPbMute')}
            </button>
          </div>
        </DropButton>
        <div className="rb-anim-timing rb-media-start">
          <label>
            {t('ribbonAnimStart')}
            <Dropdown
              disabled={off}
              ariaLabel={t('ribbonAnimStart')}
              value={info.start}
              options={STARTS.map(([value, label]) => ({ value, label: t(label) }))}
              onPick={(start) => tab.set({}, start)}
            />
          </label>
          {video ? (
            check('fullScreen', 'ribbonPbFullScreen')
          ) : (
            <RbCheck
              label={t('ribbonPbAcross')}
              on={playback.slides > 1}
              disabled={off}
              onClick={() => tab.set({ slides: playback.slides > 1 ? 1 : EVERY_SLIDE })}
            />
          )}
          {check('hideWhenStopped', video ? 'ribbonPbHideVideo' : 'ribbonPbHideAudio')}
        </div>
        <div className="rb-anim-timing">
          {check('loop', 'ribbonPbLoop')}
          {check('rewind', 'ribbonPbRewind')}
        </div>
      </Group>
      {!video && (
        <>
          <div className="ribbon-sep" />
          <Group
            label={t('ribbonPbAudioStyles')}
            groupId="pbStyles"
            collapse={folding(rb, 'pbStyles', <MediaIcon name="background" size={BIG} />)}
          >
            {style(
              'ribbonPbNoStyle',
              'ribbonPbNoStyleTip',
              'noStyle',
              plain,
              { loop: false, hideWhenStopped: false, slides: 1 },
              'click',
            )}
            {style(
              'ribbonPbBackground',
              'ribbonPbBackgroundTip',
              'background',
              inBackground,
              { loop: true, hideWhenStopped: true, slides: EVERY_SLIDE },
              'auto',
            )}
          </Group>
        </>
      )}
      <div className="ribbon-sep" />
      <Group label={t('ribbonFileSave')}>
        <button className="rb-big" disabled={!tab.save} onClick={tab.save}>
          <span className="rb-big-icon">
            <MediaIcon name="save" size={BIG} />
          </span>
          <span>{t('ribbonPbSaveMedia')}</span>
        </button>
      </Group>
    </>
  )
}
