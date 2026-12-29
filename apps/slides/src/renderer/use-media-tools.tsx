/**
 * The media tools: what the Playback tab shows of the videos or the sounds picked, what it does to
 * them, and the Trim dialog. App hands `ribbon` to the ribbon and draws `dialogs`.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { PictureRenderNode } from '@genoffice/pptx-render'
import type { MediaData, MediaPlayback, MediaPlaybackInfo, MediaStart } from '../shared/ipc'
import type { ActionCtx } from './action-context'
import { TrimMediaDialog } from './components/TrimMediaDialog'
import { mediaOnSlide } from './group-members'
import { t } from './i18n/locale'
import { clipOf, DEFAULT_PLAYBACK } from './media-run'

export interface MediaRibbon {
  /** the first of those picked, whose options the tab shows */
  sourceId: string
  info: MediaPlaybackInfo
  set: (patch: Partial<MediaPlayback>, start?: MediaStart) => void
  play: () => void
  /** left out where there is nothing one dialog could trim: several picked */
  trim?: () => void
  save?: () => void
}

/** Time enough for a player to read how long a file of the deck is */
const LENGTH_WAIT_MS = 3000

/** How long the media is, in ms; undefined when a player cannot tell. */
export async function mediaLength(
  media: MediaData | null,
  waitMs = LENGTH_WAIT_MS,
): Promise<number | undefined> {
  if (!media) return undefined
  const el = document.createElement(media.kind)
  return new Promise((resolve) => {
    const done = () => {
      window.clearTimeout(wait)
      const ms = Math.round(el.duration * 1000)
      el.removeAttribute('src')
      resolve(Number.isFinite(ms) && ms > 0 ? ms : undefined)
    }
    const wait = window.setTimeout(done, waitMs)
    el.onloadedmetadata = done
    el.onerror = done
    el.preload = 'metadata'
    el.src = media.dataUrl
  })
}

/** The videos or the sounds picked, when nothing else is and they are of one kind. */
export function pickedMedia(
  nodes: ActionCtx['slide'] extends infer S ? (S extends { nodes: infer N } ? N : never) : never,
  selectedIds: readonly string[],
): PictureRenderNode[] {
  if (!selectedIds.length) return []
  const media = mediaOnSlide(nodes)
  const picked = selectedIds.map((id) => media.find((n) => n.sourceId === id))
  return picked.every((n) => n && n.media === picked[0]!.media)
    ? (picked as PictureRenderNode[])
    : []
}

export function useMediaTools({
  ctxRef,
  view: { slide, current, selectedIds },
  onPlay,
}: {
  ctxRef: { current: ActionCtx }
  view: Pick<ActionCtx, 'slide' | 'current' | 'selectedIds'>
  onPlay: (sourceId: string) => void
}): { ribbon: MediaRibbon | null; dialogs: ReactNode } {
  const picked = useMemo(
    () => (slide ? pickedMedia(slide.nodes, selectedIds).map((n) => n.sourceId) : []),
    [slide, selectedIds],
  )
  const key = picked.join('\n')
  const first = picked[0]
  const [shown, setShown] = useState<{ key: string; info: MediaPlaybackInfo } | null>(null)
  const [trimming, setTrimming] = useState<{ sourceId: string; media: MediaData } | null>(null)

  const read = useCallback(async () => {
    const info = first ? await window.slidesApi.getMediaPlayback(current, first) : null
    return info && { key, info }
  }, [current, first, key])
  // an undo gives the slide anew, and with it what the options were
  useEffect(() => {
    let stale = false
    void read().then((next) => {
      if (!stale) setShown(next)
    })
    return () => {
      stale = true
    }
  }, [read, slide])
  useEffect(() => setTrimming(null), [current])

  const set = useCallback(
    async (patch: Partial<MediaPlayback>, start?: MediaStart) => {
      const ctx = ctxRef.current
      const sourceIds = key.split('\n')
      // a Play in the sequence says how long it lasts, which the trim and the slides it goes on
      // for change as well
      const timed = 'trimStartMs' in patch || 'trimEndMs' in patch || 'slides' in patch
      const at = start ?? (timed && sourceIds.length === 1 ? shown?.info.start : undefined)
      let lengthMs: number | undefined
      if (at && at !== 'whenClicked' && sourceIds.length === 1) {
        const media = await window.slidesApi.getMediaData(current, sourceIds[0]!)
        const { start: from, end } = clipOf(
          { ...DEFAULT_PLAYBACK, ...media?.playback, ...patch },
          ((await mediaLength(media)) ?? NaN) / 1000,
        )
        if (Number.isFinite(end)) lengthMs = Math.round((end - from) * 1000)
      }
      const ok = await window.slidesApi.setMediaPlayback({
        ...patch,
        slideIndex: current,
        sourceIds,
        ...(at ? { start: at } : {}),
        ...(lengthMs ? { lengthMs } : {}),
      })
      if (!ok) return
      ctx.setDirty(true)
      setShown(await read())
      if (at) ctx.setAnimations(await window.slidesApi.getAnimations(current))
    },
    [ctxRef, current, key, read, shown],
  )
  const save = useCallback(async () => {
    if (!first) return
    const r = await window.slidesApi.saveMedia(current, first)
    const { setStatus } = ctxRef.current
    if (r.ok && r.path) setStatus(t('appStatusMediaSaved', { path: r.path }))
    else if (r.error) setStatus(t('appStatusMediaSaveFailed', { error: r.error }))
  }, [ctxRef, current, first])

  const ribbon = useMemo((): MediaRibbon | null => {
    if (!first || !shown) return null
    // from one video to the next the tab stays up: what it shows is on its way
    const info = shown.key === key ? shown.info : { ...shown.info, editable: false }
    const alone = shown.key === key && !key.includes('\n')
    return {
      sourceId: first,
      info,
      set: (patch, start) => void set(patch, start),
      play: () => onPlay(first),
      ...(alone
        ? {
            trim: () =>
              void window.slidesApi.getMediaData(current, first).then((media) => {
                if (media) setTrimming({ sourceId: first, media })
              }),
          }
        : {}),
      ...(alone && info.embedded ? { save: () => void save() } : {}),
    }
  }, [first, key, shown, set, save, onPlay, current])

  return {
    ribbon,
    dialogs: trimming && (
      <TrimMediaDialog
        media={trimming.media}
        onClose={() => setTrimming(null)}
        onOk={(trim) => {
          setTrimming(null)
          void set(trim)
        }}
      />
    ),
  }
}
