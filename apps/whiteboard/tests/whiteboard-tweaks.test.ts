import { describe, expect, it, vi } from 'vitest'
import type { BoardDocument } from '@genoffice/whiteboard-engine'
import { ensureWhiteboardEngineSync } from '@genoffice/whiteboard-engine/node'
import { WhiteboardSession } from '../src/renderer/document/session'
import {
  DEFAULT_WHITEBOARD_TWEAKS,
  applyWhiteboardTweaksToDocument,
  commitWhiteboardTweaks,
  resetWhiteboardTweaks,
} from '../src/renderer/tweaks/whiteboard-tweaks'

describe('Whiteboard No-AI Style Tweaks', () => {
  it('updates background, palette, scale, radius, and stroke while preserving PDF image pages', () => {
    const base = {
      id: 'b1',
      title: 'Board',
      pages: [
        {
          id: 'p1',
          title: 'P1',
          orderKey: 'a0',
          format: 'infinite',
          background: { kind: 'solid', color: '#FFFFFF' },
        },
        {
          id: 'p2',
          title: 'PDF',
          orderKey: 'a1',
          format: 'custom',
          background: { kind: 'image', resourceId: 'r1', width: 800, height: 600 },
        },
      ],
      objects: [
        {
          id: 'o1',
          pageId: 'p1',
          kind: 'shape',
          props: {
            fill: '#FFFFFF',
            stroke: '#000000',
            textColor: '#000000',
            strokeWidth: 2,
            cornerRadius: 8,
            fontSize: 16,
            shape: 'rectangle',
          },
        },
      ],
      resources: {},
    } as unknown as BoardDocument

    const tweaked = applyWhiteboardTweaksToDocument(base, {
      ...DEFAULT_WHITEBOARD_TWEAKS,
      background: 'dot-grid',
      palette: 'forest',
      fontScalePct: 125,
      radius: 'rounded',
      strokeWidth: 3,
    })
    expect(tweaked.pages[0]!.background).toEqual({
      kind: 'grid',
      color: '#FFFFFF',
      pattern: 'dot',
    })
    expect((tweaked.pages[1] as unknown as { background: { kind: string } }).background.kind).toBe(
      'image',
    )
    const obj = tweaked.objects[0]!.props
    expect(obj.stroke).toBe('#1F6F4A')
    expect(obj.strokeWidth).toBe(3)
    expect(obj.cornerRadius).toBe(16)
    expect(obj.fontSize).toBe(20)
    expect(obj.shape).toBe('rounded_rectangle')

    const commitDocument = vi.fn()
    const fakeSession = { commitDocument } as unknown as WhiteboardSession
    commitWhiteboardTweaks(fakeSession, base, DEFAULT_WHITEBOARD_TWEAKS)
    resetWhiteboardTweaks(fakeSession, base)
    expect(commitDocument).toHaveBeenCalledTimes(2)
  })

  it('writes a valid grid background and restyles real object props', () => {
    ensureWhiteboardEngineSync()
    const session = WhiteboardSession.createBlank('Tweaks')
    session.addObject({
      kind: 'shape',
      x: 10,
      y: 10,
      width: 80,
      height: 40,
      shape: 'rectangle',
      fill: '#FFFFFF',
      stroke: '#000000',
    })
    const baseline = session.getDocument()
    const tweaked = applyWhiteboardTweaksToDocument(baseline, {
      ...DEFAULT_WHITEBOARD_TWEAKS,
      background: 'dot-grid',
      palette: 'forest',
      strokeWidth: 4,
    })
    expect(tweaked.pages[0]!.background).toEqual({
      kind: 'grid',
      color: '#FFFFFF',
      pattern: 'dot',
    })
    expect(tweaked.objects[0]!.props.stroke).toBe('#1F6F4A')
    expect(tweaked.objects[0]!.props.fill).toBe('#F1F6F2')
    expect(tweaked.objects[0]!.props.strokeWidth).toBe(4)
    expect(() =>
      commitWhiteboardTweaks(session, baseline, {
        ...DEFAULT_WHITEBOARD_TWEAKS,
        background: 'square-grid',
      }),
    ).not.toThrow()
    expect(session.getDocument().pages[0]!.background).toEqual({
      kind: 'grid',
      color: '#FFFFFF',
      pattern: 'line',
    })
    session.dispose()
  })
})
