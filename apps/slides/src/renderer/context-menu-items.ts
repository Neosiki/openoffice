/**
 * Context-menu item builder extracted from App.tsx. Builds the
 * thumbnail/section/canvas/element menus from the latest App state (ActionCtx);
 * item callbacks dispatch into the extracted action modules.
 */
import { canEditPoints } from './edit-points'
import type { PictureRenderNode, RenderNode } from '@genoffice/pptx-render'
import { fillSmartArtPicture, smartArtPictureTarget } from './smartart-picture'
import type { ActionCtx } from './action-context'
import type { ViewRibbon } from './use-view-tools'
import type { CtxItem } from './components/ContextMenu'
import { isEditableText } from './konva-adapter'
import { pathPointMenuItems } from './path-point-menu'
import { restoreEditSelection } from './TextEditOverlay'
import * as clipboardActions from './clipboard-actions'
import * as slideActions from './slide-actions'
import * as showActions from './show-actions'
import * as arrangeActions from './arrange-actions'
import * as insertActions from './insert-actions'
import * as pictureEditActions from './picture-edit-actions'
import * as redactActions from './redact-actions'
import * as styleActions from './style-actions'
import * as tableActions from './table-actions'
import { chartTypeChoice } from './components/ChartTypeDialog'
import { TABLE_SHADING_COLORS } from './components/table-shading-colors'
import { layoutLabel } from './layout-names'
import { t, type StringKey } from './i18n/locale'
import { groupSections, setAllCollapsed } from './section-groups'
import { GUIDE_SWATCHES } from './guide-colors'

/** A guide's own menu, as in PowerPoint */
export function guideItems(view: ViewRibbon, guide: number): Array<CtxItem | null> {
  return [
    { label: t('appCtxAddVGuide'), onClick: () => view.addGuide('v') },
    { label: t('appCtxAddHGuide'), onClick: () => view.addGuide('h') },
    null,
    {
      label: t('appCtxGuideColor'),
      swatches: GUIDE_SWATCHES,
      onSwatch: (color) => view.colorGuide(guide, color),
    },
    null,
    { label: t('appCtxDeleteGuide'), onClick: () => view.removeGuide(guide) },
  ]
}

export const gridAndGuides = (view: ViewRibbon): CtxItem => {
  const toggle = (
    label: StringKey,
    what: 'showGrid' | 'showGuides' | 'smartGuides' | 'snapToGrid',
  ): CtxItem => ({
    label: t(label),
    checked: view[what],
    onClick: () => view.set({ [what]: !view[what] }),
  })
  return {
    label: t('appCtxGridAndGuides'),
    sub: [
      { label: t('appCtxAddVGuide'), onClick: () => view.addGuide('v') },
      { label: t('appCtxAddHGuide'), onClick: () => view.addGuide('h') },
      null,
      toggle('appCtxSmartGuides', 'smartGuides'),
      toggle('ribbonGuides', 'showGuides'),
      toggle('ribbonGridlines', 'showGrid'),
      toggle('appCtxSnapToGrid', 'snapToGrid'),
      null,
      { label: t('appCtxGridOptions'), onClick: view.openGridOptions },
    ],
  }
}

export function buildCtxItems(ctx: ActionCtx): Array<CtxItem | null> {
  const { ctxMenu, slides, sections, selectedIds, slide, current } = ctx
  if (!ctxMenu) return []
  if (ctxMenu.kind === 'thumb') {
    // PowerPoint's slide-thumbnail menu order; a right-click inside the multi-selection acts on
    // all of it and paste lands after the last selected slide
    const i = ctxMenu.index
    const sel = ctx.selectedSlides.includes(i) ? ctx.selectedSlides : [i]
    const last = sel[sel.length - 1]!
    return [
      {
        label: t('appCtxCutSlide'),
        disabled: slides.length <= sel.length,
        onClick: () => void slideActions.cutSlides(ctx, sel),
      },
      { label: t('appCtxCopySlide'), onClick: () => void clipboardActions.copySlides(ctx, sel) },
      {
        label: t('appCtxPasteSlide'),
        disabled: !ctx.canPasteSlide,
        onClick: () => void clipboardActions.pasteSlideAfter(ctx, last),
      },
      {
        label: t('appCtxPasteSlideKeepSource'),
        disabled: !ctx.canPasteSlide,
        onClick: () => void clipboardActions.pasteSlideAfter(ctx, last, 'source'),
      },
      {
        label: t('appCtxPasteSlideAsPicture'),
        disabled: !ctx.canPasteSlide,
        onClick: () => void clipboardActions.pasteSlideAfter(ctx, last, 'picture'),
      },
      null,
      { label: t('appCtxNewSlide'), onClick: () => void slideActions.addSlideAt(ctx, last + 1) },
      {
        label: t('appCtxDuplicateSlide'),
        onClick: () => void slideActions.duplicateSlides(ctx, sel),
      },
      {
        label: t('appCtxDeleteSlide'),
        danger: true,
        disabled: slides.length <= sel.length,
        onClick: () => void slideActions.deleteSlides(ctx, sel),
      },
      null,
      { label: t('appCtxAddSectionBefore'), onClick: () => void slideActions.addSectionAt(ctx, i) },
      null,
      ...layoutItems(ctx, i),
      null,
      {
        label: t('appCtxChangeBgImage'),
        onClick: () => {
          ctx.setCurrent(i)
          void styleActions.onBackground(ctx, {
            kind: 'image',
            mode: 'stretch',
            pick: true,
            slideIndex: i,
          })
        },
      },
      {
        label: t('appCtxFormatBackground'),
        onClick: () => {
          ctx.setCurrent(i)
          ctx.openBgFormat()
        },
      },
      null,
      {
        label: slides[i]?.hidden ? t('appCtxUnhideSlide') : t('appCtxHideSlide'),
        onClick: () => void showActions.setSlidesHidden(ctx, sel, !slides[i]?.hidden),
      },
      null,
      {
        label: t('ribbonNewComment'),
        onClick: () => {
          ctx.setCurrent(i)
          ctx.newComment()
        },
      },
    ]
  }
  if (ctxMenu.kind === 'gap') {
    // PowerPoint's blank-area menu: new slide / paste land at the insertion point,
    // a section can only start on a slide (not below the last one)
    const pos = ctxMenu.pos
    return [
      { label: t('appCtxCutSlide'), disabled: true },
      { label: t('appCtxCopySlide'), disabled: true },
      {
        label: t('appCtxPasteSlide'),
        disabled: !ctx.canPasteSlide,
        onClick: () => void clipboardActions.pasteSlideAfter(ctx, pos - 1),
      },
      {
        label: t('appCtxPasteSlideKeepSource'),
        disabled: !ctx.canPasteSlide,
        onClick: () => void clipboardActions.pasteSlideAfter(ctx, pos - 1, 'source'),
      },
      {
        label: t('appCtxPasteSlideAsPicture'),
        disabled: !ctx.canPasteSlide,
        onClick: () => void clipboardActions.pasteSlideAfter(ctx, pos - 1, 'picture'),
      },
      null,
      { label: t('appCtxNewSlide'), onClick: () => void slideActions.addSlideAt(ctx, pos) },
      {
        label: t('ribbonAddSection'),
        disabled: pos >= slides.length,
        onClick: () => void slideActions.addSectionAt(ctx, pos),
      },
      null,
      { label: t('ribbonTabSlideShow'), onClick: () => showActions.startSlideShow(ctx, true) },
    ]
  }
  if (ctxMenu.kind === 'section') {
    // PowerPoint's section-header menu; the unsectioned lead group (sid null) gets it too,
    // minus Rename since the file never stores that header
    const sid = ctxMenu.sectionId
    const si = sections.findIndex((s) => s.id === sid)
    const group = groupSections(sections, slides.length)?.find((g) => g.id === sid)
    const ownSlides = group ? group.end - group.start : 0
    return [
      {
        label: t('appCtxRenameSection'),
        disabled: sid == null,
        onClick: () => {
          if (sid != null) ctx.setRenamingSec({ id: sid, value: group?.name ?? '' })
        },
      },
      {
        label: t('appCtxRemoveSection'),
        danger: true,
        onClick: () => void slideActions.removeSectionAt(ctx, sid),
      },
      {
        label: t('appCtxRemoveAllSections'),
        danger: true,
        onClick: () => void slideActions.removeAllSections(ctx),
      },
      {
        label: t('appCtxRemoveSectionSlides'),
        danger: true,
        disabled: !group || ownSlides >= slides.length,
        onClick: () => void slideActions.removeSectionWithSlides(ctx, sid),
      },
      null,
      {
        label: t('appCtxMoveSectionUp'),
        disabled: si <= 0,
        onClick: () => {
          if (sid != null) void slideActions.moveSectionDir(ctx, sid, 'up')
        },
      },
      {
        label: t('appCtxMoveSectionDown'),
        disabled: si < 0 || si >= sections.length - 1,
        onClick: () => {
          if (sid != null) void slideActions.moveSectionDir(ctx, sid, 'down')
        },
      },
      null,
      {
        label: t('appCtxCollapseAll'),
        onClick: () => ctx.setCollapsedSecs(setAllCollapsed(sections, true)),
      },
      {
        label: t('appCtxExpandAll'),
        onClick: () => ctx.setCollapsedSecs(setAllCollapsed(sections, false)),
      },
    ]
  }
  if (ctxMenu.kind === 'pathPoint') return pathPointMenuItems(ctxMenu.rows, ctxMenu.exit)
  if (ctxMenu.kind === 'canvas' && ctxMenu.guide !== undefined)
    return guideItems(ctx.view, ctxMenu.guide)
  if (ctxMenu.kind === 'canvas') {
    // PowerPoint's blank-canvas menu order; cut/copy are placeholders (nothing is selected)
    return [
      { label: t('appCtxCut'), hint: '⌘X', disabled: true },
      { label: t('appCtxCopy'), hint: '⌘C', disabled: true },
      {
        label: t('appCtxPaste'),
        hint: '⌘V',
        disabled: !ctx.hasClipboard,
        onClick: () => void clipboardActions.pasteClipboard(ctx),
      },
      null,
      { label: t('ribbonRuler'), checked: ctx.showRuler, onClick: ctx.toggleRuler },
      gridAndGuides(ctx.view),
      null,
      { label: t('appCtxNewSlide'), onClick: () => void slideActions.addSlide(ctx) },
      ...layoutItems(ctx, current),
      null,
      { label: t('appCtxFormatBackground'), onClick: () => ctx.openBgFormat() },
      { label: t('ribbonNewComment'), onClick: () => ctx.newComment() },
    ]
  }
  if (ctxMenu.kind === 'text') {
    // Every command runs against the editor selection saved when the menu opened, so the
    // edit session and its DOM range survive the menu taking the click
    const onSel = (fn: () => void) => () => {
      restoreEditSelection()
      fn()
    }
    const native = (op: 'cut' | 'copy' | 'paste') =>
      onSel(() => void window.slidesApi.nativeClipboard(op))
    const editedId = ctx.editing?.sourceId ?? ctx.editingCell?.sourceId
    return [
      { label: t('appCtxCut'), hint: '⌘X', disabled: ctxMenu.collapsed, onClick: native('cut') },
      { label: t('appCtxCopy'), hint: '⌘C', disabled: ctxMenu.collapsed, onClick: native('copy') },
      {
        label: t('appCtxPaste'),
        hint: '⌘V',
        disabled: !ctx.hasClipboard,
        onClick: native('paste'),
      },
      null,
      ...(ctx.editingCell ? [...cellItems(ctx), null] : []),
      { label: t('ribbonBold'), hint: '⌘B', onClick: onSel(() => styleActions.onFormat('bold')) },
      {
        label: t('ribbonItalic'),
        hint: '⌘I',
        onClick: onSel(() => styleActions.onFormat('italic')),
      },
      {
        label: t('ribbonUnderline'),
        hint: '⌘U',
        onClick: onSel(() => styleActions.onFormat('underline')),
      },
      null,
      { label: t('appCtxFontDlg'), hint: '⌘T', onClick: onSel(ctx.textDialogs.openFont) },
      { label: t('appCtxParagraphDlg'), onClick: onSel(ctx.textDialogs.openParagraph) },
      {
        label: t('ribbonBullets'),
        onClick: onSel(() => styleActions.onParagraphFormat(ctx, { bullet: 'char' })),
      },
      {
        label: t('ribbonNumbering'),
        onClick: onSel(() => styleActions.onParagraphFormat(ctx, { bullet: 'number' })),
      },
      null,
      { label: t('appCtxHyperlink'), onClick: onSel(() => void insertActions.openLinkDialog(ctx)) },
      {
        // Withhold the selection from the model. Disabled on a bare caret, like Cut/Copy above:
        // there is nothing there to hide, but the row stays so the menu does not reflow.
        // A selection that is already withheld clears the mark instead of asking again.
        label: t('redactMenuLabel'),
        disabled: ctxMenu.collapsed,
        onClick: onSel(() => redactActions.openTextRedaction(ctx)),
      },
      {
        label: t('appCtxSelectAll'),
        hint: '⌘A',
        onClick: onSel(() => void document.execCommand('selectAll')),
      },
      null,
      {
        label: t('paneFormatTitleTyped', {
          type: nodeTypeName(editedId ? ctx.findNodeCtx(editedId)?.node : undefined),
        }),
        onClick: () => ctx.openFormat(),
      },
    ]
  }
  const node = slide?.nodes.find((n) => n.sourceId === ctxMenu.targetId)
  const single = selectedIds.length === 1
  const chartType = chartTypeChoice(node?.type === 'chart' ? node.styleInfo : null)
  const pictureIds = selectedIds.length ? selectedIds : [ctxMenu.targetId]
  // Group: multi-select and all are text/shape/picture
  const canGroup =
    selectedIds.length >= 2 &&
    selectedIds.every((id) => {
      const n = slide?.nodes.find((nn) => nn.sourceId === id)
      return n && (n.type === 'text' || n.type === 'shape' || n.type === 'picture')
    })
  const smartArtPicture = single ? smartArtPictureTarget(ctx) : null
  // Ungroup: single selection and it's a group; a diagram becomes the shapes it is drawn with
  const canUngroup = single && node?.type === 'group' && !node.locked
  const canRegroup =
    !!slide && !!arrangeActions.regroupCandidates(ctx.ungroupedSets, slide, selectedIds)
  // a cell that was not among those picked has been picked by the right click
  const cells = ctx.tableSelection?.cells ?? []
  const anchorItem = (label: StringKey, anchor: 'top' | 'middle' | 'bottom'): CtxItem => ({
    label: t(label),
    onClick: () => void tableActions.setTableCellsAnchor(ctx, ctxMenu.targetId, cells, anchor),
  })
  const tableItems: Array<CtxItem | null> = ctxMenu.cell
    ? [
        ...cellItems(ctx),
        null,
        anchorItem('appCtxCellAnchorTop', 'top'),
        anchorItem('appCtxCellAnchorMiddle', 'middle'),
        anchorItem('appCtxCellAnchorBottom', 'bottom'),
        null,
        {
          label: t('appCtxCellShading'),
          swatches: [...TABLE_SHADING_COLORS, 'none'],
          onSwatch: (color) => ctx.table!.shadeCells(color),
        },
        null,
      ]
    : []
  const isLine = !!(node as { line?: unknown } | undefined)?.line
  const defaultLabel = single && defaultObjectLabel(node)
  const lockable = arrangeActions.lockTargets(ctx)
  const lockRow = (locked: boolean): CtxItem[] =>
    lockable.some((n) => !!n.locked !== locked)
      ? [
          {
            label: t(locked ? 'appCtxLock' : 'appCtxUnlock'),
            onClick: () => void arrangeActions.toggleLock(ctx, locked),
          },
        ]
      : []
  const zOrder = (dir: 'front' | 'back' | 'forward' | 'backward') => ({
    label: t(
      dir === 'front'
        ? 'appCtxBringToFront'
        : dir === 'back'
          ? 'appCtxSendToBack'
          : dir === 'forward'
            ? 'appCtxBringForward'
            : 'appCtxSendBackward',
    ),
    onClick: () => void arrangeActions.reorderSelected(ctx, ctxMenu.targetId, dir),
  })
  // WPS-style shape/picture menu: Delete sits with the clipboard group so it is findable
  // without scrolling, and rotate/flip and align/distribute (ribbon-only in PowerPoint)
  // collapse into flyouts to keep the menu shorter than the viewport
  return [
    ...tableItems,
    { label: t('appCtxCut'), hint: '⌘X', onClick: () => void clipboardActions.cutSelected(ctx) },
    { label: t('appCtxCopy'), hint: '⌘C', onClick: () => void clipboardActions.copySelected(ctx) },
    {
      label: t('appCtxPaste'),
      hint: '⌘V',
      disabled: !ctx.hasClipboard,
      onClick: () => void clipboardActions.pasteClipboard(ctx),
    },
    {
      label: t('appCtxDelete'),
      hint: '⌫',
      danger: true,
      onClick: () => void clipboardActions.deleteSelected(ctx),
    },
    null,
    ...(node && isEditableText(node)
      ? [{ label: t('appCtxEditText'), onClick: () => ctx.startEdit(ctxMenu.targetId) } as CtxItem]
      : []),
    // a real diagram's text is its list of items
    ...(single && node?.type === 'group' && node.smartArt
      ? [
          {
            label: t('appCtxEditText'),
            disabled: !!node.locked,
            onClick: () => ctx.openSmartArtText(ctxMenu.targetId),
          } as CtxItem,
          // the picture place of the item picked, or the diagram's own one
          ...(smartArtPicture
            ? [
                {
                  label: t('ribbonReplacePicture'),
                  disabled: !!node.locked,
                  sub: [
                    {
                      label: t('ribbonPicChangeFile'),
                      onClick: () =>
                        void fillSmartArtPicture(
                          ctx,
                          smartArtPicture.sourceId,
                          smartArtPicture.path,
                        ),
                    },
                  ],
                } as CtxItem,
              ]
            : []),
        ]
      : []),
    // Connectors are endpoint-based (p:cxnSp): swapping their prstGeom would
    // orphan the connection metadata, so they keep their existing menu.
    ...(single && node?.type === 'shape' && !isLine
      ? [
          {
            label: t('appCtxChangeShape'),
            onClick: () => ctx.openChangeShape(ctxMenu.targetId, ctxMenu.x, ctxMenu.y),
          } as CtxItem,
        ]
      : []),
    ...(single && node && (node.type === 'shape' || node.type === 'text') && !isLine
      ? [
          {
            label: t('appCtxEditPoints'),
            disabled: !canEditPoints(node),
            onClick: () => ctx.setEditPointsTarget({ sourceId: ctxMenu.targetId, vertex: null }),
          } as CtxItem,
        ]
      : []),
    ...(node?.type !== 'table'
      ? [
          {
            label: t('appCtxGroup'),
            disabled: !canGroup && !canUngroup && !canRegroup,
            sub: [
              {
                label: t('appCtxGroup'),
                hint: '⌘G',
                disabled: !canGroup,
                onClick: () => void arrangeActions.groupSelected(ctx),
              },
              {
                label: t('appCtxUngroup'),
                hint: '⌘⇧G',
                disabled: !canUngroup,
                onClick: () => void arrangeActions.ungroupSelected(ctx),
              },
              {
                label: t('appCtxRegroup'),
                disabled: !canRegroup,
                onClick: () => void arrangeActions.regroupSelected(ctx),
              },
            ],
          } as CtxItem,
        ]
      : []),
    {
      label: t('appCtxBringToFront'),
      disabled: !single,
      sub: [zOrder('front'), zOrder('forward')],
    },
    {
      label: t('appCtxSendToBack'),
      disabled: !single,
      sub: [zOrder('back'), zOrder('backward')],
    },
    // both for a selection of locked and free ones
    ...lockRow(true),
    ...lockRow(false),
    ...(node?.type !== 'table'
      ? [
          {
            label: t('appCtxSaveAsPicture'),
            disabled: !pictureEditActions.canSaveAsPicture(ctx, pictureIds),
            onClick: () => void pictureEditActions.saveSelectionAsPicture(ctx, pictureIds),
          } as CtxItem,
        ]
      : []),
    ...(single
      ? [
          {
            label: t('appCtxHyperlink'),
            onClick: () => void insertActions.openLinkDialog(ctx),
          } as CtxItem,
        ]
      : []),
    ...(node?.type === 'chart'
      ? [
          {
            label: t('ribbonChangeChartType'),
            disabled: !single,
            // PowerPoint's categories, a rule between them
            sub: chartType.categories.flatMap((category, i) => [
              ...(i > 0 ? [null] : []),
              ...category.groups.flatMap((group) =>
                group.kinds.map((k) => ({
                  label: t(k.label),
                  checked: k.kind === chartType.current,
                  onClick: () => {
                    if (k.kind !== chartType.current)
                      void styleActions.onEditChart(ctx, { kind: k.kind })
                  },
                })),
              ),
            ]),
          } as CtxItem,
          {
            label: t('ribbonEditData'),
            disabled: !single,
            onClick: () => void styleActions.openChartDataDialog(ctx),
          } as CtxItem,
        ]
      : []),
    ...(node && node.type === 'picture'
      ? [
          {
            label: t('ribbonReplacePicture'),
            onClick: () => void pictureEditActions.replacePicture(ctx),
          } as CtxItem,
          {
            label: t('appCtxCropPicture'),
            onClick: () => pictureEditActions.startCrop(ctx),
          } as CtxItem,
          ...(!(node as PictureRenderNode).media
            ? [
                {
                  label: t('appCtxRemoveBackground'),
                  onClick: () => pictureEditActions.startCutout(ctx),
                } as CtxItem,
              ]
            : []),
          // A picture, a video or an audio clip has no runs to mark, so it is withheld through
          // the setRedaction op. Disabled on a multi-selection, like Bring to Front above: the
          // op addresses one element, and marking only the right-clicked one of several would
          // withhold less than the reader asked for. The row stays so the menu does not reflow.
          {
            label: t('redactMenuLabel'),
            disabled: !single,
            onClick: () => void redactActions.toggleElementRedaction(ctx, ctxMenu.targetId),
          } as CtxItem,
        ]
      : []),
    ...(defaultLabel
      ? [
          {
            label: t(defaultLabel),
            onClick: () => void insertActions.setAsDefault(ctx, ctxMenu.targetId),
          } as CtxItem,
        ]
      : []),
    ...(single
      ? [{ label: t('appCtxSizePosition'), onClick: () => ctx.openFormat('size') } as CtxItem]
      : []),
    {
      // findNodeCtx also resolves children of the group being edited (node is top-level only)
      label: t('paneFormatTitleTyped', {
        type: nodeTypeName(node ?? ctx.findNodeCtx(ctxMenu.targetId)?.node),
      }),
      onClick: () => ctx.openFormat(),
    },
    null,
    // Rotate/flip for shapes, pictures and groups; connectors are endpoint-based
    ...(node &&
    (node.type === 'shape' || node.type === 'picture' || node.type === 'group') &&
    !isLine
      ? [
          {
            label: t('appCtxRotate'),
            sub: [
              {
                label: t('appCtxRotateLeft90'),
                onClick: () => void arrangeActions.rotateSelected(ctx, -90),
              },
              {
                label: t('appCtxRotateRight90'),
                onClick: () => void arrangeActions.rotateSelected(ctx, 90),
              },
              null,
              {
                label: t('appCtxFlipH'),
                onClick: () => void arrangeActions.flipSelected(ctx, 'h'),
              },
              {
                label: t('appCtxFlipV'),
                onClick: () => void arrangeActions.flipSelected(ctx, 'v'),
              },
            ],
          } as CtxItem,
        ]
      : []),
    ...(selectedIds.length >= 1
      ? [
          {
            label: t('ribbonAlignMenu'),
            sub: [
              {
                label: t('appCtxAlignLeft'),
                onClick: () => void arrangeActions.alignSelected(ctx, 'left'),
              },
              {
                label: t('appCtxAlignCenterH'),
                onClick: () => void arrangeActions.alignSelected(ctx, 'center-h'),
              },
              {
                label: t('appCtxAlignRight'),
                onClick: () => void arrangeActions.alignSelected(ctx, 'right'),
              },
              {
                label: t('appCtxAlignTop'),
                onClick: () => void arrangeActions.alignSelected(ctx, 'top'),
              },
              {
                label: t('appCtxAlignCenterV'),
                onClick: () => void arrangeActions.alignSelected(ctx, 'center-v'),
              },
              {
                label: t('appCtxAlignBottom'),
                onClick: () => void arrangeActions.alignSelected(ctx, 'bottom'),
              },
              ...(selectedIds.length >= 3
                ? [
                    null,
                    {
                      label: t('appCtxDistributeH'),
                      onClick: () => void arrangeActions.alignSelected(ctx, 'distribute-h'),
                    },
                    {
                      label: t('appCtxDistributeV'),
                      onClick: () => void arrangeActions.alignSelected(ctx, 'distribute-v'),
                    },
                  ]
                : []),
            ],
          } as CtxItem,
        ]
      : []),
    ...(selectedIds.length >= 2
      ? [
          {
            label: t('ribbonSameWidth'),
            onClick: () => void arrangeActions.alignSelected(ctx, 'same-w'),
          } as CtxItem,
          {
            label: t('ribbonSameHeight'),
            onClick: () => void arrangeActions.alignSelected(ctx, 'same-h'),
          } as CtxItem,
          {
            label: t('ribbonSameSize'),
            onClick: () => void arrangeActions.alignSelected(ctx, 'same-size'),
          } as CtxItem,
        ]
      : []),
    null,
    { label: t('ribbonNewComment'), onClick: () => ctx.newComment() },
  ]
}

/** Layout ▸ (the deck's slideLayouts) + Reset Slide, applied to slide `index` */
function layoutItems(ctx: ActionCtx, index: number): Array<CtxItem | null> {
  const layouts = ctx.layouts ?? []
  return [
    {
      label: t('ribbonLayout'),
      disabled: layouts.length === 0,
      sub: layouts.map((lay) => ({
        label: layoutLabel(lay.name, t),
        onClick: () => void slideActions.setSlideLayoutAt(ctx, index, lay.path),
      })),
    },
    {
      label: t('appCtxResetSlide'),
      onClick: () => void slideActions.setSlideLayoutAt(ctx, index),
    },
  ]
}

/** Format-pane type name (same mapping as FormatPane's title) for the context-menu label */
function nodeTypeName(node: { type: string } | undefined): string {
  switch (node?.type) {
    case 'picture':
      return t('paneFormatPicture')
    case 'group':
      return t('paneFormatGroup')
    case 'text':
      return t('paneFormatTextBox')
    case 'table':
      return t('ribbonGroupTable')
    case 'chart':
      return t('ribbonChart')
    default:
      return t('paneFormatShape')
  }
}

/** "Set as Default …", by what new objects can take after the object; not after a placeholder */
function defaultObjectLabel(node: RenderNode | undefined): StringKey | undefined {
  if ((node?.type !== 'shape' && node?.type !== 'text') || node.placeholder) return undefined
  if (node.line) return 'appCtxSetDefaultLine'
  return node.txBox ? 'appCtxSetDefaultTextBox' : 'appCtxSetDefaultShape'
}

/** Rows, columns and merging, for the cells picked or the one typed in */
function cellItems({ table }: ActionCtx): Array<CtxItem | null> {
  return [
    { label: t('appCtxInsertRowAbove'), onClick: () => table.insert('above') },
    { label: t('appCtxInsertRowBelow'), onClick: () => table.insert('below') },
    { label: t('appCtxInsertColLeft'), onClick: () => table.insert('left') },
    { label: t('appCtxInsertColRight'), onClick: () => table.insert('right') },
    { label: t('appCtxDeleteRow'), danger: true, onClick: () => table.remove('rows') },
    { label: t('appCtxDeleteCol'), danger: true, onClick: () => table.remove('cols') },
    null,
    { label: t('ribbonTblMergeCells'), disabled: !table.canMerge, onClick: table.merge },
    { label: `${t('ribbonTblSplitCells')}…`, onClick: table.openSplit },
  ]
}
