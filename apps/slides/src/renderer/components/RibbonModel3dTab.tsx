/** 3D Model tab of the slides ribbon: PowerPoint's controls for a model, in its order. */
import { useState, type MouseEvent } from 'react'
import { wholeTurn } from '@genoffice/pptx-engine/model3d-view'
import type { Model3dRibbon } from '../use-model3d'
import { MODEL3D_VIEWS, MODEL3D_VIEW_NAMES, viewNamed } from '../model3d/views'
import { Icon3d } from './icons'
import { Model3dIcon } from './model3d-icons'
import { PictureIcon } from './picture-icons'
import { PictureSizeFields } from './RibbonPictureMenus'
import { BIG, GalleryStrip, Group, folding, type RibbonTabCtx } from './ribbon-shared'

const DEGREE = 60000
/** how many views the ribbon itself shows */
const STRIP = 6

const AXES = [
  ['ax', 'X'],
  ['ay', 'Y'],
  ['az', 'Z'],
] as const

const press = (e: MouseEvent) => e.preventDefault()

/** An angle in degrees, sent once it is typed; any turn is a turn. */
function AngleInput({
  value,
  label,
  onCommit,
}: {
  value: number
  label: string
  onCommit: (angle: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft === null) return
    const typed = parseFloat(draft.normalize('NFKC').replace(',', '.'))
    setDraft(null)
    if (Number.isFinite(typed) && wholeTurn(typed * DEGREE) !== wholeTurn(value)) {
      onCommit(wholeTurn(typed * DEGREE))
    }
  }
  return (
    <input
      type="number"
      step={5}
      aria-label={label}
      value={draft ?? String(Math.round((wholeTurn(value) / DEGREE) * 10) / 10)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
        else if (e.key === 'Escape') setDraft(null)
      }}
    />
  )
}

export function RibbonModel3dTab({
  rb,
  model,
  onAltText,
}: {
  rb: RibbonTabCtx
  model: Model3dRibbon | null
  onAltText: (sourceId: string) => void
}) {
  const { t, setInsertDrop, setCollapseOpen } = rb
  if (!model) return null
  const current = viewNamed(model.rot)
  const show = (name: (typeof MODEL3D_VIEW_NAMES)[number]) => {
    setInsertDrop(null)
    setCollapseOpen(null)
    model.turnTo(MODEL3D_VIEWS[name])
  }
  const resetButton = (size: boolean) => (
    <button
      className="rb-small"
      data-model3d={size ? 'reset-size' : 'reset'}
      onMouseDown={press}
      onClick={() => model.reset(size)}
    >
      <Model3dIcon name={size ? 'resetSize' : 'reset'} size={18} />
      <span>{t(size ? 'ribbonModel3dResetSize' : 'ribbonModel3dReset')}</span>
    </button>
  )
  return (
    <>
      <Group label={t('ribbonReset')}>
        <div className="rb-col">
          {resetButton(false)}
          {resetButton(true)}
        </div>
      </Group>
      <div className="ribbon-sep" />
      <GalleryStrip
        rb={rb}
        groupId="m3dViews"
        label={t('ribbonModel3dViews')}
        moreLabel={t('ribbonModel3dViews')}
        dropKey="model3dViews"
        icon={<Icon3d size={BIG} />}
        disabled={false}
        items={MODEL3D_VIEW_NAMES}
        current={current}
        shown={STRIP}
        card={(name) => (
          <button
            key={name}
            className={`rb-table-style m3d-card${name === current ? ' active' : ''}`}
            data-model3d-view={name}
            data-tip={t(name)}
            aria-label={t(name)}
            aria-pressed={name === current}
            onMouseDown={press}
            onClick={() => show(name)}
          >
            <Model3dIcon name={name} size={BIG} />
          </button>
        )}
        all={
          <div className="rb-menu m3d-views" role="menu">
            {MODEL3D_VIEW_NAMES.map((name) => (
              <button
                key={name}
                role="menuitemradio"
                aria-checked={name === current}
                className={name === current ? 'active' : ''}
                data-model3d-view-row={name}
                onMouseDown={press}
                onClick={() => show(name)}
              >
                <Model3dIcon name={name} size={BIG} />
                <span>{t(name)}</span>
              </button>
            ))}
          </div>
        }
      />
      <div className="ribbon-sep" />
      <Group
        label={t('ribbonFx3dRotation')}
        groupId="m3dRotation"
        collapse={folding(rb, 'm3dRotation', <Model3dIcon name="reset" size={BIG} />, true)}
      >
        <div className="rb-anim-timing">
          {AXES.map(([axis, letter]) => (
            <label key={axis}>
              {letter}
              <AngleInput
                key={`${model.sourceId}-${axis}`}
                value={model.rot[axis]}
                label={`${t('ribbonFx3dRotation')} ${letter}`}
                onCommit={(angle) => model.turnTo({ ...model.rot, [axis]: angle })}
              />
              °
            </label>
          ))}
        </div>
      </Group>
      <div className="ribbon-sep" />
      <Group label={t('ribbonPicAccessibility')}>
        <button className="rb-big" onClick={() => onAltText(model.sourceId)}>
          <span className="rb-big-icon">
            <PictureIcon name="altText" size={BIG} />
          </span>
          <span>{t('ribbonPicAltText')}</span>
        </button>
      </Group>
      <div className="ribbon-sep" />
      <Group label={t('ribbonGroupSize')}>
        <button
          className={`rb-big${model.panning ? ' active' : ''}`}
          aria-pressed={model.panning}
          data-model3d="pan-zoom"
          data-tip={t('ribbonModel3dPanZoomTip')}
          onMouseDown={press}
          onClick={model.togglePan}
        >
          <span className="rb-big-icon">
            <Model3dIcon name="panZoom" size={BIG} />
          </span>
          <span>{t('ribbonModel3dPanZoom')}</span>
        </button>
        <PictureSizeFields
          box={model.box}
          scale={model.scale}
          disabled={false}
          aspectLocked
          onCommit={model.setSize}
        />
      </Group>
    </>
  )
}
