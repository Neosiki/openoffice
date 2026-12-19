/** Covering the faces in many photos: the list, the photo in view, and saving all of them anew. */
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactElement,
} from 'react'
import { useModalKeys } from '@genoffice/ui'
import { IconButton, PanelActions } from '../components/controls'
import { Stage } from '../components/Stage'
import { EngineClient } from '../engine/client'
import type { ImageView } from '../engine/image-document'
import { useI18n } from '../i18n/locale'
import { useViewport } from '../use-viewport'
import { CoverChoice, FaceSummary } from './FaceControls'
import { toggled, withMark, type Cover, type FaceMark } from './face-marks'
import { PhotoBatch, type Photo, type SaveOutcome } from './photo-batch'

/** the same list every time, or the stage would paint again for nothing */
const NO_STROKES: readonly never[] = []

const STILL = { layers: [], history: [], position: 0, head: 0 }

export function FaceBatch({
  cover,
  onCover,
  onClose,
}: {
  cover: Cover
  onCover(cover: Cover): void
  onClose(): void
}): ReactElement {
  const { t } = useI18n()
  const api = window.imageApi.photos
  const engine = useMemo(() => EngineClient.start(), [])
  const batch = useMemo(() => new PhotoBatch(engine, api), [engine, api])
  const photos = useSyncExternalStore(batch.subscribe, batch.getPhotos)
  const [selectedId, select] = useState<string | null>(null)
  const [keepMetadata, setKeepMetadata] = useState(false)
  const [question, setQuestion] = useState<'leave' | 'unseen' | null>(null)
  const [saving, setSaving] = useState<{ done: number; total: number } | null>(null)
  const [outcome, setOutcome] = useState<SaveOutcome | null>(null)
  const cancelled = useRef(false)

  useEffect(
    () => () => {
      cancelled.current = true
      batch.stop()
      engine.stop()
    },
    [batch, engine],
  )

  useEffect(() => {
    void api.current().then((file) => file && batch.add([file]))
  }, [api, batch])

  const selected = photos.find((photo) => photo.id === selectedId) ?? photos[0] ?? null
  const view = usePhotoView(selected)
  useEffect(() => {
    if (view && selected?.state === 'ready' && !selected.seen) batch.markSeen(selected.id)
  }, [batch, view, selected])

  const ready = photos.filter((photo) => photo.state === 'ready')
  const left = photos.filter((photo) => photo.state === 'waiting' || photo.state === 'finding')
  const unseen = ready.filter((photo) => !photo.seen).length

  const add = async (from: 'files' | 'folder') => {
    setOutcome(null)
    batch.add(await api.pick(from))
  }
  const setMarks = (marks: FaceMark[]) => {
    setOutcome(null)
    if (selected) batch.setMarks(selected.id, marks)
  }
  const leave = () => {
    if (saving || (ready.length > 0 && !outcome)) setQuestion('leave')
    else onClose()
  }
  const save = async () => {
    setQuestion(null)
    if (!(await api.startSaving())) return
    setOutcome(null)
    const result = await batch.save(cover, keepMetadata, (done, total) => {
      if (!cancelled.current) setSaving({ done, total })
      return !cancelled.current
    })
    if (cancelled.current) return
    setSaving(null)
    setOutcome(result)
  }

  const modal = useModalKeys(() => (question ? setQuestion(null) : leave()), { restoreFocus: true })
  const onListKey = (e: KeyboardEvent) => {
    const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    const next = by && selected ? photos[photos.indexOf(selected) + by] : undefined
    if (!next) return
    e.preventDefault()
    select(next.id)
    document.getElementById(`photo-${next.id}`)?.focus()
  }

  return (
    <section
      {...modal}
      className="im-batch"
      role="dialog"
      aria-modal="true"
      aria-label={t('batchTitle')}
      tabIndex={-1}
    >
      <header className="im-batch-head">
        <h1>{t('batchTitle')}</h1>
        <button
          type="button"
          className="im-btn"
          disabled={!!saving}
          onClick={() => void add('files')}
        >
          {t('batchAddFiles')}
        </button>
        <button
          type="button"
          className="im-btn"
          disabled={!!saving}
          onClick={() => void add('folder')}
        >
          {t('batchAddFolder')}
        </button>
        <span className="im-hint" role="status">
          {left.length > 0 &&
            t('batchFinding', { done: photos.length - left.length, total: photos.length })}
        </span>
        <IconButton icon="close" label={t('close')} onClick={leave} />
      </header>
      <div className="im-main">
        <ul className="im-photos" aria-label={t('batchPhotos')} onKeyDown={onListKey}>
          {photos.map((photo) => (
            <PhotoRow
              key={photo.id}
              photo={photo}
              active={photo === selected}
              onSelect={() => select(photo.id)}
            />
          ))}
        </ul>
        {selected ? (
          <PhotoStage
            key={selected.id}
            photo={selected}
            view={view}
            cover={cover}
            onMarks={setMarks}
          />
        ) : (
          <div className="im-empty im-body">
            <h1>{t('batchEmpty')}</h1>
            <p>{t('facesLocal')}</p>
          </div>
        )}
        <aside className="im-panel" aria-label={t('toolFaces')}>
          <CoverChoice cover={cover} onCover={(next) => (setOutcome(null), onCover(next))} />
          {selected?.state === 'ready' && <FaceSummary marks={selected.marks} onMarks={setMarks} />}
          {selected && (
            <div className="im-row">
              <button
                type="button"
                className="im-btn"
                disabled={!!saving}
                onClick={() => batch.remove(selected.id)}
              >
                {t('batchRemove')}
              </button>
            </div>
          )}
          <div className="im-batch-save">
            <label className="im-check">
              <input
                type="checkbox"
                checked={!keepMetadata}
                onChange={(e) => {
                  setOutcome(null)
                  setKeepMetadata(!e.target.checked)
                }}
              />
              <span>
                {t('dropMetadata')}
                <small>{t('dropMetadataHint')}</small>
              </span>
            </label>
            <p className="im-hint">{t('batchSaveHint')}</p>
            {outcome && (
              <p role="status">
                {t('batchSaved', { count: outcome.saved })}
                {outcome.failed.length > 0 && (
                  <small className="im-failed">
                    {t('batchSaveFailed', { names: outcome.failed.join(', ') })}
                  </small>
                )}
              </p>
            )}
            <PanelActions>
              {outcome && outcome.saved > 0 && (
                <button type="button" className="im-btn large" onClick={() => api.openSaved()}>
                  {t('batchOpenFolder')}
                </button>
              )}
              <button
                type="button"
                className="im-btn large primary"
                disabled={!!saving || left.length > 0 || ready.length === 0}
                onClick={() => (unseen > 0 ? setQuestion('unseen') : void save())}
              >
                {saving ? t('batchSaving', { ...saving }) : t('batchSave')}
              </button>
            </PanelActions>
          </div>
        </aside>
      </div>
      {question && (
        <div className="im-scrim">
          <div className="im-dialog" role="alertdialog" aria-label={t('batchTitle')}>
            <h2>{t('batchTitle')}</h2>
            <p>{question === 'leave' ? t('batchLeave') : t('batchUnseen', { count: unseen })}</p>
            <PanelActions>
              <button
                type="button"
                className="im-btn large"
                autoFocus
                onClick={() => setQuestion(null)}
              >
                {t('batchGoOn')}
              </button>
              <button
                type="button"
                className="im-btn large primary"
                onClick={question === 'leave' ? onClose : () => void save()}
              >
                {t(question === 'leave' ? 'close' : 'batchSaveAnyway')}
              </button>
            </PanelActions>
          </div>
        </div>
      )}
    </section>
  )
}

function PhotoRow({
  photo,
  active,
  onSelect,
}: {
  photo: Photo
  active: boolean
  onSelect(): void
}): ReactElement {
  const { t } = useI18n()
  const { state, marks, thumb } = photo
  const unsure = marks.some((mark) => !mark.sure)
  const note =
    state === 'waiting'
      ? t('batchWaiting')
      : state === 'finding'
        ? t('facesFinding')
        : state === 'unreadable'
          ? t('batchUnreadable')
          : state === 'moving'
            ? t('batchMoving')
            : marks.length === 0
              ? t('batchNoFaces')
              : t(unsure ? 'batchFacesUnsure' : 'batchFaces', { count: marks.length })
  return (
    <li>
      <button
        type="button"
        id={`photo-${photo.id}`}
        className="im-photo"
        data-state={state}
        aria-current={active}
        onClick={onSelect}
      >
        <Thumb bitmap={thumb} />
        <span className="im-photo-name">{photo.name}</span>
        <small>
          {note}
          {state === 'ready' && !photo.seen && ` · ${t('batchNotSeen')}`}
        </small>
      </button>
    </li>
  )
}

function Thumb({ bitmap }: { bitmap: ImageBitmap | null }): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const element = canvas.current!
    if (!bitmap || bitmap.width === 0) return
    element.width = bitmap.width
    element.height = bitmap.height
    element.getContext('2d')!.drawImage(bitmap, 0, 0)
  }, [bitmap])
  return <canvas ref={canvas} aria-hidden="true" />
}

/** The photo in full, read again each time: a hundred of them would not fit in memory. */
function usePhotoView(photo: Photo | null): ImageView | null {
  const [loaded, setLoaded] = useState<{ id: string; view: ImageView } | null>(null)
  const id = photo && photo.state !== 'unreadable' ? photo.id : null
  useEffect(() => {
    if (!id) return
    let bitmap: ImageBitmap | null = null
    let gone = false
    void window.imageApi.photos
      .read(id)
      .then((file) => file && createImageBitmap(new Blob([file.bytes as Uint8Array<ArrayBuffer>])))
      .then((made) => {
        bitmap = made
        if (!made) return
        if (gone) {
          made.close()
          return
        }
        const { width, height } = made
        const view: ImageView = {
          filePath: null,
          sizeBytes: 0,
          source: { format: null, animated: false, deep: false },
          info: { ...STILL, width, height },
          shown: { bitmap: made, width, height },
          dirty: false,
          busy: false,
          moving: null,
        }
        setLoaded({ id, view })
      })
      .catch((err) => console.error('[image]', err))
    return () => {
      gone = true
      bitmap?.close()
    }
  }, [id])
  return loaded && loaded.id === id ? loaded.view : null
}

function PhotoStage({
  photo,
  view,
  cover,
  onMarks,
}: {
  photo: Photo
  view: ImageView | null
  cover: Cover
  onMarks(marks: FaceMark[]): void
}): ReactElement {
  const { t } = useI18n()
  const { viewport, stageSize, setStageSize, setZoom, zoomBy } = useViewport(
    view?.shown ?? { width: 1, height: 1 },
  )
  if (!view) {
    return (
      <div className="im-empty im-body">
        {t(photo.state === 'unreadable' ? 'batchUnreadable' : 'loading')}
      </div>
    )
  }
  const { marks } = photo
  return (
    <div className="im-body">
      <Stage
        view={view}
        viewport={viewport}
        size={stageSize}
        mode={
          photo.state === 'ready'
            ? { kind: 'faces', marks, cover, onToggle: (id) => onMarks(toggled(marks, id)) }
            : { kind: 'look' }
        }
        waiting={false}
        live={null}
        strokes={NO_STROKES}
        selected={null}
        newNote={() => {
          throw new Error('no notes here')
        }}
        onSize={setStageSize}
        onPan={setZoom}
        onWheelZoom={zoomBy}
        onCropFrame={() => {}}
        onRegion={(region) => onMarks(withMark(marks, region, view.info))}
        onStroke={() => {}}
        onSelect={() => {}}
        onLive={() => {}}
        onKeep={() => {}}
      />
    </div>
  )
}
