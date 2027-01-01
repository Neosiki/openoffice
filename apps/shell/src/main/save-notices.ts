/**
 * The lines about shared values changed by hand (`projects/bundle/on-save.ts`) and about
 * documents an AI changes (`projects/work/notices.ts`), between the tab manager, which keeps
 * their place free, and the shell's page, which draws them.
 */
import { ipcMain, type WebContents } from 'electron'
import {
  SAVE_NOTICE_ANSWERS,
  SAVE_NOTICE_CHANNELS,
  type AiNotice,
  type SaveNotice,
  type SaveNoticeAnswer,
  type SaveNoticeLine,
} from '../shared/save-notice-api'
import type { TabManager } from './tab-manager'

/** Who has lines. No two of them ever give the same number */
export interface NoticeSource {
  notices(): readonly { tabId: string; notice: SaveNotice | AiNotice }[]
  answer(number: number, answer: SaveNoticeAnswer): Promise<boolean>
}

export interface SaveNoticesDeps {
  /** A tab shows one line: that of the first who has one for it */
  sources(): readonly NoticeSource[]
  tabs(): Pick<
    TabManager,
    'setLineAbove' | 'linePlaces' | 'tabIdForWebContents' | 'focusActiveView'
  > | null
  /** the page with the tab strip; null without a window */
  page(): WebContents | null
}

/** The fields of Electron's `Input` the key of the lines reads */
export interface LineKeyInput {
  type: string
  key: string
  control: boolean
  meta: boolean
  shift: boolean
  alt: boolean
}

/** `SAVE_NOTICE_KEY` */
const isLineKey = ({ type, key, control, meta, shift, alt }: LineKeyInput): boolean =>
  type === 'keyDown' && key === 'F6' && control && !meta && !shift && !alt

const BACK_TO_EDITOR: ReadonlySet<SaveNoticeAnswer> = new Set<SaveNoticeAnswer>([
  'close',
  'keep',
  'stop',
])

export class SaveNotices {
  /** Tabs with a line */
  private tabs = new Set<string>()
  private sent = '[]'

  constructor(private readonly deps: SaveNoticesDeps) {}

  registerIpc(): void {
    const isPage = (sender: WebContents) => sender.id === this.deps.page()?.id
    ipcMain.handle(SAVE_NOTICE_CHANNELS.get, (event) => (isPage(event.sender) ? this.lines() : []))
    ipcMain.on(SAVE_NOTICE_CHANNELS.answer, (event, number: unknown, answer: unknown) => {
      const known = SAVE_NOTICE_ANSWERS.find((each) => each === answer)
      if (isPage(event.sender) && typeof number === 'number' && known) {
        void this.answer(number, known)
      }
    })
    ipcMain.on(SAVE_NOTICE_CHANNELS.measured, (event, number: unknown, height: unknown) => {
      const tabId = this.tabOf(number)
      if (!isPage(event.sender) || tabId === undefined) return
      if (typeof height !== 'number' || !Number.isFinite(height) || height < 0) return
      this.deps.tabs()?.setLineAbove(tabId, Math.ceil(height))
    })
    ipcMain.on(SAVE_NOTICE_CHANNELS.leave, (event) => {
      if (isPage(event.sender)) this.deps.tabs()?.focusActiveView()
    })
  }

  private async answer(number: number, answer: SaveNoticeAnswer): Promise<void> {
    const source = this.deps
      .sources()
      .find((each) => each.notices().some(({ notice }) => notice.number === number))
    const isAnswered = source?.answer(number, answer)
    // the line is gone by now, and the keyboard with it
    if (BACK_TO_EDITOR.has(answer)) this.deps.tabs()?.focusActiveView()
    if (await isAnswered) this.update()
  }

  private all(): ReturnType<NoticeSource['notices']> {
    const byTab = new Map<string, ReturnType<NoticeSource['notices']>[number]>()
    for (const one of this.deps.sources().flatMap((source) => source.notices())) {
      if (!byTab.has(one.tabId)) byTab.set(one.tabId, one)
    }
    return [...byTab.values()]
  }

  private tabOf(number: unknown): string | undefined {
    return this.all().find(({ notice }) => notice.number === number)?.tabId
  }

  /** The notices, or where the documents stand, are other ones now */
  update(): void {
    const tabs = this.deps.tabs()
    const now = new Set(this.all().map(({ tabId }) => tabId))
    const before = this.tabs
    this.tabs = now
    for (const tabId of before) if (!now.has(tabId)) tabs?.setLineAbove(tabId, null)
    // it is drawn, and measured, before the document makes room
    for (const tabId of now) if (!before.has(tabId)) tabs?.setLineAbove(tabId, 0)
    this.send()
  }

  private lines(): SaveNoticeLine[] {
    const places = this.deps.tabs()?.linePlaces()
    return this.all().flatMap(({ tabId, notice }) => {
      const place = places?.get(tabId)
      return place ? [{ ...notice, ...place }] : []
    })
  }

  send(): void {
    const lines = this.lines()
    const text = JSON.stringify(lines)
    if (text === this.sent) return
    this.sent = text
    const page = this.deps.page()
    if (page && !page.isDestroyed()) page.send(SAVE_NOTICE_CHANNELS.changed, lines)
  }

  /** Whether the key goes to the line above the document that has the keyboard */
  takesKey(contentsId: number, input: LineKeyInput): boolean {
    if (!isLineKey(input)) return false
    const tabId = this.deps.tabs()?.tabIdForWebContents(contentsId)
    const page = this.deps.page()
    const inSight = new Set(this.lines().map(({ number }) => number))
    const line = this.all().find((each) => each.tabId === tabId && inSight.has(each.notice.number))
    if (!line || !page || page.isDestroyed()) return false
    page.focus()
    page.send(SAVE_NOTICE_CHANNELS.focus, line.notice.number)
    return true
  }
}
