import { EventEmitter } from 'node:events'

/**
 * Editors as TabManager meets them: every factory makes a view whose page is an
 * event emitter that closes when told to, and `world` says what each page
 * answers (unsaved changes, an open memo editor). A test file hands these to
 * `vi.mock` through a dynamic import, since mock factories run before its body.
 */

export class FakeContents extends EventEmitter {
  static next = 1
  readonly id = FakeContents.next++
  destroyed = false
  closeCalls = 0
  readonly sent: Array<[string, unknown]> = []
  readonly loads: string[] = []
  focusCalls = 0
  isDestroyed = () => this.destroyed
  isCrashed = () => false
  focus = () => {
    this.focusCalls += 1
  }
  reload = () => undefined
  send = (channel: string, payload?: unknown) => {
    this.sent.push([channel, payload])
  }
  setWindowOpenHandler = () => undefined
  loadURL = (url: string) => {
    this.loads.push(url)
    return Promise.resolve()
  }
  /** the page goes a moment after it was told to, as in Electron */
  close = () => {
    this.closeCalls += 1
    if (world.holdClosing) return
    setImmediate(() => this.destroy())
  }
  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.emit('destroyed')
  }
}

export class FakeView {
  webContents = new FakeContents()
  visible = true
  bounds: { x: number; y: number; width: number; height: number } | null = null
  setVisible = (on: boolean) => {
    this.visible = on
  }
  setBounds = (bounds: { x: number; y: number; width: number; height: number }) => {
    this.bounds = bounds
  }
}

export interface MadeView {
  kind: string
  path: string | undefined
  view: FakeView
  /** how many views made earlier for any file were still there */
  aliveBefore: number
}

export const world = {
  made: [] as MadeView[],
  dirty: new Set<number>(),
  memo: new Set<number>(),
  /** closed pages stay until the test destroys them */
  holdClosing: false,
  /** what a Word page answers, when the test holds the answer back */
  docsAnswer: null as null | ((id: number) => Promise<boolean>),
  reset(): void {
    world.made = []
    world.dirty.clear()
    world.memo.clear()
    world.holdClosing = false
    world.docsAnswer = null
  },
}

function make(kind: string, path?: string): FakeView {
  const aliveBefore = world.made.filter((m) => !m.view.webContents.destroyed).length
  const view = new FakeView()
  world.made.push({ kind, path, view, aliveBefore })
  return view
}

const dirty = (id: number): boolean => world.dirty.has(id)
const yes = () => Promise.resolve(true)

export const electron = { BrowserWindow: class {}, WebContentsView: FakeView, shell: {} }

export const docs = {
  createDocsView: (path?: string) => make('docs', path),
  docsQueryDirty: (contents: FakeContents) =>
    world.docsAnswer ? world.docsAnswer(contents.id) : Promise.resolve(dirty(contents.id)),
  markDocsNewBlank: () => undefined,
  queueDocsAiContent: () => undefined,
  queueDocsCopy: () => undefined,
  requestDocsClose: yes,
  setActiveDocsResolver: () => undefined,
  teardownDocsRenderer: () => undefined,
}
export const sheets = {
  createSheetsView: () => make('sheets'),
  nudgeQueuedWorkbook: () => undefined,
  queueWorkbookForView: (contents: FakeContents, path: string) => {
    const made = world.made.find((m) => m.view.webContents === contents)
    if (made) made.path = path
  },
  requestSheetsClose: yes,
  setActiveSheetsWebContents: () => undefined,
  setSheetsNewBlank: () => undefined,
  sheetsPendingEditCount: (id: number) => (dirty(id) ? 1 : 0),
}
export const slides = {
  createSlidesView: (path?: string) => make('slides', path),
  requestSlidesClose: yes,
  setActiveSlidesWebContents: () => undefined,
  shareSlidesSession: () => undefined,
  slidesIsDirty: dirty,
}
export const pdf = {
  createPdfView: (path?: string) => make('pdf', path),
  clearPdfDirty: () => undefined,
  markPdfUntitledCopy: () => undefined,
  pdfIsDirty: dirty,
  requestPdfClose: yes,
}
export const markdown = {
  createMarkdownView: (path?: string) => make('markdown', path),
  markdownIsDirty: dirty,
  requestMarkdownClose: yes,
}
export const html = {
  createHtmlView: (path?: string) => make('html', path),
  createHtmlPresentView: () => make('html'),
  htmlIsDirty: dirty,
  requestHtmlClose: yes,
}
export const mindmap = {
  createMindmapView: (path?: string) => make('mindmap', path),
  mindmapIsDirty: dirty,
  requestMindmapClose: yes,
}
export const hwp = {
  createHwpView: (path?: string) => make('hwp', path),
  hwpIsDirty: dirty,
  hwpMemoModalOpen: (id: number) => world.memo.has(id),
  requestHwpClose: yes,
}
export const epub = {
  createEpubView: (path?: string) => make('epub', path),
  epubIsDirty: dirty,
  requestEpubClose: yes,
}
export const diagram = {
  createDiagramView: (path?: string) => make('diagram', path),
  diagramIsDirty: dirty,
  diagramTabIdentity: () => null,
  requestDiagramClose: yes,
}
export const whiteboard = {
  createWhiteboardView: (options: { filePath?: string }) => make('whiteboard', options.filePath),
  requestWhiteboardClose: yes,
  whiteboardIsDirty: dirty,
  whiteboardTabIdentity: () => null,
}
export const image = {
  createImageView: (path?: string) => make('image', path),
  imageIsDirty: dirty,
  requestImageClose: yes,
}
export const voice = {
  createVoiceView: () => make('voice'),
  requestVoiceClose: yes,
  voiceIsDirty: dirty,
  voiceIsRecordingIn: () => false,
}
export const video = { createVideoView: () => make('video') }

/** the shell window: `emit` drives its events, `children` are the views attached to it */
export class FakeShellWindow extends EventEmitter {
  webContents = new FakeContents()
  children: FakeView[] = []
  destroyed = false
  isDestroyed = () => this.destroyed
  isFocused = () => true
  isMinimized = () => false
  getContentBounds = () => ({ x: 0, y: 0, width: 1200, height: 800 })
  contentView = {
    addChildView: (view: FakeView) => {
      this.children.push(view)
    },
    removeChildView: (view: FakeView) => {
      this.children = this.children.filter((child) => child !== view)
    },
  }
}
