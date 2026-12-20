import { describe, expect, it } from 'vitest'
import { SPEECH_LANGUAGES } from '../../../packages/speech/src/models'
import { partOf, sizeText } from '../src/renderer/editors/voice/format'
import { into } from '../src/renderer/editors/voice/speakers/people'
import { VOICE_LANGUAGES } from '../src/renderer/editors/voice/start/languages'
import { barsOf } from '../src/renderer/editors/voice/start/StartScreen'

describe('the small parts of the voice screens', () => {
  it('offers the languages that the model knows', () => {
    expect([...VOICE_LANGUAGES].sort()).toEqual([...SPEECH_LANGUAGES].sort())
  })

  it('never divides by a size that is not known yet', () => {
    expect([partOf(0, 0), partOf(5, 0), partOf(5, 10), partOf(20, 10)]).toEqual([0, 0, 0.5, 1])
  })

  it('puts the right ending to a name that others are merged into', () => {
    const named = ['화자 1', '화자 3', '화자 10', '민서', '이도윤', '서울', 'Kim']
    expect(named.map(into)).toEqual(['로', '으로', '으로', '로', '으로', '로', '(으)로'])
  })

  it('shows sizes as a phone counts them', () => {
    expect([10_100, 386_400_000, 1_240_000_000].map((bytes) => sizeText(bytes, 'ko'))).toEqual([
      '11KB',
      '386MB',
      '1.2GB',
    ])
  })

  it('shows loudness in steps of equal ratio', () => {
    expect([0, 0.0001, 0.01, 0.1, 1, 2].map(barsOf)).toEqual([0, 0, 3, 12, 20, 20])
  })
})
