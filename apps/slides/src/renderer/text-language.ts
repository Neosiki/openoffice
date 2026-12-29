/**
 * Review > Language: what each scope of the dialog is marked as now, and the edit its OK makes.
 * PowerPoint breaks lines by this mark, so an older deck whose Hangul breaks inside words is
 * put right by marking it Korean.
 */
import type { RenderNode, RenderTextLayout } from '@genoffice/pptx-render'
import { mergeSlideUpdate } from '../shared/slide-update'
import type { ActionCtx } from './action-context'
import { t } from './i18n/locale'

export type LanguageScope = 'document' | 'slide' | 'selected'

export interface ScopeLanguage {
  /** the language all of the text is marked as; '' when none or several */
  lang: string
  /** the text holds Hangul */
  hangul: boolean
}

export type ScopeLanguages = Record<'document' | 'slide', ScopeLanguage> & {
  /** null when no object with text is selected */
  selected: ScopeLanguage | null
}

/** Whole syllables, letters by themselves, and the parts a Mac may write syllables in */
const HANGUL_RE = /[\u1100-\u11ff\u3131-\u318e\uac00-\ud7a3]/

const layoutsOf = (node: RenderNode): RenderTextLayout[] => {
  if (node.type === 'group') return node.children.flatMap(layoutsOf)
  if (node.type === 'table') return node.cells.flatMap((cell) => (cell.text ? [cell.text] : []))
  return (node.type === 'text' || node.type === 'shape') && node.text ? [node.text] : []
}

function languageOf(nodes: RenderNode[]): ScopeLanguage | null {
  const runs = nodes
    .flatMap(layoutsOf)
    .flatMap((layout) => layout.lines)
    .flatMap((line) => line.runs)
    .filter((run) => run.text.trim())
  if (!runs.length) return null
  const langs = new Set(runs.map((run) => run.lang ?? ''))
  return {
    lang: langs.size === 1 ? [...langs][0]! : '',
    hangul: runs.some((run) => HANGUL_RE.test(run.text)),
  }
}

const NO_TEXT: ScopeLanguage = { lang: '', hangul: false }

export function readScopeLanguages(
  ctx: Pick<ActionCtx, 'slides' | 'slide' | 'selectedIds' | 'findNodeCtx'>,
): ScopeLanguages {
  const picked = ctx.selectedIds.flatMap((id) => ctx.findNodeCtx(id)?.node ?? [])
  return {
    document: languageOf(ctx.slides.flatMap((s) => s.nodes)) ?? NO_TEXT,
    slide: languageOf(ctx.slide?.nodes ?? []) ?? NO_TEXT,
    selected: languageOf(picked),
  }
}

export async function applyTextLanguage(
  ctx: ActionCtx,
  scope: LanguageScope,
  lang: string,
): Promise<void> {
  const update = await window.slidesApi.setTextLanguage({
    lang,
    ...(scope === 'document' ? {} : { slideIndex: ctx.current }),
    ...(scope === 'selected' ? { sourceIds: ctx.selectedIds } : {}),
  })
  if (!update) {
    ctx.setStatus(t('appLangNoText'))
    return
  }
  ctx.setSlides((slides) => mergeSlideUpdate(slides, update))
  ctx.setDirty(true)
}
