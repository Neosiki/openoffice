/** Split output names must stay well-formed Unicode after the length cap. */
import { describe, expect, it } from 'vitest'
import { sanitizeSplitName } from '../src/split-plan'

const hasLoneSurrogate = (text: string): boolean =>
  /[\uD800-\uDFFF]/.test(text.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, ''))

describe('sanitizeSplitName', () => {
  it('does not cut a surrogate pair when a bookmark title hits the length cap', () => {
    const title = `A${'😀'.repeat(40)}`
    const name = sanitizeSplitName(title, 'fallback', 60)
    expect(name.length).toBeLessThanOrEqual(60)
    expect(hasLoneSurrogate(name)).toBe(false)
    expect(name.startsWith('A')).toBe(true)
    expect(name.endsWith('😀')).toBe(true)
  })
})
