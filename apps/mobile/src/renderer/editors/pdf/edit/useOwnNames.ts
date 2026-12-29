// What the open file names (studyParts.ts), for the screen: it follows when the packed parts of the
// file have been looked in.
import { useCallback, useSyncExternalStore } from 'react'
import { mayNameMore, namesOwnKey, onNamesKnown } from './studyParts'

type Model = Parameters<typeof onNamesKnown>[0]

function useOfFile(model: Model, ask: () => boolean): boolean {
  const subscribe = useCallback((listener: () => void) => onNamesKnown(model, listener), [model])
  return useSyncExternalStore(subscribe, ask)
}

export const useNamesOwnKey = (model: Model, key: Parameters<typeof namesOwnKey>[1]): boolean =>
  useOfFile(model, () => namesOwnKey(model, key))

/** The file may name more than is known, until its packed parts were looked in. */
export const useMayNameMore = (model: Model): boolean => useOfFile(model, () => mayNameMore(model))
