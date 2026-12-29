// Ink tool module "picture": [Picture] opens the phone's picture picker and puts what was picked on
// the page in view, picked (features/ink/picture). While it is on a tap picks a picture of ours,
// the file's too, to move, size, turn, crop, copy or delete it; a hold on an empty place pastes. A
// picture of the file stays in the page's picture until it is picked or stands elsewhere; then this
// app draws it (`hiddenAnnotIds`).
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { IconCheck, IconClose } from '../../../../../components/MobileIcons'
import { iconPx } from '../../../../../ds'
import { pdfjsAnnotId } from '../../../../../../../../pdf/src/renderer/hidden-annots'
import { useBackLayer } from '../../../../../shell/backStack'
import { pickImageFile } from '../../../../pickPicture'
import type { Op, PdfFeatureContext, PdfFeaturePage } from '../../../edit/types'
import { IconLassoCopy, IconLassoDelete, IconLassoPaste } from '../lasso/icons'
import { mainPageElement } from '../mainPages'
import { savedInkStoreFor } from '../layer'
import { MarkMenu, type MarkMenuItem } from '../MarkMenu'
import { pictureClipboard } from '../picture/clipboard'
import { IconPictureCrop } from '../picture/icons'
import { asDrawing, cutPicture, pictureFromFile, type PictureSource } from '../picture/pictureImage'
import { PictureLayer } from '../picture/PictureLayer'
import {
  cropFrame,
  deletePictureOp,
  firstFrame,
  frameOf,
  picturesOn,
  placeOf,
  placePictureOp,
  replacePictureOp,
  WHOLE_PICTURE,
  type PictureCrop,
  type PictureDrawing,
  type PictureFrame,
  type PictureItem,
} from '../picture/pictureModel'
import { PictureViews } from '../picture/PictureViews'
import { savedPictureStoreFor } from '../picture/savedPictures'
import type { InkToolChrome, InkToolModule } from '../types'

interface Picked {
  readonly pageIndex: number
  readonly key: string
}

interface Spot {
  readonly pageIndex: number
  readonly at: readonly [number, number]
}

/** The part of a page on the screen, page view units; null when none of it is. */
function partInView(pageIndex: number, pageWidth: number) {
  const el = mainPageElement(pageIndex)
  const area = el?.closest('.m-pdf-scroll')?.getBoundingClientRect()
  const page = el?.getBoundingClientRect()
  if (!page || !area) return null
  const [left, top] = [Math.max(page.left, area.left), Math.max(page.top, area.top)]
  const width = Math.min(page.right, area.right) - left
  const height = Math.min(page.bottom, area.bottom) - top
  if (!(width > 0 && height > 0)) return null
  const scale = page.width / pageWidth
  return {
    x: (left - page.left) / scale,
    y: (top - page.top) / scale,
    width: width / scale,
    height: height / scale,
  }
}

function usePicture(ctx: PdfFeatureContext): InkToolChrome {
  const { model, services, edits, t, editing } = ctx
  const on = editing && ctx.activeTool === 'picture'
  const saved = savedInkStoreFor(model, services.engine)
  useSyncExternalStore(saved.subscribe, saved.version)
  const images = savedPictureStoreFor(model, services.engine)
  const imagesRead = useSyncExternalStore(images.subscribe, images.version)
  const clip = useSyncExternalStore(pictureClipboard.subscribe, pictureClipboard.get)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [crop, setCrop] = useState<PictureCrop | null>(null)
  const [spot, setSpot] = useState<Spot | null>(null)
  const ctxRef = useRef(ctx)
  ctxRef.current = ctx

  const moves = edits.pictureMoves
  const wanted = on || (moves?.length ?? 0) > 0
  useEffect(() => {
    if (wanted) saved.request([0])
  }, [wanted, saved])

  const itemsOn = (pageIndex: number) => picturesOn(pageIndex, edits, saved.picturesOn(pageIndex))

  // ── the picked one ────────────────────────────────────────────────────────

  const current =
    (on && picked && itemsOn(picked.pageIndex).find((p) => p.key === picked.key)) || null
  const letGo = () => {
    setPicked(null)
    setCrop(null)
    setSpot(null)
  }
  const stale = (picked !== null && !current) || (!on && spot !== null)
  useEffect(() => {
    if (!stale) return
    setPicked(null)
    setCrop(null)
    setSpot(null)
  }, [stale])
  useBackLayer(on && (current !== null || spot !== null), letGo)
  useBackLayer(on && crop !== null, () => setCrop(null))

  const pick = (item: PictureItem | null) => {
    setSpot(null)
    setCrop(null)
    if (item?.locked) services.showToast(t('pdfAnnotLocked'))
    setPicked(item && !item.locked ? { pageIndex: item.pageIndex, key: item.key } : null)
  }

  // the images this app draws itself
  const pickedSaved = current?.source.kind === 'saved' ? current.source.annot : null
  useEffect(() => {
    if (pickedSaved) void images.load(pickedSaved)
    for (const { annot } of moves ?? []) void images.load(annot)
  }, [images, pickedSaved, moves])
  const sourceOf = (item: PictureItem): PictureSource | undefined => {
    const { source } = item
    if (source.kind === 'pending') return source.drawing
    return source.moved || item.key === current?.key ? images.get(source.annot.objNum) : undefined
  }
  const hiddenAnnotIds = useMemo(() => {
    // the images read so far: a picture without one stays in the page's picture
    if (imagesRead === 0) return undefined
    const ids = new Map<number, string[]>()
    for (const { pageIndex, objNum } of [
      ...(moves ?? []).map((m) => m.annot),
      ...(pickedSaved ? [pickedSaved] : []),
    ]) {
      if (!images.get(objNum)) continue
      const id = pdfjsAnnotId(objNum)
      const page = ids.get(pageIndex) ?? []
      if (!page.includes(id)) ids.set(pageIndex, [...page, id].sort())
    }
    return ids.size > 0 ? ids : undefined
  }, [moves, pickedSaved, images, imagesRead])

  // ── what is done with them ────────────────────────────────────────────────

  const run = (op: Op) => {
    const result = ctxRef.current.services.dispatch([op])
    if (result.failures.length === 0) return result
    services.showToast(t('pdfDrawRefused'))
    return null
  }
  const add = (
    pageIndex: number,
    { image, format }: Pick<PictureDrawing, 'image' | 'format'>,
    frame: PictureFrame,
  ) => {
    const place = placeOf(frame, ctxRef.current.pageGeom(pageIndex))
    const drawing: PictureDrawing = { kind: 'picture', pageIndex, image, format, ...place }
    const id = run({ op: 'addDrawing', drawing })?.records[0]?.created?.[0]
    if (!id) return
    setSpot(null)
    setCrop(null)
    setPicked({ pageIndex, key: `p:${id}` })
  }

  const takeOne = async () => {
    const file = await pickImageFile()
    if (!file) return
    const picture = await pictureFromFile(file)
    const now = ctxRef.current
    if (!now.editing || now.activeTool !== 'picture') return
    if (!picture) {
      services.showToast({ message: t('pdfPictureFailed'), tone: 'error' })
      return
    }
    const pageIndex = now.viewer?.getCurrentPage() ?? 0
    const geom = now.pageGeom(pageIndex)
    const turned = geom.rot % 180 !== 0
    const unit = geom.userUnit ?? 1
    const [width, height] = [turned ? geom.ph : geom.pw, turned ? geom.pw : geom.ph]
    const whole = { x: 0, y: 0, width: width * unit, height: height * unit }
    add(pageIndex, picture, firstFrame(picture, partInView(pageIndex, whole.width) ?? whole))
  }

  /** The picked one's image; one of the file may still be on its way. */
  const imageOf = async (item: PictureItem): Promise<PictureSource | null> =>
    item.source.kind === 'pending' ? item.source.drawing : images.load(item.source.annot)
  const failed = () => services.showToast({ message: t('pdfPictureFailed'), tone: 'error' })

  const applyCrop = async (item: PictureItem, part: PictureCrop) => {
    setCrop(null)
    const { left, top, right, bottom } = part
    if (left === 0 && top === 0 && right === 1 && bottom === 1) return
    try {
      const source = await imageOf(item)
      if (!source) throw new Error('no image')
      const { image, format } = await cutPicture(source, part)
      const geom = ctxRef.current.pageGeom(item.pageIndex)
      const place = placeOf(cropFrame(frameOf(item.place, geom), part), geom)
      const result = run(replacePictureOp(item, { image, format }, place))
      const id = result?.records[0]?.created?.[0]
      if (id) setPicked({ pageIndex: item.pageIndex, key: `p:${id}-0` })
    } catch {
      failed()
    }
  }
  const copy = async (item: PictureItem) => {
    try {
      const source = await imageOf(item)
      if (!source) throw new Error('no image')
      const { w, h, deg } = frameOf(item.place, ctxRef.current.pageGeom(item.pageIndex))
      pictureClipboard.set({ ...(await asDrawing(source)), w, h, deg })
      services.showToast({ message: t('pdfInkLassoCopied'), tone: 'info' })
    } catch {
      failed()
    }
  }

  const menuFor = (item: PictureItem): readonly MarkMenuItem[] => {
    const size = iconPx('m')
    if (crop)
      return [
        {
          id: 'cancel',
          label: t('cancel'),
          icon: <IconClose size={size} />,
          onPress: () => setCrop(null),
        },
        {
          id: 'done',
          label: t('pdfFormDone'),
          icon: <IconCheck size={size} />,
          onPress: () => void applyCrop(item, crop),
        },
      ]
    return [
      {
        id: 'crop',
        label: t('pdfPictureCrop'),
        icon: <IconPictureCrop size={size} />,
        onPress: () => setCrop(WHOLE_PICTURE),
      },
      {
        id: 'copy',
        label: t('pdfInkLassoCopy'),
        icon: <IconLassoCopy size={size} />,
        onPress: () => void copy(item),
      },
      {
        id: 'delete',
        label: t('pdfInkLassoDelete'),
        icon: <IconLassoDelete size={size} />,
        onPress: () => {
          if (run(deletePictureOp(item))) letGo()
        },
      },
    ]
  }
  const pasteMenu = (page: PdfFeaturePage) => {
    if (!clip || spot?.pageIndex !== page.pageIndex) return null
    const [x, y] = spot.at
    const [left, top] = [x * page.scale, y * page.scale]
    return (
      <MarkMenu
        label={t('pdfPictureTool')}
        page={page}
        anchor={{ left, top, right: left, bottom: top }}
        testId="pdf-picture-menu"
        items={[
          {
            id: 'paste',
            label: t('pdfInkLassoPaste'),
            icon: <IconLassoPaste size={iconPx('m')} />,
            onPress: () => add(page.pageIndex, clip, { ...clip, cx: x, cy: y }),
          },
        ]}
      />
    )
  }

  return {
    hiddenAnnotIds,
    blocksTextSelection: on || undefined,
    onToolPress: (active) => {
      if (active) void takeOne()
    },
    renderPageOverlay: (page: PdfFeaturePage) => {
      const { pageIndex } = page
      const items = page.rendered ? itemsOn(pageIndex) : []
      const mine = current?.pageIndex === pageIndex ? current : null
      return (
        <>
          <PictureViews page={page} items={items} sourceOf={sourceOf} />
          {on && page.rendered && !edits.deleted.has(pageIndex) && (
            <>
              <PictureLayer
                page={page}
                t={t}
                items={items}
                picked={mine}
                crop={mine && crop}
                router={ctx.ink.router}
                onPick={pick}
                onHold={(at) => {
                  setPicked(null)
                  setCrop(null)
                  setSpot(clip ? { pageIndex, at } : null)
                }}
                onPlace={(item, frame) => run(placePictureOp(item, placeOf(frame, page.geom)))}
                onCrop={setCrop}
                renderMenu={(anchor) =>
                  mine && (
                    <MarkMenu
                      label={t('pdfPictureTool')}
                      page={page}
                      anchor={anchor}
                      items={menuFor(mine)}
                      testId="pdf-picture-menu"
                    />
                  )
                }
              />
              {pasteMenu(page)}
            </>
          )}
        </>
      )
    },
  }
}

export const pictureModule: InkToolModule = {
  id: 'picture',
  tool: 'picture',
  useTool: usePicture,
}
