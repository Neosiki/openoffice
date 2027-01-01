/**
 * The picture tools: what the Picture Format tab shows of the pictures picked, what it does to
 * them, and the dialogs it opens. App hands `ribbon` to the ribbon, draws `dialogs`, and lays
 * `overlay` over the slide.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { PictureRenderNode, RenderNode } from '@genoffice/pptx-render'
import type { PictureFormatPatch, SetEffectsPatch } from '../shared/ipc'
import type { ActionCtx } from './action-context'
import { editCommitted, flushActiveEdit } from './active-edit'
import {
  AltTextDialog,
  CompressPicturesDialog,
  type PictureEffectHost,
} from './components/RibbonPictureMenus'
import { accentColors } from './effect-presets'
import { t } from './i18n/locale'
import {
  compressTargets as compressTargetsOf,
  cropPicture,
  cropPictures,
  formatSelectedPictures,
  loadEffectBase,
  pictureColorAt,
  pictureNode,
  pictureTargets as pictureTargetsOf,
  previewImageEffects,
  replacePictureFromClipboard,
  runCropCommand,
  setImageEffects,
  type CropCommand,
} from './picture-format-actions'
import { naturalSize, resetSize } from './picture-presets'
import { selectionTargets } from './selection-targets'
import { TransparentColorOverlay } from './TransparentColorOverlay'

/** What the tab needs to know of the first picture picked */
export interface PickedPicture {
  sourceId: string
  url?: string
  lum?: { bright: number; contrast: number }
  opacity?: number
  /** one of the pictures is cropped */
  cropped: boolean
  /** it is the one object picked, on the slide itself */
  single: boolean
  /** it is the one picture the crop commands reach */
  cropSingle: boolean
  croppable: boolean
  box: PictureRenderNode['box']
  scale: number
  aspectLocked: boolean
}

export interface PictureRibbon {
  picture: PickedPicture | null
  /** colors of the accents, for the effect galleries */
  accents: readonly string[]
  /** something is picked that takes a shadow, a glow and the like */
  hasEffectTargets: boolean
  cropping: boolean
  format: (patch: PictureFormatPatch) => void
  resetSize: () => void
  setOpacity: (opacity: number) => void
  setEffects: (effects: SetEffectsPatch) => void
  effects: PictureEffectHost
  crop: (cmd: CropCommand) => void
  pickTransparent: () => void
  compress?: () => void
  /** of the picture picked, or of another object that is a picture to the deck */
  altText: (sourceId?: string) => void
  setSize: (size: { w: number; h: number }) => void
  replaceFromClipboard: () => void
}

type EffectChange = Parameters<typeof setImageEffects>[1]

/** a picture or a shape: what PowerPoint gives shadows, glows and bevels */
const takesEffects = (node: RenderNode): boolean =>
  node.type === 'picture' || node.type === 'shape' || node.type === 'text'

export function usePictureTools({
  ctxRef,
  view,
  hasDoc,
  onTransform,
}: {
  ctxRef: { current: ActionCtx }
  view: Pick<
    ActionCtx,
    'slide' | 'current' | 'selectedIds' | 'findNodeCtx' | 'enteredGroupId' | 'cropTarget'
  >
  hasDoc: boolean
  onTransform: (sourceId: string, box: PictureRenderNode['box']) => unknown
}): { ribbon: PictureRibbon; dialogs: ReactNode; overlay: ReactNode } {
  const { slide, current, selectedIds, findNodeCtx, enteredGroupId, cropTarget } = view
  const getCtx = () => ctxRef.current
  const [compressing, setCompressing] = useState(false)
  const [altText, setAltText] = useState<{ sourceId: string; text: string } | null>(null)
  /** Set Transparent Color waits for a click on this picture */
  const [picking, setPicking] = useState<string | null>(null)
  const [accents, setAccents] = useState<readonly string[]>([])

  const targets = useMemo(
    () => pictureTargetsOf({ selectedIds, findNodeCtx }),
    [selectedIds, findNodeCtx],
  )
  const compressTargets = useMemo(
    () => compressTargetsOf({ selectedIds, findNodeCtx }),
    [selectedIds, findNodeCtx],
  )
  const hasEffectTargets = useMemo(
    () => selectionTargets({ selectedIds, findNodeCtx }, takesEffects).length > 0,
    [selectedIds, findNodeCtx],
  )
  const picture = useMemo((): PickedPicture | null => {
    const first = targets[0]
    const pic = first ? pictureNode(slide, first) : null
    if (!pic) return null
    const crops = cropPictures({ slide, selectedIds, enteredGroupId } as ActionCtx)
    return {
      sourceId: pic.sourceId,
      ...(pic.dataUrl ? { url: pic.dataUrl } : {}),
      ...(pic.lum ? { lum: pic.lum } : {}),
      ...(pic.opacity != null ? { opacity: pic.opacity } : {}),
      cropped: crops.some((x) => !!x.srcRect),
      single: selectedIds.length === 1 && !first!.groupId && selectedIds[0] === pic.sourceId,
      cropSingle: selectedIds.length === 1 && crops.length === 1,
      croppable: crops.length > 0,
      box: pic.box,
      scale: slide?.scale ?? 1,
      aspectLocked: !!pic.aspectLocked,
    }
  }, [targets, slide, selectedIds, enteredGroupId])

  useEffect(() => {
    if (picking && picture?.sourceId !== picking) setPicking(null)
  }, [picking, picture])

  // the galleries show the colors of the deck's theme; read again on every slide, they may change
  useEffect(() => {
    if (!hasEffectTargets) return
    let stale = false
    void window.slidesApi.getThemeColors().then((scheme) => {
      if (!stale) setAccents(accentColors(scheme))
    })
    return () => {
      stale = true
    }
  }, [hasEffectTargets, slide])

  const settled = async (): Promise<ActionCtx> => {
    await flushActiveEdit(getCtx())
    await editCommitted(getCtx())
    return getCtx()
  }
  const format = (patch: PictureFormatPatch, sizeFromImage = false) =>
    formatSelectedPictures(getCtx, patch, { sizeFromImage })

  const setOpacity = async (opacity: number) => {
    const ctx = getCtx()
    // the op does not reach into groups
    const own = targets.filter((x) => !x.groupId)
    const batch = own.length > 1 && (await window.slidesApi.beginHistoryBatch())
    let last = null
    try {
      for (const { sourceId } of own)
        last =
          (await window.slidesApi.editPictureOpacity({
            slideIndex: ctx.current,
            sourceId,
            opacity,
          })) ?? last
    } finally {
      if (batch) await window.slidesApi.endHistoryBatch()
    }
    if (last) ctx.applySlide(ctx.current, last)
  }

  const setEffects = async (effects: SetEffectsPatch) => {
    const ctx = await settled()
    const reached = selectionTargets(ctx, takesEffects)
    if (!reached.length) return
    const updated = await window.slidesApi.setEffects({
      slideIndex: ctx.current,
      sourceId: reached[0]!.sourceId,
      effects,
      targets: reached,
    })
    if (updated) ctx.applySlide(ctx.current, updated)
  }

  const resetPictureSize = async () => {
    if (!picture?.single) return
    const { url, box, scale } = picture
    const emu = (px: number) => (px / scale) * 9525
    const natural = await naturalSize(url, url ? getCtx().images.get(url) : undefined)
    // an image the canvas cannot measure (a metafile not yet drawn) is measured from its part
    await format(
      { reset: true, size: resetSize({ cx: emu(box.w), cy: emu(box.h) }, natural) },
      !natural,
    )
  }

  const pickTransparentAt = async (fx: number, fy: number) => {
    const ctx = getCtx()
    const pic = cropPicture(ctx)
    setPicking(null)
    const img = pic?.dataUrl ? ctx.images.get(pic.dataUrl) : undefined
    const color = pic && img ? pictureColorAt(pic, img, fx, fy) : null
    if (color) await format({ transparent: color })
    else ctx.setStatus(t('appStatusTransparentNone'))
  }

  const compress = async (choice: {
    ppi: number | null
    deleteCropped: boolean
    selectedOnly: boolean
    original?: true
  }) => {
    setCompressing(false)
    const ctx = await settled()
    const r = await window.slidesApi.compressPictures({
      slideIndex: ctx.current,
      ppi: choice.ppi,
      deleteCropped: choice.deleteCropped,
      ...(choice.original ? { original: true } : {}),
      ...(choice.selectedOnly ? { sourceIds: compressTargets.map((x) => x.sourceId) } : {}),
    })
    if (!r) return
    if (!r.slides) return ctx.setStatus(t('appStatusPicturesCompressNone'))
    if (ctx.cropTarget) ctx.setCropTarget(null)
    ctx.setSlides(r.slides)
    if (r.reparsed) ctx.setSelectedIds([])
    ctx.setDirty(true)
    const mb = r.savedBytes / 1048576
    const size =
      mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(r.savedBytes / 1024))} KB`
    ctx.setStatus(t('appStatusPicturesCompressed', { n: String(r.changed), size }))
  }

  const openAltText = async (sourceId = picture?.single ? picture.sourceId : undefined) => {
    if (!sourceId) return
    setAltText({
      sourceId,
      text: await window.slidesApi.getAltText({ slideIndex: getCtx().current, sourceId }),
    })
  }
  const saveAltText = async (text: string) => {
    if (!altText) return
    setAltText(null)
    if (text === altText.text) return
    const ctx = getCtx()
    const r = await window.slidesApi.setAltText({
      slideIndex: ctx.current,
      sourceId: altText.sourceId,
      text,
    })
    if (!r) return
    ctx.setSelectedIds([r.sourceId])
    ctx.applySlide(ctx.current, r.slide)
  }

  const effects = useMemo(
    (): PictureEffectHost => ({
      loadBase: () => {
        const ctx = ctxRef.current
        const [first] = pictureTargetsOf(ctx)
        return first ? loadEffectBase(ctx.current, first) : Promise.resolve(null)
      },
      onPick: (change: EffectChange) => void setImageEffects(() => ctxRef.current, change),
      onPreview: (change: EffectChange | null) => void previewImageEffects(ctxRef.current, change),
    }),
    [ctxRef],
  )

  const ribbon: PictureRibbon = {
    picture,
    accents,
    hasEffectTargets,
    cropping: cropTarget != null,
    format: (patch) => void format(patch),
    resetSize: () => void resetPictureSize(),
    setOpacity: (opacity) => void setOpacity(opacity),
    setEffects: (fx) => void setEffects(fx),
    effects,
    crop: (cmd) => void runCropCommand(getCtx, cmd),
    pickTransparent: () => {
      if (!picture?.single) return
      setPicking(picture.sourceId)
      getCtx().setStatus(t('appStatusTransparentPick'))
    },
    ...(hasDoc ? { compress: () => setCompressing(true) } : {}),
    altText: (sourceId) => void openAltText(sourceId),
    setSize: (size) => picture && onTransform(picture.sourceId, { ...picture.box, ...size }),
    replaceFromClipboard: () => void replacePictureFromClipboard(getCtx()),
  }

  return {
    ribbon,
    dialogs: (
      <>
        {compressing && (
          <CompressPicturesDialog
            hasSelection={compressTargets.length > 0}
            onClose={() => setCompressing(false)}
            onApply={(choice) => void compress(choice)}
          />
        )}
        {altText && (
          <AltTextDialog
            initial={altText.text}
            onClose={() => setAltText(null)}
            onSave={(text) => void saveAltText(text)}
          />
        )}
      </>
    ),
    overlay: picking && picture?.sourceId === picking && (
      <TransparentColorOverlay
        key={current}
        box={picture.box}
        onPick={(fx, fy) => void pickTransparentAt(fx, fy)}
        onCancel={() => setPicking(null)}
      />
    ),
  }
}
