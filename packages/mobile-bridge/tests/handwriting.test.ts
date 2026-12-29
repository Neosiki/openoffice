import { afterEach, describe, expect, it, vi } from 'vitest'
import { LANGS } from '@genoffice/i18n'
import {
  HANDWRITING_EVENT,
  handwritingBridge,
  HandwritingRefusal,
} from '@genoffice/mobile-bridge/handwriting'
import { cleanInk, textBefore } from '../src/handwriting/ink'
import { ML_KIT_TAGS } from '../src/handwriting/languages'
import type { MobileClient } from '../src/transport'

function bridgeWith(answer: (command: string, args?: Record<string, unknown>) => unknown) {
  const invoke = vi.fn(async (command: string, args?: Record<string, unknown>) =>
    answer(command, args),
  )
  return {
    bridge: handwritingBridge({ transport: { invoke } } as unknown as MobileClient),
    invoke,
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('state', () => {
  it('lists every language of the app for ML Kit, Korean first', async () => {
    const { bridge } = bridgeWith(() => ({
      engine: 'mlkit',
      ready: ['ko'],
      downloading: ['zh-Hani-TW'],
    }))
    const state = await bridge.state()
    expect(state).toMatchObject({ available: true, engine: 'mlkit', usesMlKit: true })
    expect(state.languages[0]).toEqual({
      lang: 'ko',
      tag: 'ko',
      downloaded: true,
      downloading: false,
    })
    expect(state.languages.map(({ lang }) => lang).sort()).toEqual([...LANGS].sort())
    expect(state.languages.filter(({ downloaded }) => downloaded)).toHaveLength(1)
    expect(state.languages.filter(({ downloading }) => downloading)).toMatchObject([
      { lang: 'zh-TW', tag: 'zh-Hani-TW' },
    ])
  })

  it('has a different ML Kit model for each language', () => {
    expect(new Set(Object.values(ML_KIT_TAGS)).size).toBe(LANGS.length)
  })

  it('lists for Vision what this iOS reads, and all of it is there', async () => {
    const ready = ['en-US', 'zh-Hans', 'zh-Hant', 'yue-Hans', 'ko-KR', 'uk-UA', 'ars-SA']
    const { bridge } = bridgeWith(() => ({ engine: 'vision', ready, downloading: [] }))
    const state = await bridge.state()
    expect(state).toMatchObject({ available: true, engine: 'vision', usesMlKit: false })
    expect(state.languages.map(({ lang, tag }) => [lang, tag])).toEqual([
      ['ko', 'ko-KR'],
      ['zh', 'zh-Hans'],
      ['en', 'en-US'],
      ['zh-TW', 'zh-Hant'],
    ])
    expect(state.languages.every(({ downloaded }) => downloaded)).toBe(true)
  })

  it('is not available without an engine', async () => {
    const { bridge } = bridgeWith(() => ({ engine: null, ready: [], downloading: [] }))
    expect(await bridge.state()).toEqual({
      available: false,
      engine: null,
      usesMlKit: false,
      languages: [],
    })
  })
})

describe('models', () => {
  it('asks for a download over any network unless told otherwise', async () => {
    const { bridge, invoke } = bridgeWith(() => null)
    await bridge.download('ko')
    await bridge.download('ko', { wifiOnly: true })
    await bridge.remove('ko')
    expect(invoke.mock.calls).toEqual([
      ['mobile_handwriting_download', { tag: 'ko', wifiOnly: false }],
      ['mobile_handwriting_download', { tag: 'ko', wifiOnly: true }],
      ['mobile_handwriting_remove', { tag: 'ko' }],
    ])
  })

  it.each([
    ['offline', 'offline'],
    ['no-wifi', 'no-wifi'],
    ['space', 'space'],
    ['no-model', 'no-model'],
    ['not-available', 'not-available'],
    [{ code: 'INVALID_ARGUMENT', messageKey: 'x' }, 'failed'],
  ])('says why it failed: %s', async (error, word) => {
    const { bridge } = bridgeWith(() => {
      throw error
    })
    const refused = bridge.download('ko')
    await expect(refused).rejects.toBeInstanceOf(HandwritingRefusal)
    await expect(refused).rejects.toMatchObject({ word })
  })

  it('tells when the state has changed', () => {
    vi.stubGlobal('window', new EventTarget())
    const { bridge } = bridgeWith(() => null)
    const hear = vi.fn()
    const unlisten = bridge.onChange(hear)
    window.dispatchEvent(new Event(HANDWRITING_EVENT))
    unlisten()
    window.dispatchEvent(new Event(HANDWRITING_EVENT))
    expect(hear.mock.calls).toEqual([[]])
  })
})

describe('recognize', () => {
  it('hands over the line and gives back what it may say', async () => {
    const answer = { candidates: [{ text: '안녕' }, { text: '안넝' }] }
    const { bridge, invoke } = bridgeWith(() => answer)
    const line = {
      tag: 'ko',
      strokes: [{ x: [1, 2], y: [3, 4], t: [10.4, 20.6] }],
      area: { width: 300, height: 40 },
      before: '선생님, ',
    }
    await expect(bridge.recognize(line)).resolves.toEqual(answer)
    expect(invoke.mock.calls).toEqual([
      [
        'mobile_handwriting_recognize',
        { ...line, strokes: [{ x: [1, 2], y: [3, 4], t: [10, 21] }] },
      ],
    ])
  })

  it('says that nothing more is known of a bare line', async () => {
    const { bridge, invoke } = bridgeWith(() => ({ candidates: [] }))
    await bridge.recognize({ tag: 'ko', strokes: [{ x: [1], y: [1] }] })
    expect(invoke.mock.calls[0][1]).toEqual({
      tag: 'ko',
      strokes: [{ x: [1], y: [1] }],
      area: null,
      before: '',
    })
  })

  it('does not ask for a line without strokes', async () => {
    const { bridge, invoke } = bridgeWith(() => null)
    await expect(bridge.recognize({ tag: 'ko', strokes: [] })).resolves.toEqual({ candidates: [] })
    const broken = [{ x: [NaN, 1], y: [1] }]
    await expect(bridge.recognize({ tag: 'ko', strokes: broken })).resolves.toEqual({
      candidates: [],
    })
    expect(invoke).not.toHaveBeenCalled()
  })
})

describe('cleanInk', () => {
  const x = [1, 2]
  const y = [1, 2]

  it('keeps times that go on, also when two points share one', () => {
    const strokes = [
      { x, y, t: [100, 108] },
      { x: [3, 4, 5], y: [3, 4, 5], t: [300, 300, 316] },
    ]
    expect(cleanInk(strokes)).toEqual(strokes)
  })

  it.each([
    ['are all the same', [{ x, y, t: [5, 5] }]],
    ['are zero', [{ x, y, t: [0, 0] }]],
    [
      'begin anew with each stroke',
      [
        { x, y, t: [0, 9] },
        { x, y, t: [0, 9] },
      ],
    ],
    ['jump back in a stroke', [{ x, y, t: [9, 0] }]],
    [
      'are missing in one stroke',
      [
        { x, y, t: [1, 2] },
        { x, y },
      ],
    ],
    ['are fewer than the points', [{ x, y, t: [1] }]],
    ['are empty', [{ x, y, t: [] }]],
    ['are broken', [{ x, y, t: [1, NaN] }]],
  ])('leaves out times that %s', (_what, strokes) => {
    expect(cleanInk(strokes)).toEqual(strokes.map(() => ({ x, y })))
  })

  it('leaves out broken points with their times, and strokes without any point', () => {
    expect(
      cleanInk([
        { x: [1, NaN, 3], y: [1, 2, 3], t: [1, NaN, 3] },
        { x: [], y: [] },
        { x: [Infinity], y: [1] },
      ]),
    ).toEqual([{ x: [1, 3], y: [1, 3], t: [1, 3] }])
  })
})

it('takes the last 20 characters of the text before, and none in halves', () => {
  expect(textBefore('가'.repeat(30))).toBe('가'.repeat(20))
  expect(textBefore('가😀'.repeat(15))).toBe('가😀'.repeat(10))
  expect(textBefore('짧다')).toBe('짧다')
})
