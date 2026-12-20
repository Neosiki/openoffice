import {
  RangeSetBuilder,
  StateEffect,
  StateField,
  type Extension,
  type Text,
} from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import { t } from '../i18n/locale'

const BASE64_MARKER = ';base64,'
const MIN_BASE64_PAYLOAD_LEN = 256
const MIN_BASE64_LINE_LEN = MIN_BASE64_PAYLOAD_LEN + BASE64_MARKER.length

export const refreshBase64Decorations = StateEffect.define<null>()

function isBase64Code(code: number): boolean {
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    (code >= 48 && code <= 57) ||
    code === 43 ||
    code === 47 ||
    code === 61
  )
}

function formatByteSize(charCount: number): string {
  const approxBytes = Math.round((charCount * 3) / 4)
  if (approxBytes >= 1024 * 1024) return `${(approxBytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(approxBytes / 1024))} KB`
}

class Base64Widget extends WidgetType {
  constructor(
    readonly len: number,
    readonly badgeText: string,
    readonly tooltipText: string,
  ) {
    super()
  }

  eq(other: Base64Widget): boolean {
    return (
      other.len === this.len &&
      other.badgeText === this.badgeText &&
      other.tooltipText === this.tooltipText
    )
  }

  toDOM(view: EditorView): HTMLElement {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'cm-base64-badge'
    button.title = this.tooltipText
    button.setAttribute('aria-label', this.tooltipText)
    button.textContent = this.badgeText
    button.addEventListener('click', () => {
      const pos = view.posAtDOM(button)
      view.dispatch({ selection: { anchor: pos + 1 }, scrollIntoView: true })
      view.focus()
    })
    return button
  }
}

function buildBase64Decorations(doc: Text): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  let offset = 0
  const iter = doc.iterLines()
  while (!iter.next().done) {
    const line = iter.value
    if (line.length >= MIN_BASE64_LINE_LEN) {
      let searchAt = 0
      while (searchAt < line.length) {
        const idx = line.indexOf(BASE64_MARKER, searchAt)
        if (idx === -1) break
        const start = idx + BASE64_MARKER.length
        let end = start
        while (end < line.length && isBase64Code(line.charCodeAt(end))) {
          end++
        }
        const len = end - start
        if (len >= MIN_BASE64_PAYLOAD_LEN) {
          const size = formatByteSize(len)
          builder.add(
            offset + start,
            offset + end,
            Decoration.replace({
              widget: new Base64Widget(
                len,
                t('base64Badge', { size }),
                t('base64Tooltip', { size }),
              ),
              inclusive: false,
            }),
          )
        }
        searchAt = Math.max(start + 1, end)
      }
    }
    offset += line.length + 1
  }
  return builder.finish()
}

export const base64Decorations = StateField.define<DecorationSet>({
  create: (state) => buildBase64Decorations(state.doc),
  update(deco, tr) {
    if (tr.effects.some((e) => e.is(refreshBase64Decorations))) {
      return buildBase64Decorations(tr.newDoc)
    }
    if (!tr.docChanged) return deco
    let needsRescan = false
    tr.changes.iterChangedRanges((fromA, toA, fromB, toB) => {
      if (needsRescan) return
      if (deco.size > 0) {
        const oldStart = tr.startState.doc.lineAt(fromA).from
        const oldEnd = tr.startState.doc.lineAt(toA).to
        deco.between(oldStart, oldEnd, () => {
          needsRescan = true
          return false
        })
        if (needsRescan) return
      }
      const startLine = tr.newDoc.lineAt(fromB).number
      const endLine = tr.newDoc.lineAt(toB).number
      for (let ln = startLine; ln <= endLine; ln++) {
        const line = tr.newDoc.line(ln)
        if (line.length >= MIN_BASE64_LINE_LEN || line.text.includes(BASE64_MARKER)) {
          needsRescan = true
          break
        }
      }
    })
    if (needsRescan) return buildBase64Decorations(tr.newDoc)
    return deco.map(tr.changes)
  },
})

export function base64FoldExtension(): Extension {
  return [
    base64Decorations,
    EditorView.decorations.compute([base64Decorations, 'selection'], (state) => {
      const decorations = state.field(base64Decorations)
      if (decorations.size === 0) return decorations
      const open = new Set<number>()
      for (const { anchor, head } of state.selection.ranges) {
        for (const pos of anchor === head ? [head] : [anchor, head]) {
          decorations.between(pos, pos, (from, to) => {
            if (from < pos && pos < to) open.add(from)
          })
        }
      }
      return open.size > 0 ? decorations.update({ filter: (from) => !open.has(from) }) : decorations
    }),
  ]
}
