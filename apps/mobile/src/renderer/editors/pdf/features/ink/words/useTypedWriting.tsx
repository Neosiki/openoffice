// The lasso's [To text]: reads the picked handwriting line by line, lets the person correct it, and
// puts a text box in its place, in one undo step, or copies the words. What is picked and is no
// writing (a marker, an underline, a shape) stays as it is.
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import type { PdfFeatureContext } from '../../../edit/types'
import { freeTextDraftAt, newFreeTextDrawing, unitRgbToHex } from '../../text/freeTextModel'
import { DEFAULT_TEXT_FONT, uncoverableChars } from '../../text/textModel'
import {
  lassoSelection,
  planDelete,
  type LassoPage,
  type LassoPlan,
  type LassoSelection,
} from '../lasso/lassoModel'
import { TypedSheet } from './TypedSheet'
import { typedLook, typedText } from './typedText'
import { documentWriting } from './writingModel'
import { WritingModelSheet } from './WritingModelSheet'
import { writtenLines, type WrittenLine } from './writtenLines'

interface Typing {
  readonly pageIndex: number
  readonly lines: readonly WrittenLine[]
  /** Null while it is read */
  readonly text: string | null
  readonly problem: string | null
}

export interface TypedWriting {
  /** Whether any of it is writing: the menu has no [To text] otherwise. */
  canType(page: LassoPage, sel: LassoSelection): boolean
  type(page: LassoPage, sel: LassoSelection): void
  readonly sheets: ReactNode
}

/** `pageOf`: the page as the lasso sees it now. `run` puts the batch into the edits. */
export function useTypedWriting(
  ctx: PdfFeatureContext,
  pageOf: (pageIndex: number) => LassoPage,
  run: (plan: LassoPlan, pageIndex: number) => boolean,
): TypedWriting {
  const { services, t, lang } = ctx
  const writing = documentWriting(services)
  const [typing, setTyping] = useState<Typing | null>(null)
  const [sheet, setSheet] = useState<'model' | 'typed' | null>(null)
  /** Counts what was asked for: a late answer is for the sheet it was asked by. */
  const asked = useRef(0)

  // the selection makes a new array each time, of the same strokes while they stay the same
  const lines = useMemo(() => {
    let last: LassoSelection['strokes'] = []
    return (page: LassoPage, { strokes }: LassoSelection): readonly WrittenLine[] => {
      if (strokes.length !== last.length || strokes.some((s, i) => s !== last[i])) last = strokes
      return last.length === 0 ? [] : writtenLines(page.pageIndex, last, page.geom)
    }
  }, [])

  const read = async (now: Typing) => {
    if (!writing) return
    const own = ++asked.current
    const { reader, view } = writing.model
    setTyping({ ...now, text: null, problem: null })
    setSheet('typed')
    try {
      const readings: (readonly string[])[] = []
      for (const line of now.lines) {
        readings.push(await reader.read(view.tag!, line))
        if (asked.current !== own) return
      }
      setTyping({ ...now, text: typedText(readings), problem: null })
    } catch {
      if (asked.current === own) setTyping({ ...now, text: '', problem: t('pdfWordsReadFailed') })
    }
  }
  const readRef = useRef(read)
  readRef.current = read
  const typingRef = useRef(typing)
  typingRef.current = typing
  const onReady = useCallback(() => {
    if (typingRef.current) void readRef.current(typingRef.current)
  }, [])

  const close = () => {
    asked.current++
    setSheet(null)
  }

  const type = async (page: LassoPage, sel: LassoSelection) => {
    if (!writing) return
    const own = ++asked.current
    const now: Typing = {
      pageIndex: page.pageIndex,
      lines: lines(page, sel),
      text: null,
      problem: null,
    }
    const { phase } = await writing.model.look(lang)
    if (asked.current !== own) return
    if (phase === 'none') {
      services.showToast({ message: t('pdfWordsNotHere'), tone: 'error' })
      return
    }
    setTyping(now)
    if (phase === 'ready') await read(now)
    else setSheet('model')
  }

  const toBox = async (text: string) => {
    const look = typing && typedLook(typing.lines)
    if (!typing || !look) return
    const { pageIndex } = typing
    const say = (problem: string) => setTyping((now) => now && { ...now, problem })
    // glyphs no font of the app has would be missing in the saved file
    const own = asked.current
    const bad = await uncoverableChars(
      (chars, font, bold) => services.engine().canDrawText(chars, font, bold),
      text,
      DEFAULT_TEXT_FONT,
    ).catch(() => [])
    if (asked.current !== own) return
    if (bad.length > 0) return say(t('pdfTextCannotDraw', { chars: bad.join(' ') }))

    const page = pageOf(pageIndex)
    const keys = new Set(typing.lines.flatMap(({ items }) => items.map(({ key }) => key)))
    const plan = planDelete(page, lassoSelection(page, keys))
    if (plan.refused > 0) return say(t('pdfInkLassoHasReplies'))
    const draft = freeTextDraftAt(
      pageIndex,
      look.at[0],
      look.at[1],
      {
        fontSize: look.fontSize,
        color: unitRgbToHex(look.color),
        font: DEFAULT_TEXT_FONT,
        bold: false,
      },
      page.geom,
    )
    const drawing = newFreeTextDrawing({ ...draft, value: text }, page.geom)
    if (!drawing) return
    close()
    run(
      {
        ...plan,
        ops: [...plan.ops, { op: 'addDrawing', id: services.newId(), drawing }],
        select: [...plan.select, { opIndex: plan.ops.length, paths: 1, box: true }],
      },
      pageIndex,
    )
  }

  const copy = async (text: string) => {
    const copied = await writing?.copy(text)
    services.showToast(
      copied
        ? { message: t('pdfWordsCopied') }
        : { message: t('pdfWordsCopyFailed'), tone: 'error' },
    )
    if (copied) close()
  }

  return {
    canType: (page, sel) => writing !== null && lines(page, sel).length > 0,
    type: (page, sel) => void type(page, sel),
    sheets: writing && (
      <>
        <WritingModelSheet
          open={sheet === 'model'}
          model={writing.model}
          t={t}
          showToast={services.showToast}
          onReady={onReady}
          onClose={close}
        />
        <TypedSheet
          open={sheet === 'typed'}
          text={typing?.text ?? null}
          problem={typing?.problem ?? null}
          t={t}
          onBox={(text) => void toBox(text)}
          onCopy={(text) => void copy(text)}
          onClose={close}
        />
      </>
    ),
  }
}
