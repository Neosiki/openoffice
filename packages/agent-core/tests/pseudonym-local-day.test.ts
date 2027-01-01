import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { evaluatePrivateField } from '../src/pseudonym/local-calc'
import type { PseudonymVault } from '../src/pseudonym/vault'

// Born on 1 June 1990; the last digits are made up.
const vault = {
  resolve: () => ({ kind: 'rrn', value: '900601-1234567' }),
} as unknown as PseudonymVault
const ageOn = (asOf?: string) =>
  evaluatePrivateField(vault, { op: 'age', tag: 't', ...(asOf ? { asOf } : {}) })

describe('the age of a hidden person', () => {
  const zone = process.env.TZ
  beforeEach(() => {
    process.env.TZ = 'Asia/Seoul'
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    if (zone === undefined) delete process.env.TZ
    else process.env.TZ = zone
  })

  it('goes by the day on this PC, also before nine in Korea', () => {
    vi.setSystemTime(new Date('2026-06-01T08:00:00+09:00'))
    expect(ageOn()).toEqual({ ok: true, value: 36 })
    vi.setSystemTime(new Date('2026-05-31T23:00:00+09:00'))
    expect(ageOn()).toEqual({ ok: true, value: 35 })
  })

  it('takes a written day as that day, however it is written', () => {
    for (const day of ['2026-06-01', '2026/06/01', '2026-06-01T00:30:00'])
      expect(ageOn(day), day).toEqual({ ok: true, value: 36 })
    expect(ageOn('2026-05-31')).toEqual({ ok: true, value: 35 })
    expect(ageOn('2026-13-01').ok).toBe(false)
  })
})
