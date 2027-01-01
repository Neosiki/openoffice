import { describe, expect, it } from 'vitest'
import { canHearBeside, threadsFor, type Computer } from '../src/effort'

const GB = 1024 ** 3
const computer = (rest: Partial<Computer> = {}): Computer => ({
  ...{ parallel: 16, totalBytes: 16 * GB, freeBytes: 8 * GB, platform: 'win32' },
  ...rest,
})

describe('how much of the computer hearing takes', () => {
  it('is half of it, and less while something else must not wait', () => {
    expect(threadsFor(false, computer())).toBe(8)
    expect(threadsFor(false, computer({ parallel: 32 }))).toBe(8)
    expect(threadsFor(true, computer())).toBe(4)
    expect(threadsFor(false, computer({ parallel: 4 }))).toBe(2)
    expect(threadsFor(true, computer({ parallel: 1 }))).toBe(1)
  })

  it('leaves room beside something else, also on a computer of 8 GB', () => {
    expect(canHearBeside(computer())).toBe(true)
    expect(canHearBeside(computer({ totalBytes: 7.8 * GB, freeBytes: 2.5 * GB }))).toBe(true)
    expect(canHearBeside(computer({ totalBytes: 4 * GB }))).toBe(false)
    expect(canHearBeside(computer({ freeBytes: GB }))).toBe(false)
    expect(canHearBeside(computer({ freeBytes: GB, platform: 'darwin' }))).toBe(true)
    expect(canHearBeside(computer({ parallel: 4 }))).toBe(false)
  })
})
