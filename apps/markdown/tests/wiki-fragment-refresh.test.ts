import { expect, it } from 'vitest'
import { rememberWikiFragment, takeWikiFragment } from '../src/main/wiki-fragment'
function fill() {
  for (let i = 0; i < 34; i++) takeWikiFragment('/' + i)
  for (let i = 0; i < 32; i++) rememberWikiFragment('/' + i, 'old')
}
it('does not evict another note on an update at capacity', () => {
  fill()
  rememberWikiFragment('/5', 'new')
  expect(takeWikiFragment('/0')).toBe('old')
  expect(takeWikiFragment('/5')).toBe('new')
})
it('retains a freshly updated fragment when two new notes arrive', () => {
  fill()
  rememberWikiFragment('/1', 'new')
  rememberWikiFragment('/32', 'later')
  rememberWikiFragment('/33', 'later')
  expect(takeWikiFragment('/1')).toBe('new')
  expect(takeWikiFragment('/2')).toBe('')
})
