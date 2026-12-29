// The reader of one open PDF with the app around it: the edit session, the saved answer to the
// first-use notice, and the messages at the end of a pass.
import { getHomePrefs, updateHomePrefs } from '../../../home/prefsStore'
import { preferredOcrLangsFor } from '../../../tools/ocr/runOcrTool'
import { SCAN_MLKIT_NOTICE_TIP_ID } from '../../../tools/scan/scanEnv'
import type { EditorHost } from '../../editorKind'
import type { PdfEditSession } from '../edit/editSession'
import { visiblePageList } from '../edit/saveRequest'
import { pdfPageGeom } from '../view/model'
import { createOcrDevice, type OcrDevice } from './ocrDevice'
import { canvasHasInk, drawPageForOcr } from './ocrPicture'
import {
  createOcrReader,
  type OcrOutcome,
  type OcrReader,
  type OcrReaderOptions,
} from './ocrReader'

/** Pages named in a message before "…". */
const NAMED_PAGES = 8

export interface EditorOcrOptions {
  readonly host: EditorHost
  readonly editSession: PdfEditSession
  readonly currentPage: () => number
  readonly lang: () => string
  /** Tests: a recognizer and a page picture of their own (jsdom has neither). */
  readonly device?: OcrDevice
  readonly draw?: OcrReaderOptions['draw']
  readonly pageInk?: OcrReaderOptions['pageInk']
}

/** The bitmap of a page as the viewer has drawn it. */
function shownPageInk(pageIndex: number): boolean | null {
  const canvas = document.querySelector<HTMLCanvasElement>(
    `.m-pdf-page[data-page="${pageIndex}"] .m-pdf-page-content canvas`,
  )
  return canvas ? canvasHasInk(canvas) : null
}

export function createEditorOcr(options: EditorOcrOptions): OcrReader {
  const { host, editSession } = options
  const { store } = editSession

  const onFinish = ({ read, failed, total }: OcrOutcome) => {
    const shown = visiblePageList(store.getSnapshot(), editSession.getModel().pages.length)
    const numbers = failed.map((i) => shown.indexOf(i) + 1 || i + 1).sort((a, b) => a - b)
    const pages =
      numbers.slice(0, NAMED_PAGES).join(', ') + (numbers.length > NAMED_PAGES ? ' …' : '')
    host.showToast(
      total === 0
        ? host.translate('pdfOcrAllText')
        : failed.length > 0
          ? { message: host.translate('pdfOcrDoneFailed', { pages }), tone: 'error' }
          : host.translate(read > 0 ? 'pdfOcrDone' : 'pdfOcrNoText'),
    )
  }

  return createOcrReader({
    device: options.device ?? createOcrDevice(host.client),
    getModel: () => editSession.getModel(),
    subscribeModel: (listener) => editSession.subscribeModel(listener),
    geomOf: (i) =>
      pdfPageGeom(editSession.getModel(), i, store.getSnapshot().rotations.get(i) ?? 0),
    currentPage: options.currentPage,
    isDeleted: (i) => store.getSnapshot().deleted.has(i),
    isBusy: () => editSession.isSaving(),
    draw: options.draw ?? ((model, i, geom) => drawPageForOcr(model.proxy, i, geom)),
    pageInk: options.pageInk ?? shownPageInk,
    langs: () => preferredOcrLangsFor(options.lang()),
    online: () => navigator.onLine !== false,
    hasConsent: () => getHomePrefs().tipsSeen.includes(SCAN_MLKIT_NOTICE_TIP_ID),
    giveConsent: () => {
      const { tipsSeen } = getHomePrefs()
      // not kept: the notice comes once more, the reading goes on
      void updateHomePrefs(
        { tipsSeen: [...tipsSeen, SCAN_MLKIT_NOTICE_TIP_ID] },
        host.client,
      ).catch(() => {})
    },
    onFinish,
  })
}
