/** The laid-out pages of a Word document: the ones on the screen, or made aside for the PDF. */
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { Lang } from '@genoffice/i18n'
import { PaginationPreview } from '../../../../../../docs/src/renderer/components/PaginationPreview'
import type { DocxParsed } from '../contract'
import { pagesOnScreen, type LaidOutPages } from '../page/pagesOnScreen'
import { openPreviewSource } from '../page/previewSource'
import '../page/page.css'

export interface PageSource extends LaidOutPages {
  dispose(): void
}

const POLL_MS = 60
/** Page counts in a row that have to be the same. */
const STEADY = 3
const LONGEST_WAIT_MS = 120_000

export async function openPages(
  parsed: () => Promise<DocxParsed>,
  lang: Lang,
): Promise<PageSource> {
  const shown = await pagesOnScreen()
  if (shown && shown.pages.length > 0) return { ...shown, dispose: () => undefined }

  const root = document.createElement('div')
  root.className = 'm-docx-page-scope m-docx-page-stack'
  root.lang = lang
  root.setAttribute('aria-hidden', 'true')
  root.style.cssText =
    'position:fixed;left:-30000px;top:0;right:auto;bottom:auto;width:1200px;height:1200px;visibility:hidden;pointer-events:none'
  root.style.setProperty('--docx-paper-zoom', '1')
  document.body.append(root)
  const source = openPreviewSource(root, await parsed().catch(dropped(root)), lang)
  const holder = document.createElement('div')
  holder.style.display = 'contents'
  root.append(holder)
  const view = createRoot(holder)
  const dispose = () => {
    view.unmount()
    source.dispose()
    root.remove()
  }
  try {
    const preview = await source.ready
    view.render(
      createElement(PaginationPreview, {
        ...preview,
        onClose: () => undefined,
        onExportPdf: () => undefined,
        suppressEscape: true,
      }),
    )
    const pagesNow = () => [...root.querySelectorAll<HTMLElement>('.pv-page')]
    const deadline = Date.now() + LONGEST_WAIT_MS
    let pages: HTMLElement[] = []
    for (let same = 0; same < STEADY && Date.now() < deadline;) {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS))
      const now = pagesNow()
      same = now.length > 0 && now.length === pages.length ? same + 1 : 0
      pages = now
    }
    if (pages.length === 0) throw new Error('The document has no pages.')
    return { root, pages, dispose }
  } catch (reason) {
    dispose()
    throw reason
  }
}

const dropped = (root: HTMLElement) => (reason: unknown) => {
  root.remove()
  throw reason
}
