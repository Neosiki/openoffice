/**
 * Element arrangement actions extracted from App.tsx: grouping,
 * ungrouping, align/distribute, z-order, and freehand ink. Functions read the
 * latest App state through ActionCtx.
 */
import type { GroupRenderNode, RenderNode, RenderSlide } from '@genoffice/pptx-render'
import type { EditGroupMemberOp, ReorderDirection } from '../shared/ipc'
import type { ActionCtx, UngroupedSet } from './action-context'
import { FIT_WIDTH } from './app-constants'
import { memberAtPlace, memberPlace } from './group-members'
import {
  inkmlStroke,
  inkNodesOf,
  inkSourceIds,
  rasterizeStroke,
  type InkPoint,
  type InkStroke,
} from './ink'
import {
  eraseSegment,
  erasePart,
  ERASER_RADIUS,
  lassoHits,
  pageStroke,
  type EraserKind,
} from './ink-erase'
import { extractBrushFormat } from './format-brush'
import { batched } from './history-batch'
import { mergeShapes, type MergeMode } from './merge-shapes'
import { t } from './i18n/locale'
import { smartArtEdit } from './smartart-design'
import { rememberRepeat } from './repeat-action'

const GROUPABLE = new Set(['text', 'shape', 'picture'])

export async function groupSelected(ctx: ActionCtx): Promise<void> {
  const { slide, selectedIds, current } = ctx
  if (!slide || selectedIds.length < 2) return
  const nodes = selectedIds
    .map((id) => slide.nodes.find((n) => n.sourceId === id))
    .filter(Boolean) as RenderNode[]
  if (nodes.some((n) => n.locked || !GROUPABLE.has(n.type))) return
  const result = await window.slidesApi.groupElements({
    slideIndex: current,
    sourceIds: selectedIds,
  })
  if (result) {
    ctx.applySlide(current, result.slide)
    ctx.setSelectedIds([result.groupId])
    ctx.setDirty(true)
    ctx.setStatus(t('appStatusGrouped'))
  }
}

export async function ungroupSelected(ctx: ActionCtx): Promise<void> {
  const { slide, selectedIds, current } = ctx
  if (!slide || selectedIds.length !== 1) return
  const id = selectedIds[0]!
  const node = slide.nodes.find((n) => n.sourceId === id)
  if (!node || node.type !== 'group' || node.locked) return
  // PowerPoint turns a diagram into the shapes it is drawn with
  if (node.smartArt) return void (await smartArtEdit(ctx, id, { kind: 'convert', to: 'shapes' }))
  const groupNode = node as GroupRenderNode
  const childIds = groupNode.children.map((c) => c.sourceId)
  const updated = await window.slidesApi.ungroupElement({
    slideIndex: current,
    sourceId: id,
  })
  if (updated) {
    ctx.applySlide(current, updated)
    const newIds = childIds.filter((cid) => updated.nodes.some((n) => n.sourceId === cid))
    ctx.setSelectedIds(newIds.length > 0 ? newIds : [])
    const slidePath = updated.partPath
    if (slidePath && newIds.length >= 2) {
      ctx.setUngroupedSets((sets) => [
        ...sets.filter(
          (s) => s.slidePath !== slidePath || !s.sourceIds.some((id) => newIds.includes(id)),
        ),
        { slidePath, sourceIds: newIds },
      ])
    }
    ctx.setDirty(true)
    ctx.setStatus(t('appStatusUngrouped'))
  }
}

/**
 * Former members of the remembered group any selected id belongs to, restricted to
 * those still on the slide as groupable top-level elements (PowerPoint regroups
 * every survivor, not just the selection).
 */
export function regroupCandidates(
  sets: UngroupedSet[],
  slide: Pick<RenderSlide, 'partPath' | 'nodes'>,
  selectedIds: string[],
): string[] | null {
  if (!slide.partPath) return null
  const set = sets.find(
    (s) => s.slidePath === slide.partPath && s.sourceIds.some((id) => selectedIds.includes(id)),
  )
  if (!set) return null
  const memberIds = set.sourceIds.filter((id) => {
    const n = slide.nodes.find((nn) => nn.sourceId === id)
    return n && GROUPABLE.has(n.type)
  })
  return memberIds.length >= 2 ? memberIds : null
}

export async function regroupSelected(ctx: ActionCtx): Promise<void> {
  const { slide, selectedIds, current } = ctx
  if (!slide) return
  const memberIds = regroupCandidates(ctx.ungroupedSets, slide, selectedIds)
  if (!memberIds) return
  const result = await window.slidesApi.groupElements({
    slideIndex: current,
    sourceIds: memberIds,
  })
  if (result) {
    ctx.applySlide(current, result.slide)
    ctx.setSelectedIds([result.groupId])
    // The set stays: inside the group it yields no candidates, and undo of this regroup
    // brings the members (and Regroup) straight back
    ctx.setDirty(true)
    ctx.setStatus(t('appStatusGrouped'))
  }
}

export type AlignOp =
  | 'left'
  | 'center-h'
  | 'right'
  | 'top'
  | 'center-v'
  | 'bottom'
  | 'distribute-h'
  | 'distribute-v'
  | 'same-w'
  | 'same-h'
  | 'same-size'

/**
 * Align/distribute selected elements.
 * Coordinates are computed in the renderer (pure geometry) and updated in bulk via batchEditTransform.
 * - align: 6 alignments (relative to the bounding box; to the page for single selection)
 * - distribute: 'horizontal' | 'vertical' (≥3 elements)
 * - same-w/same-h/same-size: match the first selected element's width/height (≥2 elements),
 *   each element keeping its top-left corner
 */
export async function alignSelected(ctx: ActionCtx, op: AlignOp): Promise<void> {
  rememberRepeat((c) => alignSelected(c, op))
  const { slide, selectedIds, current } = ctx
  if (!slide || selectedIds.length === 0) return
  const nodes = selectedIds
    .map((id) => slide.nodes.find((n) => n.sourceId === id))
    .filter(Boolean) as RenderNode[]
  if (nodes.length === 0) return
  // what is locked counts for where the others go, and stays
  const free = (n: RenderNode) => !n.locked

  // Bounding box helpers
  const bbox = (rs: Array<{ x: number; y: number; w: number; h: number }>) => {
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity
    for (const r of rs) {
      minX = Math.min(minX, r.x)
      minY = Math.min(minY, r.y)
      maxX = Math.max(maxX, r.x + r.w)
      maxY = Math.max(maxY, r.y + r.h)
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
  }

  const rects = nodes.map((n) => ({ x: n.box.x, y: n.box.y, w: n.box.w, h: n.box.h }))
  // Single selection aligns relative to the page
  const container =
    nodes.length === 1 ? { x: 0, y: 0, w: slide.widthPx, h: slide.heightPx } : bbox(rects)

  if (op === 'same-w' || op === 'same-h' || op === 'same-size') {
    if (nodes.length < 2) return
    const ref = nodes[0]!.box
    const updated = await window.slidesApi.batchEditTransform({
      slideIndex: current,
      fitWidthPx: FIT_WIDTH,
      items: nodes.filter(free).map((n) => ({
        sourceId: n.sourceId,
        xPx: n.box.x,
        yPx: n.box.y,
        wPx: op === 'same-h' ? n.box.w : ref.w,
        hPx: op === 'same-w' ? n.box.h : ref.h,
        rotationDeg: n.box.rotationDeg,
      })),
    })
    if (updated) {
      ctx.applySlide(current, updated)
      ctx.setDirty(true)
    }
    return
  }

  let newPositions: Array<{ x: number; y: number }>

  if (op === 'distribute-h' || op === 'distribute-v') {
    if (nodes.length < 3) return
    // Distribute
    const kind = op === 'distribute-h' ? 'horizontal' : 'vertical'
    if (kind === 'horizontal') {
      const indexed = rects.map((r, i) => ({ r, i })).sort((a, b) => a.r.x - b.r.x)
      const first = indexed[0]!,
        last = indexed[indexed.length - 1]!
      const totalSpan = last.r.x + last.r.w - first.r.x
      const totalWidth = indexed.reduce((s, { r }) => s + r.w, 0)
      const gap = (totalSpan - totalWidth) / (rects.length - 1)
      newPositions = rects.map((r) => ({ x: r.x, y: r.y }))
      let cursor = first.r.x
      for (const { r, i } of indexed) {
        newPositions[i] = { x: cursor, y: rects[i]!.y }
        cursor += r.w + gap
      }
    } else {
      const indexed = rects.map((r, i) => ({ r, i })).sort((a, b) => a.r.y - b.r.y)
      const first = indexed[0]!,
        last = indexed[indexed.length - 1]!
      const totalSpan = last.r.y + last.r.h - first.r.y
      const totalHeight = indexed.reduce((s, { r }) => s + r.h, 0)
      const gap = (totalSpan - totalHeight) / (rects.length - 1)
      newPositions = rects.map((r) => ({ x: r.x, y: r.y }))
      let cursor = first.r.y
      for (const { r, i } of indexed) {
        newPositions[i] = { x: rects[i]!.x, y: cursor }
        cursor += r.h + gap
      }
    }
  } else {
    // Align
    newPositions = rects.map((r) => {
      let x = r.x,
        y = r.y
      if (op === 'left') x = container.x
      else if (op === 'center-h') x = container.x + (container.w - r.w) / 2
      else if (op === 'right') x = container.x + container.w - r.w
      else if (op === 'top') y = container.y
      else if (op === 'center-v') y = container.y + (container.h - r.h) / 2
      else if (op === 'bottom') y = container.y + container.h - r.h
      return { x, y }
    })
  }

  const items = nodes
    .map((n, i) => ({
      sourceId: n.sourceId,
      xPx: newPositions[i]!.x,
      yPx: newPositions[i]!.y,
      wPx: n.box.w,
      hPx: n.box.h,
      rotationDeg: n.box.rotationDeg,
    }))
    .filter((_, i) => free(nodes[i]!))
  if (!items.length) return

  const updated = await window.slidesApi.batchEditTransform({
    slideIndex: current,
    fitWidthPx: FIT_WIDTH,
    items,
  })
  if (updated) {
    ctx.applySlide(current, updated)
    ctx.setDirty(true)
  }
}

/**
 * The objects the lock commands act on: the picked top-level objects, or the one being
 * typed in; inside a group, its picked members.
 */
export function lockTargets(ctx: ActionCtx): RenderNode[] {
  if (ctx.enteredGroupId) {
    return ctx.selectedIds.flatMap((id) => {
      const found = ctx.findNodeCtx(id)
      return found?.groupId === ctx.enteredGroupId ? [found.node] : []
    })
  }
  const ids =
    ctx.selectedIds.length > 0
      ? ctx.selectedIds
      : ctx.editing && !ctx.editing.groupId
        ? [ctx.editing.sourceId]
        : []
  const nodes = ctx.slide?.nodes ?? []
  return ids.flatMap((id) => nodes.find((n) => n.sourceId === id && !n.decoration) ?? [])
}

/**
 * Lock or unlock top-level objects, or with `aspect` their aspect ratio. Locking reparses the slide and renews its
 * element ids, so the selection is carried over by position.
 */
export async function setObjectsLocked(
  ctx: ActionCtx,
  sourceIds: string[],
  locked: boolean,
  aspect = false,
): Promise<void> {
  const { slide, current } = ctx
  if (!slide || sourceIds.length === 0) return
  const places = ctx.selectedIds.map((id) => slide.nodes.findIndex((n) => n.sourceId === id))
  const updated = await window.slidesApi.setObjectsLocked({
    slideIndex: current,
    sourceIds,
    locked,
    ...(aspect ? { aspect } : {}),
  })
  if (!updated) return
  ctx.applySlide(current, updated)
  const kept = updated.nodes.length === slide.nodes.length
  ctx.setSelectedIds(
    kept ? places.flatMap((at) => (at >= 0 ? [updated.nodes[at]!.sourceId] : [])) : [],
  )
  ctx.setDirty(true)
}

/**
 * Rename, hide, lock or move members of a top-level group. The slide is re-read and its
 * ids renewed: the group stays entered or selected, and what was picked is found by place.
 */
export async function editGroupMembers(
  ctx: ActionCtx,
  groupId: string,
  members: string[],
  edit: EditGroupMemberOp['edit'],
): Promise<void> {
  const { slide, current } = ctx
  if (!slide || members.length === 0) return
  const groupOf = (nodes: RenderNode[], id: string): GroupRenderNode | null => {
    const group = nodes.find((n) => n.sourceId === id)
    return group?.type === 'group' ? group : null
  }
  const count = (g: GroupRenderNode | null): number =>
    g ? g.children.reduce((n, c) => n + 1 + (c.type === 'group' ? count(c) : 0), 0) : 0
  const entered = ctx.enteredGroupId === groupId
  const before = entered ? groupOf(slide.nodes, groupId) : null
  const places = ctx.selectedIds.map((id) =>
    before ? memberPlace(before, id) : [slide.nodes.findIndex((n) => n.sourceId === id)],
  )
  const r = await window.slidesApi.editGroupMember({ slideIndex: current, groupId, members, edit })
  if (!r) return
  ctx.applySlide(current, r.slide)
  const after = entered ? groupOf(r.slide.nodes, r.groupId) : null
  // a member hidden or moved changes the places: nothing stays picked then
  const kept =
    (entered ? count(after) === count(before) : r.slide.nodes.length === slide.nodes.length) &&
    !('to' in edit)
  if (entered) ctx.setEnteredGroupId(r.groupId)
  ctx.setSelectedIds(
    kept
      ? places.flatMap((place) => {
          if (!place || place[0]! < 0) return []
          const node = entered ? memberAtPlace(after!, place) : r.slide.nodes[place[0]!]
          return node ? [node.sourceId] : []
        })
      : [],
  )
  ctx.setDirty(true)
}

/** Lock when anything picked is still unlocked, otherwise unlock; `way` says which outright */
export async function toggleLock(ctx: ActionCtx, way?: boolean): Promise<void> {
  const targets = lockTargets(ctx)
  if (targets.length === 0) return
  const lock = way ?? targets.some((n) => !n.locked)
  if (ctx.enteredGroupId) {
    await editGroupMembers(
      ctx,
      ctx.enteredGroupId,
      targets.filter((n) => !!n.locked !== lock).map((n) => n.sourceId),
      { locked: lock },
    )
    return
  }
  await setObjectsLocked(
    ctx,
    targets.map((n) => n.sourceId),
    lock,
  )
}

/** Eyes of the Selection Pane: what is hidden is no longer selected */
export async function setObjectsHidden(
  ctx: ActionCtx,
  sourceIds: string[],
  hidden: boolean,
): Promise<void> {
  const updated = await window.slidesApi.setObjectsHidden({
    slideIndex: ctx.current,
    sourceIds,
    hidden,
  })
  if (!updated) return
  // the slide was read anew: every id on it is another
  ctx.setEnteredGroupId(null)
  ctx.setSelectedIds([])
  ctx.applySlide(ctx.current, updated)
  ctx.setDirty(true)
}

/** A row of the Selection Pane dropped elsewhere: `to` is its place in the stacking order, 0 = back */
export async function moveObject(ctx: ActionCtx, sourceId: string, to: number): Promise<void> {
  const op = { slideIndex: ctx.current, sourceId, toIndex: to }
  const updated = await window.slidesApi.moveObject(op)
  if (updated) ctx.applySlide(ctx.current, updated)
}

export async function reorderSelected(
  ctx: ActionCtx,
  sourceId: string,
  dir: ReorderDirection,
): Promise<void> {
  rememberRepeat((c) =>
    batched(async () => {
      for (const id of c.selectedIds) await reorderSelected(c, id, dir)
    }),
  )
  const updated = await window.slidesApi.reorderElement({
    slideIndex: ctx.current,
    sourceId,
    dir,
  })
  if (updated) ctx.applySlide(ctx.current, updated)
}

// ── Draw (freehand ink): one stroke = one transparent PNG picture element ────

export async function commitInk(ctx: ActionCtx, stroke: InkStroke): Promise<void> {
  if (!ctx.slide) return
  const raster = rasterizeStroke(stroke)
  const r = await window.slidesApi.addInk({
    slideIndex: ctx.current,
    base64: raster.base64,
    xPx: raster.xPx,
    yPx: raster.yPx,
    wPx: raster.wPx,
    hPx: raster.hPx,
    fitWidthPx: FIT_WIDTH,
    payload: raster.payload,
  })
  if (r) ctx.applySlide(ctx.current, r.slide)
}

/**
 * Mirror the selection across its own axis. Unlike align/distribute this is
 * not renderer geometry: flipH/flipV are a:xfrm attributes, so the main process toggles
 * them on the model.
 */
export async function flipSelected(ctx: ActionCtx, axis: 'h' | 'v'): Promise<void> {
  rememberRepeat((c) => flipSelected(c, axis))
  const sourceIds = ctx.selectedIds.filter((id) => !ctx.findNodeCtx(id)?.node.locked)
  if (sourceIds.length === 0) return
  const groupId = ctx.groupIdOf(sourceIds[0]!)
  const updated = await window.slidesApi.flipElements({
    slideIndex: ctx.current,
    sourceIds,
    axis,
    ...(groupId ? { groupId } : {}),
  })
  if (updated) {
    ctx.applySlide(ctx.current, updated)
    ctx.setDirty(true)
  }
}

/**
 * Rotate each selected element by ±90° around its own visual center (PowerPoint
 * context-menu semantics), through the same transform-commit path as the rotate handle.
 * The model/render convention pivots rotation on the box origin (flip-adjusted corner),
 * so keeping the center fixed means moving the origin to its new orbit position — the
 * same compensation the Konva Transformer bakes into x/y during a handle rotation.
 * Connectors are skipped — their geometry is endpoint-based (no Transformer either).
 */
export async function rotateSelected(ctx: ActionCtx, deltaDeg: number): Promise<void> {
  rememberRepeat((c) => rotateSelected(c, deltaDeg))
  const items: Array<{
    sourceId: string
    box: { x: number; y: number; w: number; h: number; rotationDeg: number }
    groupId?: string
  }> = []
  for (const id of ctx.selectedIds) {
    const found = ctx.findNodeCtx(id)
    if (!found || found.node.locked) continue
    const { node, groupId } = found
    const isConnector =
      (node.type === 'shape' || node.type === 'text') && !!(node as { line?: unknown }).line
    if (isConnector) continue
    const b = node.box
    const deg = b.rotationDeg ?? 0
    // Konva transform order is translate(origin) → rotate → scale(flip): the local center
    // lands at origin + R(θ)·S·(w/2, h/2). Track where it goes under the old and new
    // angles and shift the origin by the difference (the flip part of the origin cancels).
    const vx = (b.flipH ? -1 : 1) * (b.w / 2)
    const vy = (b.flipV ? -1 : 1) * (b.h / 2)
    const orbit = (angleDeg: number) => {
      const t = (angleDeg * Math.PI) / 180
      return { x: vx * Math.cos(t) - vy * Math.sin(t), y: vx * Math.sin(t) + vy * Math.cos(t) }
    }
    const p0 = orbit(deg)
    const p1 = orbit(deg + deltaDeg)
    items.push({
      sourceId: id,
      box: {
        x: b.x + p0.x - p1.x,
        y: b.y + p0.y - p1.y,
        w: b.w,
        h: b.h,
        rotationDeg: (((deg + deltaDeg) % 360) + 360) % 360,
      },
      ...(groupId ? { groupId } : {}),
    })
  }
  if (!items.length) return
  // One IPC for the whole selection so a multi-rotate is a single undo step; top-level
  // elements keep the legacy batch semantics, in-group children go through the
  // editTransform-equivalent multi path (group-local boxes)
  const updated = items.every((it) => !it.groupId)
    ? await window.slidesApi.batchEditTransform({
        slideIndex: ctx.current,
        fitWidthPx: FIT_WIDTH,
        items: items.map((it) => ({
          sourceId: it.sourceId,
          xPx: it.box.x,
          yPx: it.box.y,
          wPx: it.box.w,
          hPx: it.box.h,
          rotationDeg: it.box.rotationDeg,
        })),
      })
    : await window.slidesApi.editTransformMulti({
        slideIndex: ctx.current,
        fitWidthPx: FIT_WIDTH,
        items: items.map((it) => ({
          sourceId: it.sourceId,
          xPx: it.box.x,
          yPx: it.box.y,
          wPx: it.box.w,
          hPx: it.box.h,
          rotationDeg: it.box.rotationDeg,
          ...(it.groupId ? { groupId: it.groupId } : {}),
        })),
      })
  if (updated) {
    ctx.applySlide(ctx.current, updated)
    ctx.setDirty(true)
  }
}

export async function eraseInk(
  ctx: ActionCtx,
  sourceIds: string[],
  keep: InkStroke[] = [],
): Promise<void> {
  if (!sourceIds.length) return
  const updated = keep.length
    ? await window.slidesApi.replaceInk({
        slideIndex: ctx.current,
        remove: sourceIds,
        add: [],
        strokes: keep.map(inkmlStroke),
        fitWidthPx: FIT_WIDTH,
      })
    : await window.slidesApi.deleteElements({ slideIndex: ctx.current, sourceIds })
  if (updated) ctx.applySlide(ctx.current, updated)
}

/** Small / Medium / Segment Eraser lifted: the strokes its path touched give way to what is left of them. */
export async function eraseInkPath(
  ctx: ActionCtx,
  kind: Exclude<EraserKind, 'stroke'>,
  path: InkPoint[],
): Promise<void> {
  if (!ctx.slide) return
  const entries = inkNodesOf(ctx.slide).map((entry) => ({ entry, page: pageStroke(entry) }))
  const radius = ERASER_RADIUS[kind]
  const remove = new Set<string>()
  const add: InkStroke[] = []
  const untouched: Array<{ id: string; page: InkStroke }> = []
  for (const { entry, page } of entries) {
    const left =
      kind === 'segment'
        ? eraseSegment(
            page,
            entries.filter((other) => other.entry !== entry).map((other) => other.page),
            path,
            radius,
          )
        : erasePart(page, path, radius)
    if (!left) {
      untouched.push({ id: entry.node.sourceId, page })
      continue
    }
    remove.add(entry.node.sourceId)
    add.push(...left)
  }
  if (!remove.size) return
  // an ink object goes whole: its strokes the eraser missed are written again
  add.push(...untouched.filter((u) => remove.has(u.id)).map((u) => u.page))
  const updated = await window.slidesApi.replaceInk({
    slideIndex: ctx.current,
    remove: [...remove],
    add: add
      .filter((stroke) => !stroke.brush)
      .map((stroke) => {
        const { base64, xPx, yPx, wPx, hPx, payload } = rasterizeStroke(stroke)
        return { base64, xPx, yPx, wPx, hPx, payload }
      }),
    strokes: add.filter((stroke) => stroke.brush).map(inkmlStroke),
    fitWidthPx: FIT_WIDTH,
  })
  if (updated) ctx.applySlide(ctx.current, updated)
}

/** Lasso Select lifted: the ink inside the loop becomes the selection, ready to move or delete. */
export function lassoInk(ctx: ActionCtx, loop: InkPoint[]): void {
  if (!ctx.slide) return
  const ids = lassoHits(inkNodesOf(ctx.slide), loop)
  if (!ids.length) return
  ctx.setInkTool('select')
  ctx.setSelectedIds(ids)
}

export async function clearInk(ctx: ActionCtx): Promise<void> {
  if (!ctx.slide) return
  await eraseInk(ctx, inkSourceIds(inkNodesOf(ctx.slide)))
  ctx.setStatus(t('appStatusInkCleared'))
}

/**
 * Merge Shapes: replace the selected shapes with the merged outline(s) as custom-geometry
 * shapes in the first selected shape's fill, line and effects (PowerPoint keeps the first
 * shape's format). One undo step; the result becomes the selection.
 */
export async function mergeSelected(ctx: ActionCtx, mode: MergeMode): Promise<void> {
  const { slide, current } = ctx
  if (!slide) return
  const nodes = ctx.selectedIds
    .map((id) => slide.nodes.find((n) => n.sourceId === id))
    .filter((n): n is RenderNode => !!n)
  if (nodes.length < 2 || nodes.length !== ctx.selectedIds.length) return
  const merged = mergeShapes(nodes, mode)
  if (!merged) {
    ctx.setStatus(t('appStatusMergeUnsupported'))
    return
  }
  if (!merged.length) {
    ctx.setStatus(t('appStatusMergeEmpty'))
    return
  }
  rememberRepeat((c) => mergeSelected(c, mode))
  const fmt = extractBrushFormat(nodes[0]!, slide.scale)
  const api = window.slidesApi
  const created: string[] = []
  let last: RenderSlide | null = null
  const keep = (r: RenderSlide | null) => {
    if (r) last = r
  }
  await batched(async () => {
    for (const m of merged) {
      const added = await api.addElement({
        slideIndex: current,
        kind: 'rect',
        xPx: m.box.x,
        yPx: m.box.y,
        wPx: m.box.w,
        hPx: m.box.h,
        fitWidthPx: FIT_WIDTH,
      })
      if (!added) continue
      const id = added.sourceId
      created.push(id)
      keep(added.slide)
      keep(
        await api.setShapeGeometry({
          slideIndex: current,
          sourceId: id,
          pathPx: m.path,
          fitWidthPx: FIT_WIDTH,
        }),
      )
      if (fmt?.fill !== undefined)
        keep(await api.editFill({ slideIndex: current, sourceId: id, fill: fmt.fill }))
      if (fmt?.stroke !== undefined)
        keep(await api.editStroke({ slideIndex: current, sourceId: id, stroke: fmt.stroke }))
      if (fmt?.effects)
        keep(await api.setEffects({ slideIndex: current, sourceId: id, effects: fmt.effects }))
    }
    if (created.length) {
      keep(
        await api.deleteElements({ slideIndex: current, sourceIds: nodes.map((n) => n.sourceId) }),
      )
    }
  })
  if (last) {
    ctx.applySlide(current, last)
    ctx.setSelectedIds(created)
    ctx.setDirty(true)
  }
}
