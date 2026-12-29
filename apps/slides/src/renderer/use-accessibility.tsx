/**
 * Review > Check Accessibility: the pane with what was found, and the ways it is put right. The deck
 * is checked anew after every change while the pane is open.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode, type RefObject } from 'react'
import type { RenderSlide } from '@genoffice/pptx-render'
import type { AccessibilityFacts, SectionInfo } from '../shared/ipc'
import { checkDeck, type A11yIssue } from './a11y-rules'
import type { ActionCtx } from './action-context'
import { flushActiveEdit } from './active-edit'
import { AccessibilityPane, type A11yFixes } from './components/AccessibilityPane'
import { t } from './i18n/locale'
import { renameSectionTo } from './slide-actions'

/** Edits that follow each other closely are checked once */
const SETTLED_MS = 250

export function useAccessibility({
  ctxRef,
  slides,
  sections,
  current,
  open,
  setOpen,
  openOrder,
}: {
  ctxRef: RefObject<ActionCtx>
  slides: RenderSlide[]
  sections: SectionInfo[]
  current: number
  open: boolean
  setOpen: (open: boolean) => void
  /** the Selection Pane: its list is the order things are read in, from the bottom up */
  openOrder: () => void
}): ReactNode {
  const [read, setRead] = useState<{ facts: AccessibilityFacts; slides: RenderSlide[] } | null>(
    null,
  )
  useEffect(() => {
    if (!open) return setRead(null)
    let live = true
    const timer = setTimeout(
      () =>
        void window.slidesApi
          .accessibilityFacts()
          .then((facts) => live && facts && setRead({ facts, slides })),
      SETTLED_MS,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [open, slides, sections])
  const issues = useMemo(
    () =>
      read &&
      checkDeck(read.facts.slides, read.slides, read.facts.sections, [
        t('appSectionUntitled'),
        t('appSectionDefault'),
      ]),
    [read],
  )

  const show = useCallback(({ slideIndex, sourceId }: A11yIssue) => {
    const ctx = ctxRef.current
    void flushActiveEdit(ctx).then(() => {
      ctx.setCurrent(slideIndex)
      ctx.setSelectedIds(sourceId ? [sourceId] : [])
    })
  }, [])

  const fixes = useMemo<A11yFixes>(() => {
    /** The edit, and the slide as it is after it with the object still selected */
    const change = async (
      { slideIndex }: A11yIssue,
      edit: () => Promise<{ slide: RenderSlide; sourceId?: string } | null>,
    ) => {
      await flushActiveEdit(ctxRef.current)
      const r = await edit()
      if (!r) return
      const ctx = ctxRef.current
      ctx.applySlide(slideIndex, r.slide)
      if (r.sourceId && ctx.current === slideIndex) ctx.setSelectedIds([r.sourceId])
    }
    const at = (issue: A11yIssue) => ({
      slideIndex: issue.slideIndex,
      sourceId: issue.sourceId!,
    })
    return {
      show,
      openOrder,
      describe: (issue, text) =>
        void change(issue, () => window.slidesApi.setAltText({ ...at(issue), text })),
      decorate: (issue) =>
        void change(issue, () =>
          window.slidesApi.setAltText({ ...at(issue), text: '', decorative: true }),
        ),
      readable: (issue) =>
        void change(issue, async () => {
          const { slideIndex, sourceId } = at(issue)
          const slide = await window.slidesApi.setElementFont({
            slideIndex,
            sourceIds: [sourceId],
            color: issue.readable!,
          })
          return slide && { slide }
        }),
      header: (issue, side) =>
        void change(issue, () =>
          window.slidesApi.editTable({
            ...at(issue),
            ops: [{ op: 'setTableStyle', [side]: true }],
          }),
        ),
      addTitle: (issue, text, hidden) =>
        void change(issue, () =>
          window.slidesApi.addTitle({ slideIndex: issue.slideIndex, text, hidden }),
        ),
      editTitle: (issue) => {
        show(issue)
        // the slide it is on has to be there first
        setTimeout(() => ctxRef.current.startEdit(issue.sourceId!), 100)
      },
      renameSection: (issue, name) => void renameSectionTo(ctxRef.current, issue.sectionId!, name),
    }
  }, [show, openOrder])

  return open ? (
    <AccessibilityPane
      issues={issues}
      slideIndex={current}
      fixes={fixes}
      onCollapse={() => setOpen(false)}
    />
  ) : null
}
