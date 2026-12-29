/**
 * Review > Compare: another deck beside the open one. It is read, compared with the deck as it is
 * now, and what is picked in the pane is taken over as one step of the history.
 */
import { ipcMain, type WebContents } from 'electron'
import { basename } from 'node:path'
import {
  compareDecks,
  getSections,
  openPptx,
  type DeckComparison,
  type OpenedPptx,
  type Part,
} from '@genoffice/pptx-engine'
import { buildRenderSlide, type RenderSlide } from '@genoffice/pptx-render'
import { takeOps, type TxnRequest, type TxnResult } from '@genoffice/pptx-ops'
import type { CompareOpened, CompareTakeOp, CompareTaken } from '../shared/ipc'
import {
  buildSlideUpdate,
  getFontMetrics,
  makeMediaResolver,
  sessions,
  type Session,
} from './session-state'

interface Beside {
  session: Session
  name: string
  opened: OpenedPptx
  /** The comparison the pane shows: what is picked is picked in this one */
  shown?: string
}

const beside = new Map<number, Beside>()

/** Every part of the decks beside the open ones */
export function comparedParts(): Set<Part> {
  return new Set([...beside.values()].flatMap(({ opened }) => [...opened.archive.entries.unread()]))
}

export interface CompareHost {
  txn: (session: Session, req: TxnRequest) => TxnResult | null
  /** Asks for the other deck; null when none is picked */
  pick: () => Promise<string | null>
  /** Opens a deck that is only read, asking for its password; null when the person was told why not */
  open: (path: string) => Promise<OpenedPptx | null>
  /** Closes the files of parts that no open deck needs any more */
  letGo: (parts: Set<Part>) => void
  /** The deck has an edit that no element says */
  touched: (session: Session) => void
}

let host: CompareHost | null = null

/** The view shows another deck, or none: what was beside it goes. */
export function endCompare(wcId: number): void {
  const was = beside.get(wcId)
  if (!was) return
  beside.delete(wcId)
  host?.letGo(new Set(was.opened.archive.entries.unread()))
}

export function registerCompareIpc(given: CompareHost): void {
  host = given
  const begin = (wc: WebContents, session: Session, name: string, opened: OpenedPptx) => {
    // the view may have gone, or shown another deck, while the file was read
    if (wc.isDestroyed() || sessions.get(wc.id) !== session) {
      given.letGo(new Set(opened.archive.entries.unread()))
      return null
    }
    endCompare(wc.id)
    beside.set(wc.id, { session, name, opened })
    return { name }
  }

  ipcMain.handle('slides:compare-pick', async (e): Promise<CompareOpened | null> => {
    const session = sessions.get(e.sender.id)
    const path = session && (await given.pick())
    if (!path) return null
    try {
      const opened = await given.open(path)
      return opened && begin(e.sender, session, basename(path), opened)
    } catch (error) {
      console.warn('[slides] the deck to compare with did not open:', error)
      return { name: basename(path), failed: true }
    }
  })

  // an earlier version of the deck, as the timeline keeps it
  ipcMain.handle(
    'slides:compare-bytes',
    async (e, raw: unknown, name: unknown): Promise<CompareOpened | null> => {
      const session = sessions.get(e.sender.id)
      if (!session || !(raw instanceof Uint8Array) || typeof name !== 'string') return null
      try {
        return begin(e.sender, session, name, await openPptx(raw))
      } catch (error) {
        console.warn('[slides] the version to compare with did not open:', error)
        return { name, failed: true }
      }
    },
  )

  const at = (wcId: number): Beside | null => {
    const it = beside.get(wcId)
    return it && sessions.get(wcId) === it.session ? it : null
  }

  ipcMain.handle('slides:compare-read', (e): DeckComparison | null => {
    const it = at(e.sender.id)
    if (!it) return null
    const found = compareDecks(it.session.opened, it.opened)
    it.shown = JSON.stringify(found)
    return found
  })

  ipcMain.handle('slides:compare-slide', (e, index: number): RenderSlide | null => {
    const it = at(e.sender.id)
    const slide = it?.opened.deck.slides[index]
    if (!it || !slide) return null
    return buildRenderSlide(slide, it.opened.deck.size, {
      fitWidthPx: it.session.fitWidthPx,
      media: makeMediaResolver(it.opened, slide.path),
      // the faces a deck brings are only drawn for the one that is open
      metrics: getFontMetrics(it.session.opened),
      slideNo: index + 1,
    })
  })

  ipcMain.handle('slides:compare-take', (e, op: CompareTakeOp): CompareTaken | null => {
    const it = at(e.sender.id)
    if (!it) return null
    const { session, opened } = it
    const found = compareDecks(session.opened, opened)
    // the deck changed under the list: what was picked there may be something else now
    if (JSON.stringify(found) !== it.shown) return null
    const wanted = op.all ? found.slides.map((_s, i) => ({ at: i })) : op.wanted
    const ops = takeOps(session.opened, opened, found, wanted)
    if (!ops?.length) return null
    const before = session.opened.deck.slides.map((s) => s.path)
    if (!given.txn(session, { ops })) return null
    given.touched(session)
    const paths = new Set(
      wanted.flatMap(({ at: i }) => {
        const mine = found.slides[i]?.mine
        return mine === undefined ? [] : [before[mine]!]
      }),
    )
    const now = session.opened.deck.slides.map((s) => s.path)
    return {
      ...buildSlideUpdate(
        session,
        before,
        now.flatMap((path, i) => (paths.has(path) ? [i] : [])),
      ),
      sections: getSections(session.opened),
    }
  })

  ipcMain.handle('slides:compare-end', (e) => endCompare(e.sender.id))
}
