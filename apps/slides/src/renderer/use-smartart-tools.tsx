/**
 * The SmartArt tools: the item picked in the selected diagram, its Text Pane, the editor of an item's
 * text on the slide, and what the SmartArt Design tab needs of all that. App draws `inline` over the
 * slide and `pane` at its root.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode, type RefObject } from 'react'
import type { ActionCtx } from './action-context'
import { trackInlineCommit } from './active-edit'
import { SmartArtInlineEdit } from './components/SmartArtInlineEdit'
import { SmartArtTextPane } from './components/SmartArtTextPane'
import { runSmartArtCommand, type SmartArtCommand } from './smartart-commands'
import { convertSource } from './smartart-convert'
import {
  diagramOf,
  smartArtEdit,
  smartArtInlineTarget,
  type DiagramNode,
  type SmartArtInlinePlace,
  type SmartArtPick,
} from './smartart-design'
import { fillSmartArtPicture } from './smartart-picture'

/** What the ribbon needs of all this */
export interface SmartArtRibbon {
  /** the real diagram that is the one selected object */
  node: DiagramNode | null
  pick: SmartArtPick | null
  paneOpen: boolean
  /** the colours of the document's theme by name, RRGGBB: what the galleries are drawn in */
  theme: Record<string, string>
  /** Home > Convert to SmartArt has one text shape to take */
  canConvert: boolean
  run: (id: SmartArtCommand, payload?: string) => void
}

/** What the canvas needs of it */
export interface SmartArtCanvas {
  smartArtPick: SmartArtPick | null
  onSmartArtPick: (pick: SmartArtPick | null) => void
  /** the icon of an empty picture place was clicked */
  onSmartArtPicture: (sourceId: string, path?: number[]) => void
  onEditSmartArt: ActionCtx['openSmartArtText']
}

export function useSmartArtTools({
  ctxRef,
  view,
  theme,
  pageRef,
  hidden,
}: {
  ctxRef: { current: ActionCtx }
  /** what of the context this is read from, as this render has it */
  view: Pick<
    ActionCtx,
    | 'slide'
    | 'current'
    | 'selectedIds'
    | 'setSelectedIds'
    | 'selectedNode'
    | 'findNodeCtx'
    | 'editing'
    | 'masterItems'
  >
  theme: Record<string, string> | undefined
  /** the slide on screen, for the pane to sit beside the diagram */
  pageRef: RefObject<HTMLElement | null>
  /** a show or a master view is up: nothing here is drawn */
  hidden: boolean
}): {
  ctx: Pick<
    ActionCtx,
    | 'smartArtPick'
    | 'setSmartArtPick'
    | 'smartArtPaneOpen'
    | 'setSmartArtPaneOpen'
    | 'openSmartArtText'
  >
  ribbon: SmartArtRibbon
  canvas: SmartArtCanvas
  inline: ReactNode
  pane: ReactNode
} {
  const { slide, current, selectedIds, setSelectedIds, selectedNode } = view
  const { findNodeCtx, editing, masterItems } = view
  const [pickRaw, setPick] = useState<SmartArtPick | null>(null)
  const [paneOpen, setPaneOpen] = useState(false)
  const [target, setTarget] = useState<(SmartArtInlinePlace & { slideIndex: number }) | null>(null)
  // the item the Text Pane is asked to put the caret in, once
  const [focus, setFocus] = useState<{ key: string; path: number[] } | null>(null)

  // an item picked inside a diagram only counts while that diagram is the one selected object
  const node = diagramOf(selectedNode)
  const pick = pickRaw && node?.sourceId === pickRaw.sourceId ? pickRaw : null
  useEffect(() => {
    if (pickRaw && !pick) setPick(null)
  }, [pickRaw, pick])

  const openText = useCallback(
    (sourceId: string, path?: number[], point?: { x: number; y: number }) => {
      const diagram = diagramOf(slide?.nodes.find((n) => n.sourceId === sourceId))
      if (!diagram) return
      setSelectedIds([sourceId])
      const at = path ?? (pickRaw?.sourceId === sourceId ? pickRaw.path : [0])
      // a double-click on an item's own shape edits its text there, as in PowerPoint (the
      // line under the pointer, in a shape that lists several); with the Text Pane already
      // open the pane takes it
      const inline = path && !paneOpen ? smartArtInlineTarget(diagram, path, point) : null
      if (inline) {
        setPick({ sourceId, path: inline.path })
        setTarget({ ...inline, slideIndex: current })
        return
      }
      setPick({ sourceId, path: at })
      setPaneOpen(true)
      setFocus({ key: `${current}:${sourceId}`, path: at })
    },
    [slide, setSelectedIds, pickRaw, paneOpen, current],
  )

  const run = useCallback(
    (id: SmartArtCommand, payload?: string) =>
      runSmartArtCommand(() => ctxRef.current, id, payload),
    [ctxRef],
  )
  const onSmartArtPicture = useCallback(
    (sourceId: string, path?: number[]) => void fillSmartArtPicture(ctxRef.current, sourceId, path),
    [ctxRef],
  )
  const canConvert = useMemo(
    () => !!convertSource({ selectedIds, findNodeCtx, editing, masterItems }),
    [selectedIds, findNodeCtx, editing, masterItems],
  )

  const commitInline = (text: string) => {
    if (!target) return
    const { sourceId, path, id, slideIndex } = target
    setTarget(null)
    if (text === target.text) return
    trackInlineCommit(
      smartArtEdit(
        ctxRef.current,
        sourceId,
        { kind: 'node', action: 'setText', node: path, ...(id ? { id } : {}), text },
        slideIndex,
      ),
    )
  }
  const inline = target && target.slideIndex === current && (
    <SmartArtInlineEdit
      key={`${target.sourceId}:${target.path.join('.')}`}
      target={target}
      onCancel={() => setTarget(null)}
      onCommit={commitInline}
    />
  )

  const key = node && `${current}:${node.sourceId}`
  const pane = paneOpen && node && key && !hidden && (
    <SmartArtTextPane
      key={key}
      queueKey={key}
      node={node}
      pick={pick}
      focusRequest={focus}
      onFocusHandled={() => setFocus(null)}
      frameRect={() => {
        const page = pageRef.current?.getBoundingClientRect()
        if (!page || !slide) return null
        const k = page.width / slide.widthPx
        const { x, y, w, h } = node.box
        return new DOMRect(page.left + x * k, page.top + y * k, w * k, h * k)
      }}
      onPick={(path) => setPick(path ? { sourceId: node.sourceId, path } : null)}
      edit={(edit) => smartArtEdit(ctxRef.current, node.sourceId, edit, current)}
      onClose={() => setPaneOpen(false)}
    />
  )

  return {
    ctx: {
      smartArtPick: pick,
      setSmartArtPick: setPick,
      smartArtPaneOpen: paneOpen,
      setSmartArtPaneOpen: setPaneOpen,
      openSmartArtText: openText,
    },
    ribbon: { node, pick, paneOpen, theme: theme ?? {}, canConvert, run },
    canvas: {
      smartArtPick: pick,
      onSmartArtPick: setPick,
      onSmartArtPicture,
      onEditSmartArt: openText,
    },
    inline,
    pane,
  }
}
