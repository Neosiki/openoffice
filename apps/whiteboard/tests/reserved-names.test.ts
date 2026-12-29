import { expect, it } from 'vitest'
import { safeFileNameBase } from '../src/shared/formats'

it('keeps an export name away from the device names Windows reserves', () => {
  for (const reserved of ['CON', 'nul', 'Aux', 'COM1', 'lpt9', 'PRN.board'])
    expect(safeFileNameBase(reserved)).toBe(`_${reserved}`)
  expect(safeFileNameBase('CON board')).toBe('CON board')
})
