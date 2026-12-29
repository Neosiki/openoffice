import { describe, expect, it } from 'vitest'
import type { ViewTopic } from '@genoffice/xmind-engine'
import { pastedOutline } from '../src/renderer/map/paste-outline'

type Shape = [title: string, ...children: Shape[]]
const shapeOf = (topic: ViewTopic): Shape => [topic.title, ...topic.children.map(shapeOf)]
const pasted = (text: string) => pastedOutline(text).map(shapeOf)

describe('pastedOutline with bullet signs', () => {
  it('leaves the signs out and keeps the levels', () => {
    expect(pasted('•\t준비\n\t○\t장소\n\t○\t일정\n•\t실행')).toEqual([
      ['준비', ['장소'], ['일정']],
      ['실행'],
    ])
    expect(pasted('\uF0B7 하나\n\uF0B7 둘')).toEqual([['하나'], ['둘']])
  })

  it('takes them as topics between numbered lines', () => {
    expect(pasted('1. 준비\n   • 장소\n   • 일정\n2. 실행')).toEqual([
      ['준비', ['장소'], ['일정']],
      ['실행'],
    ])
  })

  it('leaves a sign inside the text', () => {
    expect(pasted('서울·부산\n·대구')).toEqual([['서울·부산'], ['·대구']])
  })
})
