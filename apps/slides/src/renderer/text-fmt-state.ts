/**
 * The on/off character formats the font buttons show pressed: at the caret while text is typed in,
 * and otherwise when all of the picked text has them (a mixed pick shows unpressed, as in PowerPoint).
 */
import type { GlyphRun } from '@genoffice/pptx-render'

export interface TextFmtState {
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  superscript: boolean
  subscript: boolean
}

const KEYS = ['bold', 'italic', 'underline', 'strike', 'superscript', 'subscript'] as const

export function sameTextFmt(a: TextFmtState, b: TextFmtState): boolean {
  return KEYS.every((k) => a[k] === b[k])
}

/** the formats at the caret / selection of the text being edited (the overlay's contentEditable) */
export function liveTextFmt(): TextFmtState {
  const on = (cmd: string) => {
    try {
      return document.queryCommandState(cmd)
    } catch {
      return false
    }
  }
  return {
    bold: on('bold'),
    italic: on('italic'),
    underline: on('underline'),
    strike: on('strikeThrough'),
    superscript: on('superscript'),
    subscript: on('subscript'),
  }
}

/** what all of the runs have; null without any */
export function textFmtOf(runs: readonly GlyphRun[]): TextFmtState | null {
  if (!runs.length) return null
  const all = (on: (run: GlyphRun) => boolean) => runs.every(on)
  return {
    bold: all((r) => r.bold),
    italic: all((r) => r.italic),
    underline: all((r) => r.underline),
    strike: all((r) => !!r.strike),
    superscript: all((r) => (r.baselinePct ?? 0) > 0),
    subscript: all((r) => (r.baselinePct ?? 0) < 0),
  }
}
