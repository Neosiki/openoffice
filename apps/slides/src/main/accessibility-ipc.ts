/** The accessibility check and the comments: what the renderer cannot see in a drawn slide. */
import { ipcMain } from 'electron'
import {
  accessibilityFacts,
  getSections,
  getSlideComments,
  type GroupElement,
  type SlideComment,
  type SlideElement,
} from '@genoffice/pptx-engine'
import type { TxnRequest, TxnResult } from '@genoffice/pptx-ops'
import type { AccessibilityFacts, AddTitleOp, PaneComment } from '../shared/ipc'
import { rebuildSlide, sessions, type Session } from './session-state'

/** The top-level object that has, or is, the one a comment is about */
function targetOf(elements: readonly SlideElement[], shapeId: string): string | undefined {
  const has = (el: SlideElement): boolean =>
    String((el as { nvId?: number | string }).nvId ?? '') === shapeId ||
    new RegExp(`^[\\s\\S]*?<p:cNvPr\\b[^>]*\\bid="${shapeId}"`).test(
      el.anchor.originalXml.slice(0, 600),
    ) ||
    ((el as Partial<GroupElement>).children ?? []).some(has)
  return elements.find(has)?.id
}

/** The comments of a slide, each with the object it is about */
export function paneComments(session: Session, slideIndex: number): PaneComment[] {
  const slide = session.opened.deck.slides[slideIndex]
  if (!slide) return []
  return getSlideComments(session.opened.archive, slide.path).map((c: SlideComment) => {
    const sourceId = c.shapeId ? targetOf(slide.elements, c.shapeId) : undefined
    return { ...c, ...(sourceId ? { sourceId } : {}) }
  })
}

export function registerAccessibilityIpc(
  sessionTxn: (session: Session, req: TxnRequest) => TxnResult | null,
): void {
  ipcMain.handle('slides:accessibility-facts', (e): AccessibilityFacts | null => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    return {
      slides: session.opened.deck.slides.map(accessibilityFacts),
      sections: getSections(session.opened),
    }
  })

  ipcMain.handle('slides:add-title', (e, op: AddTitleOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'addTitle',
          target: { slide: op.slideIndex },
          text: op.text,
          ...(op.hidden ? { hidden: true } : {}),
        },
      ],
    })
    const slide = r && rebuildSlide(session, op.slideIndex)
    const sourceId = r?.records?.[0]?.created?.[0]
    return slide && sourceId ? { slide, sourceId } : null
  })
}
