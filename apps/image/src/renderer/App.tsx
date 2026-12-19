/** The image tab: opens the file, holds the tool in hand, and saves. */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
} from 'react'
import { aiVisible, printLayoutText, useAppChoice, useSplitPaneFocusPing } from '@genoffice/ui'
import { createDefaultOptions } from '@genoffice/print-layout/plan'
import type { ImageCommand, SaveFormat } from '@genoffice/image-engine'
import { saveFormatOfPath } from '../shared/formats'
import type { ImageMenuCommand, LoadResult, Neighbors, SaveMode } from '../shared/ipc'
import type { ImagePrintJob } from '../shared/print-api'
import { AiDock, useAiDock } from './ai/AiDock'
import type { ImageAiHost } from './ai/host'
import { NotePanel } from './components/NotePanel'
import { PrintDialog } from './components/PrintDialog'
import { Ribbon, TOOL_LABEL, type Tool } from './components/Ribbon'
import { DEFAULT_QUALITY, SaveDialog, type SaveChoice } from './components/SaveDialog'
import { Stage, type StageMode } from './components/Stage'
import { StatusBar } from './components/StatusBar'
import {
  AdjustPanel,
  CropPanel,
  CutoutPanel,
  InfoPanel,
  MosaicPanel,
  ratioOf,
  ResizePanel,
  TurnPanel,
  type EditActions,
  type RatioChoice,
} from './components/ToolPanel'
import { noteOfLayer, type Box, type Note, type Point } from './draw/annotation'
import { fitRatio, wholePixels } from './draw/crop'
import { packed } from './draw/pack'
import { firstStyle, styleOf, withStyle, type NoteStyle } from './draw/note-style'
import { fitViewport, settle, zoomAt, type Size, type Viewport } from './draw/viewport'
import { EngineCallError, EngineClient } from './engine/client'
import { ImageDocument, loadedImage, LoadError } from './engine/image-document'
import { useI18n, type StringKey } from './i18n/locale'
import { useNotes } from './use-notes'

const RECOVERY_INTERVAL_MS = 20_000
const TOAST_MS = 4_000
const ZOOM_STEP = 1.15
/** A4 at 600 dots per inch: no printer shows more, and a poster of several sheets stays sharp. */
const PRINT_SIDE = 7000
const PRINT_QUALITY = 0.95

const FAILURE_KEYS = {
  unsupported_format: 'failUnsupported',
  damaged: 'failDamaged',
  out_of_memory: 'failTooLarge',
} as const satisfies Record<string, StringKey>

function failureKey(err: unknown): StringKey {
  const code = err instanceof EngineCallError ? err.code : ''
  return code in FAILURE_KEYS ? FAILURE_KEYS[code as keyof typeof FAILURE_KEYS] : 'failEdit'
}

/** Runs whichever `run` the last render made: listeners set up once stay current. */
function useLatest<A extends unknown[], R>(run: (...args: A) => R): (...args: A) => R {
  const latest = useRef(run)
  latest.current = run
  return useCallback((...args: A) => latest.current(...args), [])
}

export default function App(): ReactElement {
  const { lang, t } = useI18n()
  const engine = useMemo(() => EngineClient.start(), [])
  const doc = useMemo(() => new ImageDocument(engine), [engine])
  const view = useSyncExternalStore(doc.subscribe, doc.getView)
  const notes = useNotes(doc)
  const selectedNote = useRef(notes.selected)
  selectedNote.current = notes.selected

  const [openError, setOpenError] = useState<string | null>(null)
  const [notice, setNotice] = useState<StringKey | null>(null)
  const [toast, setToast] = useState<{ text: string; detail?: string } | null>(null)
  const [printing, setPrinting] = useState<{ job: ImagePrintJob; destination?: string } | null>(
    null,
  )
  const [saving, setSaving] = useState(false)
  const [neighbors, setNeighbors] = useState<Neighbors | null>(null)
  const [tool, setTool] = useState<Tool | null>(null)
  /** null: the whole picture fits the window, whatever its size */
  const [zoom, setZoom] = useState<Viewport | null>(null)
  const [stageSize, setStageSize] = useState<Size>({ width: 0, height: 0 })
  const [crop, setCrop] = useState<Box>({ x: 0, y: 0, width: 1, height: 1 })
  const [ratio, setRatio] = useState<RatioChoice>('free')
  const [style, setStyle] = useState<NoteStyle | null>(null)
  const [blockSize, setBlockSize] = useState(16)
  /** counts thrown-away trials, so that their panel starts over */
  const [trialRound, setTrialRound] = useState(0)
  const trial = useRef<ImageCommand[]>([])
  const askedSave = useRef<((choice: SaveChoice | null) => void) | null>(null)
  const [saveDialog, setSaveDialog] = useState<SaveFormat | null>(null)
  useSplitPaneFocusPing()
  const aiOn = aiVisible(useAppChoice(window.aiOfficeEditorChoice))
  const aiDock = useAiDock()

  const fail = (err: unknown) => {
    console.error('[image]', err)
    const detail = err instanceof EngineCallError ? undefined : String((err as Error).message)
    setToast({ text: t(failureKey(err)), detail })
  }

  const open = async (result: LoadResult): Promise<void> => {
    try {
      await doc.open(loadedImage(result))
    } catch (err) {
      setOpenError(err instanceof LoadError ? err.message : t(failureKey(err)))
      return
    }
    const { info, source } = doc.getView()!
    setOpenError(null)
    setNotice(
      result.ok && result.image.restored
        ? 'noticeRestored'
        : source.animated
          ? 'noticeMoving'
          : source.deep
            ? 'noticeDeep'
            : null,
    )
    trial.current = []
    setTool(null)
    setZoom(null)
    setStyle(firstStyle(info))
    setBlockSize(Math.max(8, Math.round(Math.max(info.width, info.height) / 60)))
    notes.select(null)
    setNeighbors(await window.imageApi.neighbors())
  }

  const dropTrial = () => {
    if (trial.current.length === 0) return false
    trial.current = []
    doc.tryOut([])
    setTrialRound((round) => round + 1)
    return true
  }

  /** Runs a change to the picture; when that gave it another size, it is shown whole again. */
  const change = async (run: () => Promise<void>): Promise<void> => {
    const { width, height } = doc.getView()!.info
    notes.select(null)
    await run()
    const { info } = doc.getView()!
    if (info.width === width && info.height === height) return
    setZoom(null)
    setRatio('free')
    setCrop({ x: 0, y: 0, width: info.width, height: info.height })
  }

  const apply = async (...commands: ImageCommand[]): Promise<void> => {
    trial.current = []
    await change(() => doc.apply(commands[0].op, commands)).catch(fail)
  }

  /** What was tried out with a slider is kept when the user goes on to something else. */
  const settleEdits = async (): Promise<void> => {
    if (trial.current.length > 0) await apply(...trial.current)
    if (notes.live) await notes.keep(notes.live)
  }

  const pickTool = async (next: Tool | null): Promise<void> => {
    await settleEdits()
    const { width, height } = doc.getView()!.info
    if (next === 'crop') {
      setRatio('free')
      setCrop({ x: 0, y: 0, width, height })
    }
    if (next) notes.select(null)
    setTool(next)
  }

  const edit: EditActions = {
    tryOut: (commands) => {
      trial.current = commands
      doc.tryOut(commands)
    },
    applyTrial: () => void apply(...trial.current),
    apply: (...commands) => void apply(...commands),
    close: () => void pickTool(null),
  }

  const undo = async (by: 'undo' | 'redo'): Promise<void> => {
    if (!dropTrial()) await change(() => doc[by]()).catch(fail)
  }

  const askHowToSave = (format: SaveFormat): Promise<SaveChoice | null> =>
    new Promise((resolve) => {
      askedSave.current = resolve
      setSaveDialog(format)
    })

  const save = async (mode: SaveMode): Promise<boolean> => {
    if (saving || !doc.getView()) return false
    setSaving(true)
    try {
      await settleEdits()
      const { filePath, source, dirty, info } = doc.getView()!
      const own = filePath ? saveFormatOfPath(filePath) : null
      const inPlace = mode === 'save' && own !== null && !source.animated
      if (inPlace && !dirty) return true

      const choice: SaveChoice | null = inPlace
        ? { format: own, quality: DEFAULT_QUALITY, keepMetadata: true }
        : await askHowToSave(own ?? 'png')
      if (!choice) return false
      if (choice.format === 'jpeg' && !(await doc.isOpaque())) {
        if (!(await window.imageApi.confirmFlatten())) return false
      }
      const target = await window.imageApi.saveTarget({
        mode: inPlace ? 'save' : 'save-as',
        format: choice.format,
        keepOriginal: source.animated,
      })
      if (!target.ok) {
        if (!target.canceled) setToast({ text: t('failSave'), detail: target.error })
        return false
      }
      const bytes = await doc.encode(target.format, choice.quality, choice.keepMetadata)
      const saved = await window.imageApi.save(target.token, bytes)
      if (!saved.ok) {
        if (!saved.canceled) setToast({ text: t('failSave'), detail: saved.error })
        return false
      }
      doc.markSaved(saved.filePath, saved.sizeBytes, info.head)
      setNeighbors(await window.imageApi.neighbors())
      return true
    } catch (err) {
      console.error('[image]', err)
      setToast({ text: t('failSave'), detail: (err as Error).message })
      return false
    } finally {
      setSaving(false)
    }
  }

  const step = async (by: -1 | 1): Promise<void> => {
    if (saving) return
    await settleEdits()
    const result = await window.imageApi.step(by)
    if (result) await open(result)
  }

  const copy = async (): Promise<void> => {
    await settleEdits()
    const copied = await window.imageApi.copyImage(await doc.toPng()).catch(() => false)
    setToast({ text: t(copied ? 'copied' : 'failCopy') })
  }

  const latestSettle = useLatest(settleEdits)
  const latestChange = useLatest(change)
  const aiHost = useMemo(
    (): ImageAiHost => ({
      view: doc.getView,
      selected: () => selectedNote.current,
      settle: latestSettle,
      edit: (commands, drawn) => latestChange(() => doc.apply('ai', commands, drawn)),
      takeBack: async (steps, { source, head }) => {
        await latestSettle()
        const view = doc.getView()
        if (view?.source !== source || view.info.head !== head) return false
        for (let i = 0; i < steps; i++) await latestChange(() => doc.undo())
        return true
      },
      shrunk: (width, height) => doc.shrunk(width, height),
      preview: (commands, maxSide) => doc.preview(commands, maxSide),
    }),
    [doc, latestSettle, latestChange],
  )

  const printJob = async (): Promise<ImagePrintJob> => {
    await settleEdits()
    const { info, filePath } = doc.getView()!
    const { width, height } = info
    const shrink = Math.min(1, PRINT_SIDE / Math.max(width, height))
    const bitmap = await doc.shrunk(Math.round(width * shrink), Math.round(height * shrink))
    const title = filePath?.split(/[\\/]/).at(-1) ?? t('appName')
    return { title, width, height, ...(await packed(bitmap, PRINT_QUALITY)) }
  }

  const askPrint = async (destination?: string): Promise<void> => {
    if (printing || saving) return
    await printJob().then((job) => setPrinting({ job, destination }), fail)
  }

  const printNow = async (printer: string): Promise<void> => {
    setToast({ text: printLayoutText(lang, 'quickPrintSending', { printer }) })
    try {
      const done = await window.imageApi.print.layout.print({
        options: createDefaultOptions(),
        editor: await printJob(),
        job: { deviceName: '', copies: 1, collate: true, duplex: 'simplex' },
      })
      if (done.ok) setToast({ text: printLayoutText(lang, 'quickPrintSent', { printer }) })
      else if (!('aborted' in done)) setToast({ text: t('failPrint', { error: done.error }) })
    } catch (err) {
      fail(err)
    }
  }

  const shownSize = view?.shown ?? { width: 1, height: 1 }
  const viewport = useMemo(
    () => (zoom ? settle(zoom, shownSize, stageSize) : fitViewport(shownSize, stageSize)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [zoom, shownSize.width, shownSize.height, stageSize],
  )
  const middle: Point = { x: stageSize.width / 2, y: stageSize.height / 2 }
  const zoomTo = (scale: number, at: Point = middle) =>
    setZoom(zoomAt(viewport, scale, at, shownSize, stageSize))
  const zoomBy = (direction: 1 | -1, at?: Point) =>
    zoomTo(viewport.scale * ZOOM_STEP ** direction, at)

  const runMenu = (command: ImageMenuCommand): void => {
    if (!view) return
    if (command === 'undo' || command === 'redo') void undo(command)
    else if (command === 'copy') void copy()
    else if (command === 'print') void askPrint()
    else if (command === 'zoom-fit') setZoom(null)
    else zoomBy(command === 'zoom-in' ? 1 : -1)
  }

  const escape = (): void => {
    if (dropTrial()) return
    if (notes.selected !== null) notes.select(null)
    else void pickTool(null)
  }

  const onKeyDown = (e: KeyboardEvent): void => {
    if (!view || saveDialog || printing || e.defaultPrevented) return
    if (e.target instanceof Element && e.target.closest('.ai-dock')) return
    const field = e.target instanceof HTMLElement && e.target.closest('input, textarea')
    if (e.ctrlKey || e.metaKey) {
      const command = (
        {
          z: e.shiftKey ? 'redo' : 'undo',
          y: 'redo',
          c: 'copy',
          '=': 'zoom-in',
          '+': 'zoom-in',
          '-': 'zoom-out',
          '0': 'zoom-fit',
        } as Record<string, ImageMenuCommand | undefined>
      )[e.key.toLowerCase()]
      const typing = field && (field as HTMLInputElement).type !== 'range'
      if (!command || typing) return
      e.preventDefault()
      runMenu(command)
      return
    }
    if (e.altKey || field) return
    if (e.key === 'Escape') escape()
    else if (e.key === 'Enter' && tool === 'crop') void cropNow()
    else if ((e.key === 'Delete' || e.key === 'Backspace') && notes.selected !== null) {
      void notes.remove(notes.selected).catch(fail)
    } else if (e.key === 'PageUp' || (e.key === 'ArrowLeft' && !tool)) void step(-1)
    else if (e.key === 'PageDown' || (e.key === 'ArrowRight' && !tool)) void step(1)
    else return
    e.preventDefault()
  }

  const cropNow = async (): Promise<void> => {
    const { width, height } = doc.getView()!.info
    const frame = wholePixels(crop, { width, height })
    setTool(null)
    if (frame.width !== width || frame.height !== height) await apply({ op: 'crop', ...frame })
  }

  const writeCopy = async (): Promise<void> => {
    const png = await doc.recoveryCopy()
    if (png) await window.imageApi.writeRecoveryCopy(png)
  }

  const latestOpen = useLatest(open)
  const latestSave = useLatest(save)
  const latestMenu = useLatest(runMenu)
  const latestKey = useLatest(onKeyDown)
  useEffect(() => {
    const api = window.imageApi
    void api.load().then(latestOpen)
    const copyTimer = window.setInterval(() => void writeCopy(), RECOVERY_INTERVAL_MS)
    window.addEventListener('keydown', latestKey)
    const stops = [
      api.onSaveRequest((mode) => void latestSave(mode).then(api.sendSaveRequestAck)),
      api.onMenuCommand(latestMenu),
      api.onFileRenamed((path) => doc.setFilePath(path)),
      api.onRecoveryCopyNow(() => void writeCopy().finally(api.sendRecoveryCopyNowDone)),
    ]
    return () => {
      window.clearInterval(copyTimer)
      window.removeEventListener('keydown', latestKey)
      stops.forEach((stop) => stop())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const dirty = view?.dirty ?? false
  useEffect(() => window.imageApi.setDirty(dirty), [dirty])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), TOAST_MS)
    return () => window.clearTimeout(timer)
  }, [toast])

  if (openError) {
    return (
      <div className="im-empty" role="alert">
        <h1>{t('failOpen')}</h1>
        <p>{openError}</p>
      </div>
    )
  }
  if (!view || !style) return <div className="im-empty">{t('loading')}</div>

  const { info } = view
  const ready = !view.busy && !saving
  const editable = view.moving === null
  const noteLayer = info.layers.find((layer) => layer.id === notes.selected)
  const note = notes.live?.note ?? (noteLayer ? noteOfLayer(noteLayer) : null)
  const noteKind: Note['kind'] | null =
    note?.kind ?? (tool === 'text' || tool === 'arrow' || tool === 'box' ? tool : null)

  const restyle = (next: NoteStyle, done: boolean): void => {
    setStyle(next)
    if (!note) return
    const live = {
      note: withStyle(note, next),
      layer: notes.live ? notes.live.layer : noteLayer!.id,
      typing: notes.live?.typing ?? false,
    }
    if (done && !live.typing) void notes.keep(live).catch(fail)
    else notes.show(live)
  }

  const editFirstFrame = (): void => {
    doc.editFirstFrame()
    setNotice(null)
  }

  const newNote = (kind: 'text' | 'arrow' | 'box', at: Point): Note => {
    const blank: Note =
      kind === 'text'
        ? { kind, at, text: '', size: 0, color: '', bold: false, plate: null }
        : { kind, from: at, to: at, color: '', width: 0 }
    return withStyle(blank, style)
  }

  const stageMode: StageMode =
    tool === 'crop'
      ? { kind: 'crop', frame: crop, ratio: ratioOf(ratio, info) }
      : tool === 'mosaic' || tool === 'text' || tool === 'arrow' || tool === 'box'
        ? { kind: tool }
        : { kind: 'look' }

  const trialKey = `${info.head}:${trialRound}`
  const panel = noteKind ? (
    <NotePanel
      kind={noteKind}
      hint={t(note ? 'noteHint' : noteKind === 'text' ? 'textHint' : 'lineHint')}
      style={note ? styleOf(note, style) : style}
      longestSide={Math.max(info.width, info.height)}
      onChange={(next) => restyle(next, false)}
      onDone={(next) => restyle(next, true)}
      onDelete={noteLayer && (() => void notes.remove(noteLayer.id).catch(fail))}
    />
  ) : tool === 'crop' ? (
    <CropPanel
      frame={wholePixels(crop, info)}
      ratio={ratio}
      onRatio={(next) => {
        setRatio(next)
        setCrop(
          fitRatio({ x: 0, y: 0, width: info.width, height: info.height }, ratioOf(next, info)),
        )
      }}
      onApply={() => void cropNow()}
      onCancel={() => setTool(null)}
    />
  ) : tool === 'mosaic' ? (
    <MosaicPanel blockSize={blockSize} onBlockSize={setBlockSize} />
  ) : tool === 'info' ? (
    <InfoPanel view={view} />
  ) : tool === 'turn' ? (
    <TurnPanel key={trialKey} edit={edit} />
  ) : tool === 'resize' ? (
    <ResizePanel key={trialKey} view={view} edit={edit} />
  ) : tool === 'adjust' ? (
    <AdjustPanel key={trialKey} edit={edit} />
  ) : tool === 'cutout' ? (
    <CutoutPanel key={trialKey} edit={edit} />
  ) : null

  return (
    <div className="im-app">
      <Ribbon
        ai={aiOn ? aiDock : null}
        tool={tool}
        ready={ready}
        editable={editable}
        canUndo={ready && info.position > 0}
        canRedo={ready && info.position < info.history.length}
        status={t(
          saving && !saveDialog ? 'statusSaving' : view.dirty ? 'statusUnsaved' : 'statusSaved',
        )}
        onTool={(next) => void pickTool(next)}
        onSave={() => void save('save')}
        onSaveAs={() => void save('save-as')}
        onUndo={() => void undo('undo')}
        onRedo={() => void undo('redo')}
        onCopy={() => void copy()}
        onAskPrint={(destination) => void askPrint(destination)}
        onPrintNow={printNow}
        onNotice={(text) => setToast({ text })}
      />
      {notice && (
        <div className="im-notice" role="status">
          <span>{t(notice)}</span>
          {!editable && (
            <button type="button" className="im-btn" onClick={editFirstFrame}>
              {t('editFirstFrame')}
            </button>
          )}
          <button type="button" className="im-btn" onClick={() => setNotice(null)}>
            {t('close')}
          </button>
        </div>
      )}
      <div className="im-main">
        {aiOn && <AiDock dock={aiDock} host={aiHost} filePath={view.filePath} />}
        <div className="im-body">
          <Stage
            view={view}
            viewport={viewport}
            size={stageSize}
            mode={stageMode}
            waiting={view.busy || saving}
            live={notes.live}
            selected={notes.selected}
            newNote={newNote}
            onSize={setStageSize}
            onPan={setZoom}
            onWheelZoom={zoomBy}
            onCropFrame={setCrop}
            onMosaic={(region) => void apply({ op: 'mosaic', blockSize, region })}
            onSelect={notes.select}
            onLive={notes.show}
            onKeep={(live) => void notes.keep(live).catch(fail)}
          />
          {panel && (
            <aside className="im-panel" aria-label={t(TOOL_LABEL[noteKind ?? tool!])}>
              <h2>{t(TOOL_LABEL[noteKind ?? tool!])}</h2>
              {panel}
            </aside>
          )}
          {(view.busy || saving) && (
            <div className="im-busy" role="status" aria-label={t('working')} />
          )}
        </div>
      </div>
      <StatusBar
        size={view.shown}
        scale={viewport.scale}
        neighbors={neighbors}
        onStep={(by) => void step(by)}
        onZoom={zoomBy}
        onActualSize={() => zoomTo(1)}
        onFit={() => setZoom(null)}
      />
      {saveDialog && (
        <SaveDialog
          initialFormat={saveDialog}
          onAnswer={(choice) => {
            setSaveDialog(null)
            askedSave.current?.(choice)
            askedSave.current = null
          }}
        />
      )}
      {printing && (
        <PrintDialog
          {...printing}
          onClose={() => setPrinting(null)}
          onMessage={(text) => setToast({ text })}
        />
      )}
      {toast && (
        <div className="im-toast" role="status">
          {toast.text}
          {toast.detail && <small>{toast.detail}</small>}
        </div>
      )}
    </div>
  )
}
