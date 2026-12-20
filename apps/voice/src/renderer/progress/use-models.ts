/** Fetching the speech models. It goes on when the dialog is closed; the line above the text shows it. */
import { useCallback, useEffect, useState } from 'react'
import type { SpeechErrorCode } from '@genoffice/speech'
import type { ModelsResult, ModelsState } from '../../shared/ipc'

export interface Models {
  missing: ModelsState['missing']
  /** 0 to 1 while they are being fetched, else null */
  done: number | null
  failure: SpeechErrorCode | null
  /** `true` when nothing is missing any more */
  look(): Promise<boolean>
  get(): Promise<void>
  pick(): Promise<void>
  cancel(): void
}

export function useModels(): Models {
  const [missing, setMissing] = useState<ModelsState['missing']>([])
  const [done, setDone] = useState<number | null>(null)
  const [failure, setFailure] = useState<SpeechErrorCode | null>(null)

  const look = useCallback(async () => {
    const state = await window.voiceApi.models()
    setMissing(state.missing)
    return state.missing.length === 0
  }, [])
  // A page that was drawn anew hears of a download that has been running.
  useEffect(() => window.voiceApi.onModelsProgress(setDone), [])

  const run = async (work: () => Promise<ModelsResult>): Promise<void> => {
    setFailure(null)
    const result = await work().catch((): ModelsResult => ({ ok: false, code: 'storage' }))
    setDone(null)
    if (!result.ok && result.code !== 'canceled') setFailure(result.code)
    await look()
  }
  return {
    missing,
    done,
    failure,
    look,
    get: () => {
      setDone(0)
      return run(() => window.voiceApi.getModels())
    },
    pick: () => run(() => window.voiceApi.pickModel()),
    cancel: () => window.voiceApi.cancelModels(),
  }
}
