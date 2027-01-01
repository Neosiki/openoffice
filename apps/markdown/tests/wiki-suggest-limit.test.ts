import { expect, it } from 'vitest'
import { join } from 'node:path'
import { listWikiNotes } from '../src/main/wiki-notes'
it('stops reading siblings when the suggestion list is full', async () => {
  const visited: string[] = []
  const notes = await listWikiNotes(
    'vault',
    {
      isFile: async () => true,
      list: async (dir) => {
        visited.push(dir)
        return dir === 'vault'
          ? { files: [], dirs: ['a', 'b', 'c'] }
          : { files: ['x.md', 'y.md'], dirs: [] }
      },
    },
    3,
  )
  expect(notes.map((note) => note.relPath)).toEqual([
    join('a', 'x.md'),
    join('a', 'y.md'),
    join('b', 'x.md'),
  ])
  expect(visited).toEqual(['vault', join('vault', 'a'), join('vault', 'b')])
})
