import { FOCUSING_COMMON_DRAWINGS, FOCUSING_UNIVER_EDITOR, IContextService } from '@univerjs/core'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { resetStaleEditorContext } from '../src/renderer/context-reset'
import type { UniverRuntime } from '../src/renderer/univer-state'

afterEach(() => vi.unstubAllGlobals())

function contextAfterReset(focused: string | undefined): Map<string, boolean> {
  const values = new Map([
    [FOCUSING_UNIVER_EDITOR, true],
    [FOCUSING_COMMON_DRAWINGS, true],
  ])
  const context = {
    getContextValue: (key: string) => values.get(key) ?? false,
    setContextValue: (key: string, value: boolean) => values.set(key, value),
  }
  const get = (service: unknown): unknown => (service === IContextService ? context : null)
  vi.stubGlobal('document', { activeElement: { dataset: { uComp: focused } } })
  resetStaleEditorContext({
    univer: { __getInjector: () => ({ get }) },
  } as unknown as UniverRuntime)
  return values
}

describe('resetStaleEditorContext', () => {
  it('leaves the keys to the grid while its hidden editor has the focus', () => {
    expect(contextAfterReset('editor').get(FOCUSING_UNIVER_EDITOR)).toBe(true)
  })

  it('takes them away where something else has it, and forgets what was selected', () => {
    const values = contextAfterReset(undefined)
    expect(values.get(FOCUSING_UNIVER_EDITOR)).toBe(false)
    expect(values.get(FOCUSING_COMMON_DRAWINGS)).toBe(false)
  })
})
