/** Diagrams: Convert to SmartArt, and the SmartArt Design tab's edits of a real diagram. */
import { ipcMain } from 'electron'
import { realDiagramLayout } from '@genoffice/pptx-engine'
import type { TxnRequest, TxnResult } from '@genoffice/pptx-ops'
import type { AddSmartArtOp, SmartArtEditOp } from '../shared/ipc'
import { rebuildSlide, sessions, type Session } from './session-state'

export function registerSmartArtIpc(
  sessionTxn: (session: Session, req: TxnRequest) => TxnResult | null,
): void {
  ipcMain.handle(
    'slides:convert-to-smartart',
    (e, op: { slideIndex: number; sourceId: string; layout: AddSmartArtOp['layout'] }) => {
      const session = sessions.get(e.sender.id)
      if (!session) return null
      const r = sessionTxn(session, {
        ops: [
          {
            op: 'convertToSmartArt',
            target: { slide: op.slideIndex, el: op.sourceId },
            layout: op.layout,
            // a layout with a real diagram behind it is written as one
            ...(realDiagramLayout(op.layout) ? { real: true } : {}),
          },
        ],
      })
      const created = r?.records?.[0]?.created?.[0]
      const slide = created ? rebuildSlide(session, op.slideIndex) : null
      return slide && created ? { slide, sourceId: created } : null
    },
  )

  // The SmartArt Design tab's edits of a real diagram, each one op in its own undo step
  ipcMain.handle('slides:smartart-edit', (e, op: SmartArtEditOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const target = { slide: op.slideIndex, el: op.sourceId }
    const { edit } = op
    const r = sessionTxn(session, {
      ops: [
        edit.kind === 'node'
          ? {
              op: 'editSmartArtNode',
              target,
              action: edit.action,
              node: edit.node,
              ...(edit.id ? { id: edit.id } : {}),
              ...(edit.text !== undefined ? { text: edit.text } : {}),
              ...(edit.keepChildren ? { keepChildren: true } : {}),
            }
          : edit.kind === 'layout'
            ? { op: 'setSmartArtLayout', target, layout: edit.layout }
            : edit.kind === 'colors'
              ? { op: 'setSmartArtColors', target, colors: edit.colors }
              : edit.kind === 'recolorPictures'
                ? { op: 'setSmartArtColors', target, recolorPictures: edit.on }
                : edit.kind === 'style'
                  ? { op: 'setSmartArtStyle', target, style: edit.style }
                  : edit.kind === 'direction'
                    ? { op: 'setSmartArtDirection', target, rtl: edit.rtl }
                    : edit.kind === 'branch'
                      ? { op: 'setSmartArtBranch', target, node: edit.node, branch: edit.branch }
                      : edit.kind === 'reset'
                        ? { op: 'resetSmartArt', target }
                        : edit.kind === 'picture'
                          ? {
                              op: 'setSmartArtPicture',
                              target,
                              ...(edit.node ? { node: edit.node } : {}),
                              ...(edit.remove
                                ? { remove: true }
                                : {
                                    bytes: new Uint8Array(Buffer.from(edit.base64 ?? '', 'base64')),
                                    ext: edit.ext,
                                  }),
                            }
                          : { op: 'convertSmartArt', target, to: edit.to },
      ],
    })
    const record = r?.records?.[0]
    const after = record?.after as { elementId?: string; node?: number[] } | undefined
    const sourceId = record?.created?.[0] ?? after?.elementId
    const slide = sourceId ? rebuildSlide(session, op.slideIndex) : null
    return slide && sourceId
      ? { slide, sourceId, ...(after?.node ? { node: after.node } : {}) }
      : null
  })
}
