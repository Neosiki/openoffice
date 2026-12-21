// The handwriting state of one document's edit frame: the pen slots and the pen menu, read from
// and written to the device (prefs.ts, penInput.ts), plus the one pen/finger router every page
// layer shares. The frame calls this once and hands `state` to every feature as `ctx.ink`.
import { useMemo, useState } from 'react'
import {
  createPenInputRouter,
  loadFingerTapEnabled,
  loadPenPrefs,
  saveFingerTapEnabled,
  savePenPrefs,
  type PenInputRouter,
  type PenPrefs,
} from '../../../shared/penInput'
import {
  loadInkPresets,
  loadInkSettings,
  saveInkPresets,
  saveInkSettings,
  type InkPresetMemory,
  type InkSettingsMemory,
} from './prefs'
import type { InkPreset, InkSettings, InkShape, InkToolId, PdfInkState } from './types'

/** What the bar may change (features only read `state`). */
export interface InkStateActions {
  choosePreset(index: number): void
  changePreset(index: number, preset: InkPreset): void
  setSetting<K extends keyof InkSettings>(key: K, value: InkSettings[K]): void
  setFingerDraws(on: boolean): void
  setFingerTapUndo(on: boolean): void
  rememberTool(tool: InkToolId): void
}

export interface InkStateHandle {
  readonly state: PdfInkState
  readonly actions: InkStateActions
}

export function useInkState(): InkStateHandle {
  const [presetMemory, setPresetMemory] = useState<InkPresetMemory>(loadInkPresets)
  const [settingsMemory, setSettingsMemory] = useState<InkSettingsMemory>(loadInkSettings)
  const [fingerTapUndo, setFingerTapUndoState] = useState(() => loadFingerTapEnabled())
  const [penPrefs, setPenPrefs] = useState<PenPrefs>(() => loadPenPrefs())
  const [router] = useState<PenInputRouter>(() =>
    createPenInputRouter({
      initial: penPrefs,
      onChange: (next) => {
        savePenPrefs(next)
        setPenPrefs(next)
      },
    }),
  )
  const [shape, setShape] = useState<InkShape | null>(null)
  const [zoomWriting, setZoomWriting] = useState(false)

  const actions = useMemo<InkStateActions>(
    () => ({
      choosePreset: (index) =>
        setPresetMemory((prev) => {
          if (prev.selected === index) return prev
          const next = { ...prev, selected: index }
          saveInkPresets(next)
          return next
        }),
      changePreset: (index, preset) =>
        setPresetMemory((prev) => {
          const next = {
            ...prev,
            presets: prev.presets.map((p, i) => (i === index ? preset : p)),
          }
          saveInkPresets(next)
          return next
        }),
      setSetting: (key, value) =>
        setSettingsMemory((prev) => {
          const next = { ...prev, settings: { ...prev.settings, [key]: value } }
          saveInkSettings(next)
          return next
        }),
      setFingerDraws: (on) => router.setFingerDraws(on),
      setFingerTapUndo: (on) => {
        saveFingerTapEnabled(on)
        setFingerTapUndoState(on)
      },
      rememberTool: (tool) =>
        setSettingsMemory((prev) => {
          if (prev.lastTool === tool) return prev
          const next = { ...prev, lastTool: tool }
          saveInkSettings(next)
          return next
        }),
    }),
    [router],
  )
  const state = useMemo<PdfInkState>(
    () => ({
      presets: presetMemory.presets,
      presetIndex: presetMemory.selected,
      preset: presetMemory.presets[presetMemory.selected]!,
      shape,
      settings: settingsMemory.settings,
      penPrefs,
      fingerTapUndo,
      lastTool: settingsMemory.lastTool,
      zoomWriting,
      router,
      setShape,
      setZoomWriting,
    }),
    [presetMemory, settingsMemory, penPrefs, fingerTapUndo, shape, zoomWriting, router],
  )
  return { state, actions }
}
