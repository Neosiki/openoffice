/** 3D models: picking a file, and keeping in the deck how the editor turned, framed and drew one. */
import { readFile } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { ipcMain, type OpenDialogOptions } from 'electron'
import { model3dViewOf, type SlideElement } from '@genoffice/pptx-engine'
import { MODEL3D_VIEWPORT_RATIO } from '@genoffice/pptx-engine/model3d-view'
import { matchesElementRef } from '@genoffice/pptx-engine/identity'
import type { TxnRequest, TxnResult } from '@genoffice/pptx-ops'
import type { AddModel3dOp, Model3dState, PickedModel3d, SetModel3dViewOp } from '../shared/ipc'
import { tm } from './i18n-main'
import { rebuildSlide, sessions, type Session } from './session-state'

type Txn = (session: Session, req: TxnRequest) => TxnResult | null

/** What PowerPoint's own dialog offers; all but glb are made into one by the editor (to-glb.ts) */
const KINDS = ['glb', 'fbx', 'obj', '3mf', 'ply', 'stl']

const modelOf = (
  session: Session | undefined,
  slideIndex: number,
  sourceId: string,
): SlideElement | undefined =>
  session?.opened.deck.slides[slideIndex]?.elements.find((x) => matchesElementRef(x, sourceId))

export function registerModel3dIpc(
  sessionTxn: Txn,
  sameStep: Txn,
  pickFile: (options: OpenDialogOptions) => Promise<string | null>,
): void {
  ipcMain.handle('slides:pick-model3d', async (e): Promise<PickedModel3d | null> => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const path = await pickFile({
      title: tm('dlgInsert3d'),
      properties: ['openFile'],
      filters: [{ name: tm('filter3d'), extensions: KINDS }],
    })
    if (!path) return null
    const ext = extname(path).slice(1).toLowerCase()
    return {
      name: basename(path, extname(path)),
      kind: (KINDS.includes(ext) ? ext : 'glb') as PickedModel3d['kind'],
      bytes: new Uint8Array(await readFile(path)),
      viewport: Math.round(session.opened.deck.size.cx * MODEL3D_VIEWPORT_RATIO),
    }
  })

  ipcMain.handle('slides:add-model3d', (e, op: AddModel3dOp) => {
    const session = sessions.get(e.sender.id)
    if (!session?.opened.deck.slides[op.slideIndex]) return null
    const { cx, cy } = session.opened.deck.size
    const txn = sessionTxn(session, {
      ops: [
        {
          op: 'addModel3d',
          target: { slide: op.slideIndex },
          bytes: op.bytes,
          ext: 'glb',
          poster: { bytes: new Uint8Array(Buffer.from(op.posterBase64, 'base64')), ext: 'png' },
          offset: {
            x: Math.round((cx - op.frame.cx) / 2),
            y: Math.round((cy - op.frame.cy) / 2),
            ...op.frame,
          },
          viewport: op.viewport,
          name: op.name,
        },
      ],
    })
    if (!txn) return null
    session.fitWidthPx = op.fitWidthPx
    const slide = rebuildSlide(session, op.slideIndex)
    return slide ? { slide, sourceId: txn.records![0]!.created![0]! } : null
  })

  ipcMain.handle('slides:model3d-data', (e, slideIndex: number, sourceId: string) => {
    const session = sessions.get(e.sender.id)
    const el = modelOf(session, slideIndex, sourceId)
    const target = el?.type === 'picture' ? el.model3d?.target : undefined
    const bytes = target ? session!.opened.archive.readBytes(target) : undefined
    return bytes ? new Uint8Array(bytes) : null
  })

  ipcMain.handle(
    'slides:model3d-state',
    (e, slideIndex: number, sourceId: string): Model3dState | null => {
      const session = sessions.get(e.sender.id)
      const el = modelOf(session, slideIndex, sourceId)
      const view = model3dViewOf(el)
      if (!view) return null
      const slideWidth = session!.opened.deck.size.cx
      return {
        view,
        frame: { ...el!.transform.offset },
        slideWidth,
        newViewport: Math.round(slideWidth * MODEL3D_VIEWPORT_RATIO),
      }
    },
  )

  ipcMain.handle('slides:set-model3d-view', (e, op: SetModel3dViewOp) => {
    const session = sessions.get(e.sender.id)
    if (!session?.opened.deck.slides[op.slideIndex]) return null
    const r = (op.sameStep ? sameStep : sessionTxn)(session, {
      ops: [
        {
          op: 'setModel3dView',
          target: { slide: op.slideIndex, el: op.sourceId },
          ...op.rot,
          camera: op.camera,
          viewport: op.viewport,
          offset: op.frame,
          poster: op.posterBase64,
          posterExt: 'png',
        },
      ],
    })
    return r ? rebuildSlide(session, op.slideIndex) : null
  })
}
