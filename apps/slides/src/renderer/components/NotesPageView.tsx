/**
 * View > Notes Page: the current slide's page of notes as its master lays it out, the slide on top
 * and the notes under it, typed in place. Page Up and Page Down or the wheel go through the deck.
 */
import { useEffect, useRef, useState } from 'react'
import type { RenderSlide } from '@genoffice/pptx-render'
import type { NotesPages } from '../../shared/ipc'
import { notesPageLayout, pageTextStyle } from '../../shared/notes-page'
import { useFieldAutocorrect } from '../autocorrect-field'
import { useI18n } from '../i18n/locale'
import { SlideThumb } from '../SlideThumb'

/** Room left around the page */
const MARGIN = 48
/** One turn of a wheel, or a flick of a trackpad, is one page */
const WHEEL_MS = 250
/** PowerPoint's notes are 12 pt */
const NOTES_PT = 12

export function NotesPageView({
  slide,
  current,
  /** what the page is made from changed: it is read again */
  version,
  images,
  notes,
  onNotesChange,
  onNotesBlur,
  onStep,
}: {
  slide: RenderSlide
  current: number
  version: unknown
  images: Map<string, HTMLImageElement>
  notes: string
  onNotesChange: (text: string) => void
  onNotesBlur: () => void
  /** a page back (-1) or on (1) */
  onStep: (by: -1 | 1) => void
}) {
  const { t } = useI18n()
  const viewRef = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState({ w: 600, h: 800 })
  const [pages, setPages] = useState<NotesPages | null>(null)
  const autocorrect = useFieldAutocorrect()
  const turnedAt = useRef(0)

  useEffect(() => {
    const el = viewRef.current
    if (!el) return
    const measure = () =>
      setRoom({
        w: Math.max(160, el.clientWidth - MARGIN),
        h: Math.max(160, el.clientHeight - MARGIN),
      })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    let live = true
    void window.slidesApi.notesPages([current]).then((found) => live && setPages(found))
    return () => {
      live = false
    }
  }, [current, slide, version])

  const layout = pages && notesPageLayout(room, slide.widthPx / slide.heightPx, pages.frames)
  const box = (r: { x: number; y: number; w: number; h: number }) => ({
    left: r.x,
    top: r.y,
    width: r.w,
    height: r.h,
  })
  return (
    <div
      ref={viewRef}
      className="notes-page-view"
      onWheel={(e) => {
        if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) < 8) return
        const field = e.target instanceof HTMLTextAreaElement ? e.target : null
        // the notes scroll first, and turn the page from their end
        if (field) {
          const left = field.scrollHeight - field.clientHeight - field.scrollTop
          if (e.deltaY < 0 ? field.scrollTop > 0 : left > 1) return
        }
        if (e.timeStamp - turnedAt.current < WHEEL_MS) return
        turnedAt.current = e.timeStamp
        onStep(e.deltaY > 0 ? 1 : -1)
      }}
    >
      {layout && (
        <div className="notes-page" style={{ width: layout.w, height: layout.h }}>
          {layout.slide && (
            <div className="notes-page-slide" style={box(layout.slide)}>
              <SlideThumb slide={slide} images={images} width={layout.slide.w} />
            </div>
          )}
          {pages.texts[0]?.map((text) => (
            <div
              key={text.type}
              className="notes-page-aside"
              data-ph={text.type}
              style={pageTextStyle(text, pages.frames.page, layout.scale, 'px')}
            >
              {text.text}
            </div>
          ))}
          {layout.notes && (
            <textarea
              ref={autocorrect}
              className="notes-page-text"
              style={{ ...box(layout.notes), fontSize: (NOTES_PT / 72) * layout.scale }}
              value={notes}
              placeholder={t('appNotesClickToAdd')}
              aria-label={t('appNotesLabel')}
              onChange={(e) => onNotesChange(e.target.value)}
              onBlur={onNotesBlur}
              onKeyDown={(e) => {
                if (e.key !== 'PageDown' && e.key !== 'PageUp') return
                e.preventDefault()
                onStep(e.key === 'PageDown' ? 1 : -1)
              }}
            />
          )}
        </div>
      )}
    </div>
  )
}
