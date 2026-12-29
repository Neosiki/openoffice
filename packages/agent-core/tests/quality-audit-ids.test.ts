import { describe, expect, it } from 'vitest'
import { auditSlideContentQuality, auditWhiteboardQuality } from '../src/quality-audit'

const box = { x: 0, y: 0, w: 100, h: 40, text: 'Lorem ipsum' }

describe('the ids of quality findings', () => {
  it('differ between slides with the same problem', () => {
    const findings = auditSlideContentQuality(
      [1, 2, 3].map((slideNumber) => ({
        slideNumber,
        widthPx: 1280,
        heightPx: 720,
        elements: [{ id: 'a', ...box }],
      })),
    )
    expect(findings.map((f) => f.location)).toEqual(['Slide 1', 'Slide 2', 'Slide 3'])
    expect(new Set(findings.map((f) => f.id)).size).toBe(3)
  })

  it('differ between whiteboard pages with the same problem', () => {
    const findings = auditWhiteboardQuality(
      ['p1', 'p2'].map((id) => ({ id, objects: [{ id: 'a', ...box }] })),
    )
    expect(findings).toHaveLength(2)
    expect(new Set(findings.map((f) => f.id)).size).toBe(2)
  })
})
