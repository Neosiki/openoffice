import { describe, expect, it } from 'vitest'
import { parseWikiHeads } from '../src/main/wiki-heads'
describe('literal trailing hashes in wiki heading suggestions', () => {
  it('retains heading detection in CRLF notes', () => {
    expect(parseWikiHeads('## Topic ###\r\n')).toEqual([
      { kind: 'heading', level: 2, text: 'Topic' },
    ])
  })
  it.each(['C#', 'Issue#123', 'Name###'])('preserves %s as heading text', (text) => {
    expect(parseWikiHeads(`# ${text}`)).toEqual([{ kind: 'heading', level: 1, text }])
  })
  it('removes only a separated closing hash sequence', () => {
    expect(parseWikiHeads('# C# ###')).toEqual([{ kind: 'heading', level: 1, text: 'C#' }])
    expect(parseWikiHeads('# Topic ###')).toEqual([{ kind: 'heading', level: 1, text: 'Topic' }])
  })
})
