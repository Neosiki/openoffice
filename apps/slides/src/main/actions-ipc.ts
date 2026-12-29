/** Action Settings: what a click on an object, or the pointer over it, does in the show. */
import { safeExternalUrl } from '@genoffice/electron-utils'
import { readFile, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { pathToFileURL } from 'node:url'
import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import {
  elementDurableId,
  getElementActions,
  getSlideActions,
  matchesElementRef,
  openPptx,
  readActionSoundBytes,
  type SlideElement,
} from '@genoffice/pptx-engine'
import { readDeckProperties, type TxnRequest, type TxnResult } from '@genoffice/pptx-ops'
import type {
  ActionFileLabels,
  ActionFilePick,
  ObjectActions,
  SetActionsOp,
  SlideActions,
} from '../shared/ipc'
import { DECK_LINK_PROTOCOLS } from '../shared/run-link'
import { actionFilePath, opensAsProgram } from './action-file'
import { rebuildSlide, sessions, type Session } from './session-state'

type Txn = (session: Session, req: TxnRequest) => TxnResult | null

const DECK_EXTS = ['pptx', 'pptm', 'ppsx', 'ppsm', 'potx', 'ppt', 'pps']

const childrenOf = (el: SlideElement | undefined): SlideElement[] =>
  (el as { children?: SlideElement[] } | undefined)?.children ?? []

/** Where a member sits in its group, index by index: the re-read gives every object a new id */
export function memberPlace(group: SlideElement, memberId: string): number[] | null {
  const children = childrenOf(group)
  for (let i = 0; i < children.length; i++) {
    if (children[i]!.id === memberId) return [i]
    const below = memberPlace(children[i]!, memberId)
    if (below) return [i, ...below]
  }
  return null
}

/** The titles and ids of another presentation's slides; none when this app cannot read it. */
async function slidesOf(path: string): Promise<Pick<ActionFilePick, 'slides' | 'slideIds'>> {
  try {
    const other = await openPptx(new Uint8Array(await readFile(path)))
    const slides = readDeckProperties(other).contents.titles
    const ids = [
      ...(other.archive.readText('ppt/presentation.xml') ?? '').matchAll(
        /<p:sldId\b[^>]*\bid="(\d+)"/g,
      ),
    ].map((m) => Number(m[1]))
    return { slides, ...(ids.length === slides.length ? { slideIds: ids } : {}) }
  } catch {
    // it still opens at its first slide
    return {}
  }
}

export function registerActionsIpc(sessionTxn: Txn, pickFile: PickFile): void {
  ipcMain.handle(
    'slides:get-actions',
    (e, slideIndex: number, sourceId: string, groupId?: string): ObjectActions => {
      const session = sessions.get(e.sender.id)
      const slide = session?.opened.deck.slides[slideIndex]
      if (!session || !slide) return {}
      if (groupId) return getElementActions(session.opened, slideIndex, sourceId, groupId)
      const el = slide.elements.find((x) => matchesElementRef(x, sourceId))
      return el ? getElementActions(session.opened, slideIndex, el.id) : {}
    },
  )

  ipcMain.handle('slides:get-slide-actions', (e, slideIndex: number): SlideActions[] => {
    const session = sessions.get(e.sender.id)
    if (!session) return []
    return getSlideActions(session.opened, slideIndex).map(({ elementId, ...actions }) => ({
      sourceId: elementId,
      ...actions,
    }))
  })

  ipcMain.handle('slides:set-actions', (e, op: SetActionsOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    // A javascript:/file: target must never be saved into the package as a URL link;
    // a link to a file is one the show asks about before it opens anything.
    for (const action of [op.click, op.hover]) {
      const link = action?.link
      if (
        link?.kind === 'url' &&
        safeExternalUrl(link.url, { allowedProtocols: DECK_LINK_PROTOCOLS }) === null
      )
        return null
      if (
        (link?.kind === 'file' || link?.kind === 'presentation') &&
        actionFilePath(link.target, session.path ?? null) === null
      )
        return null
    }
    const elements = () => session.opened.deck.slides[op.slideIndex]?.elements ?? []
    const topId = op.groupId ?? op.sourceId
    const top = elements().find((x) => matchesElementRef(x, topId))
    if (!top) return null
    const ref = elementDurableId(top) ?? topId
    const place = op.groupId ? memberPlace(top, op.sourceId) : []
    if (!place) return null
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'setAction',
          target: { slide: op.slideIndex, el: op.sourceId },
          ...(op.groupId ? { group: op.groupId } : {}),
          ...(op.click !== undefined ? { click: op.click } : {}),
          ...(op.hover !== undefined ? { hover: op.hover } : {}),
        },
      ],
    })
    const slide = r && rebuildSlide(session, op.slideIndex)
    if (!slide) return null
    const topAfter = elements().find((x) => matchesElementRef(x, ref))
    const after = place.reduce<SlideElement | undefined>((el, i) => childrenOf(el)[i], topAfter)
    return {
      slide,
      sourceId: after?.id ?? op.sourceId,
      ...(op.groupId && topAfter ? { groupId: topAfter.id } : {}),
    }
  })

  ipcMain.handle('slides:get-action-sound-url', (e, slideIndex: number, rId: string) => {
    const session = sessions.get(e.sender.id)
    const bytes = session && readActionSoundBytes(session.opened, slideIndex, rId)
    return bytes ? `data:audio/wav;base64,${Buffer.from(bytes).toString('base64')}` : null
  })

  ipcMain.handle(
    'slides:pick-action-file',
    async (
      _e,
      kind: 'file' | 'presentation',
      labels: { title: string; filter: string },
    ): Promise<ActionFilePick | null> => {
      const path = await pickFile({
        title: labels.title,
        properties: ['openFile'],
        ...(kind === 'presentation'
          ? { filters: [{ name: labels.filter, extensions: DECK_EXTS }] }
          : {}),
      })
      if (!path) return null
      return {
        target: pathToFileURL(path).href,
        name: basename(path),
        ...(kind === 'presentation' ? await slidesOf(path) : {}),
      }
    },
  )

  // The deck may come from anyone: nothing on this machine opens without a yes, and nothing that runs
  ipcMain.handle(
    'slides:open-action-file',
    async (e, target: string, labels: ActionFileLabels): Promise<boolean> => {
      const session = sessions.get(e.sender.id)
      if (!session || typeof target !== 'string') return false
      const path = actionFilePath(target, session.path ?? null)
      const parent = BrowserWindow.fromWebContents(e.sender) ?? BrowserWindow.getFocusedWindow()
      const say = async (options: Electron.MessageBoxOptions) =>
        parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options)
      const isFile =
        !!path &&
        (await stat(path).then(
          (st) => st.isFile(),
          () => false,
        ))
      if (!path || !isFile || opensAsProgram(path)) {
        await say({
          type: 'warning',
          message: path && isFile ? labels.blocked : labels.missing,
          detail: path ?? target,
        })
        return false
      }
      const { response } = await say({
        type: 'question',
        buttons: [labels.open, labels.cancel],
        defaultId: 1,
        cancelId: 1,
        message: labels.ask.replace('{name}', basename(path)),
        detail: `${path}\n\n${labels.warn}`,
      })
      return response === 0 && (await shell.openPath(path)) === ''
    },
  )
}

/** The app's own open dialog, which remembers the folder; null when the reader cancelled */
type PickFile = (options: Electron.OpenDialogOptions) => Promise<string | null>
