/** What the buttons of SmartArt Design, and Home > Convert to SmartArt, do. */
import { SMARTART_BRANCHES, type SmartArtNodeAction } from '../shared/ipc'
import type { ActionCtx } from './action-context'
import { convertToSmartArt, isSmartArtLayout } from './smartart-convert'
import {
  canRecolorPictures,
  canRelayDiagram,
  canSmartArtBranch,
  changeLayoutChoices,
  diagramOf,
  galleryLayoutOf,
  smartArtColorChoice,
  smartArtEdit,
  smartArtNodeAction,
  smartArtQuickStyle,
  type DiagramNode,
} from './smartart-design'

const ADD_SHAPE: Record<string, SmartArtNodeAction | undefined> = {
  after: 'addAfter',
  before: 'addBefore',
  above: 'addAbove',
  below: 'addBelow',
  assistant: 'addAssistant',
}

type Run = (ctx: ActionCtx, diagram: DiagramNode, payload?: string) => void

const COMMANDS = {
  'smartart-add-shape': (ctx, _d, payload) => {
    const action = ADD_SHAPE[payload ?? 'after']
    if (action) void smartArtNodeAction(ctx, action)
  },
  'smartart-add-bullet': (ctx) => void smartArtNodeAction(ctx, 'addBullet'),
  'smartart-promote': (ctx) => void smartArtNodeAction(ctx, 'promote'),
  'smartart-demote': (ctx) => void smartArtNodeAction(ctx, 'demote'),
  'smartart-move-before': (ctx) => void smartArtNodeAction(ctx, 'moveBefore'),
  'smartart-move-after': (ctx) => void smartArtNodeAction(ctx, 'moveAfter'),
  'smartart-text-pane': (ctx, d) => {
    if (ctx.smartArtPaneOpen) ctx.setSmartArtPaneOpen(false)
    else ctx.openSmartArtText(d.sourceId)
  },
  'smartart-right-to-left': (ctx, d) =>
    void smartArtEdit(ctx, d.sourceId, { kind: 'direction', rtl: !d.smartArt.rtl }),
  'smartart-branch': (ctx, d, payload) => {
    const branch = SMARTART_BRANCHES.find((b) => b === payload)
    const pick = ctx.smartArtPick
    if (branch && pick && canSmartArtBranch(d, pick))
      void smartArtEdit(ctx, d.sourceId, { kind: 'branch', node: pick.path, branch })
  },
  'smartart-layout': (ctx, d, payload) => {
    const def = changeLayoutChoices().find((x) => x.layout === payload)
    if (canRelayDiagram(d) && def && galleryLayoutOf(d) !== def.layout)
      void smartArtEdit(ctx, d.sourceId, { kind: 'layout', layout: def.layout })
  },
  'smartart-colors': (ctx, d, key) => {
    if (canRelayDiagram(d) && key && smartArtColorChoice(key) && d.smartArt.colors !== key)
      void smartArtEdit(ctx, d.sourceId, { kind: 'colors', colors: key })
  },
  'smartart-recolor-pictures': (ctx, d) => {
    if (canRelayDiagram(d) && canRecolorPictures(d))
      void smartArtEdit(ctx, d.sourceId, { kind: 'recolorPictures', on: !d.smartArt.recolor })
  },
  'smartart-style': (ctx, d, key) => {
    if (canRelayDiagram(d) && key && smartArtQuickStyle(key) && d.smartArt.style !== key)
      void smartArtEdit(ctx, d.sourceId, { kind: 'style', style: key })
  },
  'smartart-reset': (ctx, d) => {
    if (canRelayDiagram(d)) void smartArtEdit(ctx, d.sourceId, { kind: 'reset' })
  },
  'smartart-convert': (ctx, d, to) => {
    if (to === 'shapes' || to === 'text')
      void smartArtEdit(ctx, d.sourceId, { kind: 'convert', to })
  },
} satisfies Record<string, Run>

export type SmartArtCommand = keyof typeof COMMANDS | 'convert-to-smartart'

export function runSmartArtCommand(
  getCtx: () => ActionCtx,
  id: SmartArtCommand,
  payload?: string,
): void {
  if (id === 'convert-to-smartart') {
    if (isSmartArtLayout(payload)) convertToSmartArt(getCtx, payload)
    return
  }
  const ctx = getCtx()
  const diagram = diagramOf(ctx.selectedNode)
  if (diagram) (COMMANDS[id] as Run)(ctx, diagram, payload)
}
