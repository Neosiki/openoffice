/** The videos and the sounds of a slide: where a player finds them, how the show plays them, saving one as a file. */
import { writeFile } from 'node:fs/promises'
import { ipcMain, type SaveDialogOptions } from 'electron'
import {
  animTargets,
  elementSpid,
  getMediaPlayback,
  getMediaStart,
  narrationSpids,
  partBytes,
  type PictureElement,
  type Slide,
} from '@genoffice/pptx-engine'
import type { TxnRequest, TxnResult } from '@genoffice/pptx-ops'
import type {
  MediaData,
  MediaPlaybackInfo,
  SaveMediaResult,
  SetMediaPlaybackOp,
} from '../shared/ipc'
import { tm } from './i18n-main'
import { playedMediaUrl, sessions, type Session } from './session-state'

type Txn = (session: Session, req: TxnRequest) => TxnResult | null

export const AV_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  // Chromium refuses to even load video/quicktime, but demuxes QuickTime bytes
  // fine through the ISO-BMFF path when served as video/mp4
  mov: 'video/mp4',
  webm: 'video/webm',
  avi: 'video/x-msvideo',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
}

/** The video or the sound with this id, members of groups included, and the id its timing names it by. */
function findMedia(
  slide: Slide | undefined,
  sourceId: string,
): { el: PictureElement; spid: number } | null {
  if (!slide) return null
  for (const [spid, { el }] of animTargets(slide)) {
    if (el.id === sourceId) return el.type === 'picture' && el.media ? { el, spid } : null
  }
  // a file that repeats a shape id leaves the later one out of the targets
  const el = slide.elements.find((x) => x.id === sourceId)
  return el?.type === 'picture' && el.media ? { el, spid: elementSpid(el) ?? -1 } : null
}

/** The objects of a slide the show does not draw while they are not playing: narration icons among them. */
export function hiddenMediaIds(slide: Slide): string[] {
  const narration = new Set(narrationSpids(slide))
  if (!narration.size && !slide.bodySuffix.includes('showWhenStopped=')) return []
  return [...animTargets(slide)].flatMap(([spid, { el }]) =>
    el.type === 'picture' &&
    el.media &&
    (narration.has(spid) || getMediaPlayback(slide, spid).hideWhenStopped)
      ? [el.id]
      : [],
  )
}

export function registerMediaIpc(
  sessionTxn: Txn,
  pickSavePath: (options: SaveDialogOptions) => Promise<string | null>,
): void {
  // External links return as they are
  ipcMain.handle('slides:media-data', (e, slideIndex: number, sourceId: string) => {
    const session = sessions.get(e.sender.id)
    const slide = session?.opened.deck.slides[slideIndex]
    const found = findMedia(slide, sourceId)
    const media = found?.el.media
    if (!session || !slide || !media?.target) return null
    const playback = getMediaPlayback(slide, found!.spid)
    if (media.external)
      return { kind: media.kind, dataUrl: media.target, playback } satisfies MediaData
    const ext = media.target.split('.').pop()?.toLowerCase() ?? ''
    const mime = AV_MIME[ext] ?? (media.kind === 'video' ? 'video/mp4' : 'audio/mpeg')
    const url = playedMediaUrl(session.opened, media.target, mime)
    return url ? ({ kind: media.kind, dataUrl: url, playback } satisfies MediaData) : null
  })

  ipcMain.handle(
    'slides:get-media-playback',
    (e, slideIndex: number, sourceId: string): MediaPlaybackInfo | null => {
      const slide = sessions.get(e.sender.id)?.opened.deck.slides[slideIndex]
      const found = findMedia(slide, sourceId)
      if (!slide || !found) return null
      const { kind, external } = found.el.media!
      return {
        kind,
        playback: getMediaPlayback(slide, found.spid),
        start: getMediaStart(slide, found.spid),
        editable: slide.elements.includes(found.el),
        embedded: !external,
      }
    },
  )

  ipcMain.handle('slides:set-media-playback', (e, op: SetMediaPlaybackOp): boolean => {
    const session = sessions.get(e.sender.id)
    if (!session) return false
    const { slideIndex, sourceIds, ...fields } = op
    return !!sessionTxn(session, {
      ops: sourceIds.map((el) => ({
        op: 'setMediaPlayback',
        target: { slide: slideIndex, el },
        ...fields,
      })),
    })
  })

  ipcMain.handle(
    'slides:save-media',
    async (e, slideIndex: number, sourceId: string): Promise<SaveMediaResult> => {
      const session = sessions.get(e.sender.id)
      const found = findMedia(session?.opened.deck.slides[slideIndex], sourceId)
      const media = found?.el.media
      const part =
        media?.target && !media.external
          ? session!.opened.archive.entries.get(media.target)
          : undefined
      if (!media?.target || !part) return { ok: false }
      const ext = media.target.split('.').pop()!.toLowerCase()
      const named = (found!.el.name || media.kind).replace(/[\\/:*?"<>|]/g, '_')
      const path = await pickSavePath({
        title: tm('dlgSaveMedia'),
        defaultPath: named.toLowerCase().endsWith(`.${ext}`) ? named : `${named}.${ext}`,
        filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
      })
      if (!path) return { ok: false }
      try {
        await writeFile(path, partBytes(part))
        return { ok: true, path }
      } catch (err) {
        return { ok: false, error: String(err) }
      }
    },
  )
}
