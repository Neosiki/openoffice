import { describe, expect, it } from 'vitest'
import { parsePagePreview } from '../src/main/link-preview'

const PAGE = 'https://example.com/a'
const titleOf = (head: string) => parsePagePreview(head, PAGE).title

describe('a link preview of a page with ">" in its tags', () => {
  it('takes the whole title', () => {
    const title = '<title>Site name</title>'
    expect(titleOf(`<meta property="og:title" content="Home > Guides > Start">${title}`)).toBe(
      'Home > Guides > Start',
    )
    expect(titleOf(`<meta content='a -> b' property='og:title' />${title}`)).toBe('a -> b')
  })

  it('still reads unquoted values and tags with a stray quote', () => {
    expect(titleOf('<meta property=og:title content=Plain><p class="x">')).toBe('Plain')
    expect(titleOf(`<meta name=x content="open><meta property=og:title content=Next>`)).toBe('Next')
  })

  it('answers at once for a tag that never ends', () => {
    const began = Date.now()
    titleOf(`<meta ${'a="" '.repeat(50_000)}`)
    expect(Date.now() - began).toBeLessThan(1_000)
  })

  it('finds the picture a link names', () => {
    const link = '<link title="a > b" rel="image_src" href="/p.png">'
    expect(parsePagePreview(link, PAGE).pictureUrl).toBe('https://example.com/p.png')
  })
})
