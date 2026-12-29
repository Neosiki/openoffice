/** The Selection Pane and Lock: what is on a slide, and hiding, locking and ordering it. */
import { ipcMain } from 'electron'
import {
  elementDurableId,
  elementNvProps,
  groupMemberRows,
  isAspectLockedXml,
  matchesElementRef,
  type GroupElement,
  type SlideElement,
} from '@genoffice/pptx-engine'
import type { TxnRequest, TxnResult } from '@genoffice/pptx-ops'
import type {
  EditGroupMemberOp,
  MoveObjectOp,
  SetObjectsHiddenOp,
  SetObjectsLockedOp,
  SlideObjectChildRow,
  SlideObjectRow,
} from '../shared/ipc'
import { rebuildSlide, sessions, type Session } from './session-state'

type MemberRow = ReturnType<typeof groupMemberRows>[number]

/** Read from the bytes of the group: the model leaves a hidden member out. */
function memberRows(list: MemberRow[], models: SlideElement[]): SlideObjectChildRow[] {
  return [...list].reverse().map((m) => {
    const model = models.find((c) => String(c.nvId ?? '') === m.nvId)
    return {
      sourceId: model?.id ?? `nv:${m.nvId}`,
      nvId: m.nvId,
      kind: model?.type ?? m.kind,
      name: m.name,
      hidden: m.hidden,
      locked: m.locked,
      ...(m.children
        ? {
            children: memberRows(
              m.children,
              model?.type === 'group' ? (model as GroupElement).children : [],
            ),
          }
        : {}),
    }
  })
}

/** The objects of a slide, frontmost first */
export function slideObjects(elements: readonly SlideElement[]): SlideObjectRow[] {
  return [...elements].reverse().map((el) => {
    const key = elementDurableId(el)
    return {
      sourceId: el.id,
      kind: el.type,
      ...elementNvProps(el),
      ...(key ? { key } : {}),
      ...(el.type === 'group'
        ? {
            children: memberRows(
              groupMemberRows(el.anchor.originalXml),
              (el as GroupElement).children,
            ),
          }
        : {}),
    }
  })
}

/** The nvId of a member at any depth, by its id in the model */
function memberNvId(el: SlideElement, id: string): string | undefined {
  for (const child of (el as Partial<GroupElement>).children ?? []) {
    const found = child.id === id ? child.nvId : memberNvId(child, id)
    if (found != null) return String(found)
  }
  return undefined
}

const memberOp = (edit: EditGroupMemberOp['edit']): TxnRequest['ops'][number] => {
  if ('name' in edit) return { op: 'setElementName', name: edit.name }
  if ('hidden' in edit) return { op: 'setElementHidden', hidden: edit.hidden }
  if ('locked' in edit) return { op: 'setElementLocked', locked: edit.locked }
  return { op: 'reorderElement', to: edit.to }
}

/** `txn`: one undo step wrapping a transaction; null when it does not apply */
export function registerObjectsIpc(
  txn: (session: Session, req: TxnRequest) => TxnResult | null,
): void {
  const at = (e: Electron.IpcMainInvokeEvent, slideIndex: number) => {
    const session = sessions.get(e.sender.id)
    const elements = session?.opened.deck.slides[slideIndex]?.elements
    return session && elements ? { session, elements } : null
  }

  /** The same op on each object it changes, in one step. Each reads the slide anew: they go by what lasts. */
  const onEach = (
    e: Electron.IpcMainInvokeEvent,
    slideIndex: number,
    sourceIds: readonly string[],
    changes: (el: SlideElement) => boolean,
    op: TxnRequest['ops'][number],
  ) => {
    const here = at(e, slideIndex)
    const ops = (here?.elements ?? [])
      .filter((el) => sourceIds.includes(el.id) && changes(el))
      .map((el) => ({ ...op, target: { slide: slideIndex, el: elementDurableId(el) ?? el.id } }))
    return here && ops.length && txn(here.session, { ops })
      ? rebuildSlide(here.session, slideIndex)
      : null
  }

  ipcMain.handle('slides:list-objects', (e, slideIndex: number) =>
    slideObjects(at(e, slideIndex)?.elements ?? []),
  )

  ipcMain.handle('slides:set-objects-hidden', (e, op: SetObjectsHiddenOp) =>
    onEach(e, op.slideIndex, op.sourceIds, (el) => elementNvProps(el).hidden !== op.hidden, {
      op: 'setElementHidden',
      hidden: op.hidden,
    }),
  )

  ipcMain.handle('slides:set-objects-locked', (e, op: SetObjectsLockedOp) =>
    onEach(
      e,
      op.slideIndex,
      op.sourceIds,
      (el) =>
        (op.aspect ? isAspectLockedXml(el.anchor.originalXml) : elementNvProps(el).locked) !==
        op.locked,
      { op: op.aspect ? 'setElementAspectLock' : 'setElementLocked', locked: op.locked },
    ),
  )

  ipcMain.handle('slides:move-object', (e, op: MoveObjectOp) => {
    const here = at(e, op.slideIndex)
    const from = here ? here.elements.findIndex((el) => el.id === op.sourceId) : -1
    if (!here || from < 0) return null
    const by = Math.max(0, Math.min(here.elements.length - 1, op.toIndex)) - from
    if (!by) return null
    // one place at a time, all in one step
    const ops = Array.from({ length: Math.abs(by) }, () => ({
      op: 'reorderElement',
      target: { slide: op.slideIndex, el: op.sourceId },
      dir: by > 0 ? 'forward' : 'backward',
    }))
    return txn(here.session, { ops }) ? rebuildSlide(here.session, op.slideIndex) : null
  })

  ipcMain.handle('slides:edit-group-member', (e, op: EditGroupMemberOp) => {
    const here = at(e, op.slideIndex)
    const top = here?.elements.find((el) => matchesElementRef(el, op.groupId))
    if (!here || !top || !op.members.length) return null
    // every op reads the slide anew and renews its ids: the group and its members go by what lasts
    const group = elementDurableId(top) ?? op.groupId
    const r = txn(here.session, {
      ops: op.members.map((member) => ({
        ...memberOp(op.edit),
        target: { slide: op.slideIndex, el: memberNvId(top, member) ?? member },
        group,
      })),
    })
    const slide = r && rebuildSlide(here.session, op.slideIndex)
    const after = at(e, op.slideIndex)?.elements.find((el) => matchesElementRef(el, group))
    return slide && after ? { slide, groupId: after.id } : null
  })
}
