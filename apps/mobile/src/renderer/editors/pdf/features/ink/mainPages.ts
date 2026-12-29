// The pages that are worked on, as they lie on the screen. Beside them the same document can show
// a second time, only to look at (`PdfViewer` `secondary`): its pages have the same numbers.
const MAIN = '.m-pdf-scroll[data-main] .m-pdf-page'

export const mainPageElement = (pageIndex: number): HTMLElement | null =>
  document.querySelector<HTMLElement>(`${MAIN}[data-page="${pageIndex}"]`)

export const mainPageElements = (): Iterable<HTMLElement> =>
  document.querySelectorAll<HTMLElement>(`${MAIN}[data-page]`)
