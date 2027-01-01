import type { RenderNode } from '@genoffice/pptx-render'

/** 'mixed' = multi-select spanning pictures/groups: only selection-wide commands (outline) apply */
export type ContextElementType =
  'table' | 'chart' | 'picture' | 'shape' | 'textShape' | 'mixed' | null
export type ContextTab =
  | 'tableDesign'
  | 'tableLayout'
  | 'chartDesign'
  | 'pictureFormat'
  | 'playback'
  | 'smartArtDesign'
  | 'model3dFormat'
  | 'shapeFormat'
/** Canvas request to activate a contextual tab (seq distinguishes repeated requests for the same tab) */
export interface ContextTabRequest {
  tab: ContextTab
  seq: number
}

function nodeHasVisibleText(node: RenderNode): boolean {
  if (node.type === 'text' || node.type === 'shape') {
    return (node.text?.lines ?? []).some((line) =>
      line.runs.some((run) => run.text.trim().length > 0),
    )
  }
  return node.type === 'group' && node.children.some(nodeHasVisibleText)
}

/** A real diagram, drawn as a group: one object, formatted through its own parts */
export const isDiagramNode = (node: RenderNode | undefined | null): boolean =>
  node?.type === 'group' && !!node.smartArt

export function contextElementTypeForNode(node: RenderNode): ContextElementType {
  if (node.type === 'table' || node.type === 'chart' || node.type === 'picture') return node.type
  if (node.type === 'shape') return nodeHasVisibleText(node) ? 'textShape' : 'shape'
  if (node.type === 'group') return nodeHasVisibleText(node) ? 'textShape' : 'shape'
  return null
}

const NO_TABS: ContextTab[] = []
const TABS: Record<NonNullable<ContextElementType>, ContextTab[]> = {
  table: ['tableDesign', 'tableLayout'],
  chart: ['chartDesign'],
  picture: ['pictureFormat'],
  // Mixed selections use picture-format: its outline command spans the whole
  // selection while picture-only tools (crop/transparency) stay disabled
  mixed: ['pictureFormat'],
  shape: ['shapeFormat'],
  textShape: ['shapeFormat'],
}

/** a video or a sound is a picture that also plays */
const MEDIA_TABS: ContextTab[] = ['pictureFormat', 'playback']
/** a 3D model has a tab of its own in place of Picture Format */
const MODEL3D_TABS: ContextTab[] = ['model3dFormat']
/** a real diagram has SmartArt Design before its format tab, as PowerPoint does */
const DIAGRAM_TABS: ContextTab[] = ['smartArtDesign', 'shapeFormat']

/**
 * The tabs that come beside the others for what is selected. They are only shown: the tab that is up
 * stays, as in PowerPoint, until one of them is asked for.
 */
export const contextTabsFor = (
  type: ContextElementType | undefined,
  special?: 'media' | 'diagram' | 'model3d' | null,
): ContextTab[] =>
  special === 'media'
    ? MEDIA_TABS
    : special === 'diagram'
      ? DIAGRAM_TABS
      : special === 'model3d'
        ? MODEL3D_TABS
        : type
          ? TABS[type]
          : NO_TABS

/** Tab a double-click on a non-text object jumps to (PowerPoint opens the object's tools) */
export function contextualTabFor(node: RenderNode): ContextTab | null {
  const special = node.type === 'picture' && node.model3d ? 'model3d' : null
  return contextTabsFor(contextElementTypeForNode(node), special)[0] ?? null
}
