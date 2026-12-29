/**
 * The file a video is exported into. The page encodes it and hands it over piece by piece; it is
 * written beside the place the person picked and takes that name once it is whole, so that a
 * video given up on leaves what was there before.
 */
import { open, rename, rm, type FileHandle } from 'node:fs/promises'
import { ipcMain, type SaveDialogOptions, type WebContents } from 'electron'
import type { VideoFileWrite } from '../shared/ipc'
import { tm } from './i18n-main'

interface OpenVideo {
  owner: number
  file: FileHandle
  path: string
  partPath: string
}

const videos = new Map<number, OpenVideo>()
let nextId = 1

async function close(id: number, keep: boolean): Promise<void> {
  const video = videos.get(id)
  if (!video) return
  videos.delete(id)
  try {
    await video.file.close()
    if (keep) await rename(video.partPath, video.path)
  } finally {
    // after a rename there is nothing left to take away
    await rm(video.partPath, { force: true })
  }
}

/** A window that goes away in the middle leaves no half of a video behind. */
function closeWith(contents: WebContents, id: number): void {
  const give = () => void close(id, false).catch(() => {})
  contents.once('destroyed', give)
  contents.once('did-navigate', give)
}

export function registerVideoExportIpc(
  pickSavePath: (options: SaveDialogOptions) => Promise<string | null>,
): void {
  ipcMain.handle('slides:video-file-open', async (e, defaultName: string) => {
    const path = await pickSavePath({
      title: tm('dlgExportVideo'),
      defaultPath: defaultName,
      filters: [{ name: 'MP4', extensions: ['mp4'] }],
    })
    if (!path) return null
    const id = nextId++
    const partPath = `${path}.${process.pid}-${id}.part`
    const file = await open(partPath, 'w')
    videos.set(id, { owner: e.sender.id, file, path, partPath })
    closeWith(e.sender, id)
    return { id, path }
  })

  // The muxer comes back to fill in the headers: positions are of the whole file
  ipcMain.handle('slides:video-file-write', async (e, op: VideoFileWrite): Promise<void> => {
    const video = videos.get(op.id)
    if (video?.owner !== e.sender.id) throw new Error('video export: the file is closed')
    const { buffer, byteOffset, byteLength } = op.data
    const bytes = Buffer.from(buffer, byteOffset, byteLength)
    for (let done = 0; done < bytes.length;) {
      const { bytesWritten } = await video.file.write(
        bytes,
        done,
        bytes.length - done,
        op.position + done,
      )
      done += bytesWritten
    }
  })

  ipcMain.handle('slides:video-file-close', async (e, id: number, keep: boolean): Promise<void> => {
    if (videos.get(id)?.owner === e.sender.id) await close(id, keep)
  })
}
