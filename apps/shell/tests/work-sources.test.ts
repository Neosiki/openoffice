/** What documents were written from: how it is kept on this PC, compared and told */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { atomicWriteFile } from '../src/main/atomic-write'
import { SourceChanges } from '../src/main/projects/work/source-changes'
import { differenceOf } from '../src/main/projects/work/source-difference'
import { createSourceReader } from '../src/main/projects/work/source-reader'
import { SourceTexts, TEXT_KEPT_CHARS } from '../src/main/projects/work/source-texts'
import { Sources, type SourceReader } from '../src/main/projects/work/sources'

describe('the difference of two readings', () => {
  it('is the lines that went and those that came, whatever the blanks in them', () => {
    expect(differenceOf('a\nb  c\n\nd', 'a\n\nb c\nx\nd\ne')).toBe('+ x\n+ e')
    expect(differenceOf('a\nb\nc', 'a\nB\nc')).toBe('- b\n+ B')
    expect(differenceOf('a', 'a')).toBe('')
  })

  it('never tells a line that went once the file withholds something', () => {
    const told = differenceOf('Call 010-1234\nold', 'Call {{phone}}\nnew')
    expect(told).toContain('+ Call {{phone}}\n+ new')
    expect(told).not.toMatch(/010|old/)
  })

  it('stays short, and says how much it left out', () => {
    const lines = Array.from({ length: 5_000 }, (_, n) => `line ${n}`)
    const told = differenceOf('', lines.join('\n'))
    expect(told.length).toBeLessThan(12_200)
    expect(told).toMatch(/\(\d{4} more lines are different/)
    expect(differenceOf('', 'x'.repeat(5_000)).length).toBeLessThan(700)
  })

  it('takes the end of a text that was cut for no change', () => {
    expect(differenceOf('a\nb\nc is c', 'a\nx\nb\nc is cut\nd', true)).toBe('+ x')
  })
})

const P = 'p1'
let dir: string
let texts: SourceTexts
let sources: Sources
let changes: SourceChanges
let extractor: number
let indexed: Set<string>
let opened: string[]
let timers: (() => void)[]
let refreshed: number
let told: number

const at = (path: string) => join(dir, 'project', path)
let clock = 1_000
const write = (path: string, text: string) => {
  writeFileSync(at(path), text)
  // two writes within a moment are two versions
  utimesSync(at(path), ++clock, clock)
}
const versionOf = (path: string) => {
  const { mtimeMs, size } = statSync(path)
  return { mtimeMs, size }
}
const start = () => {
  const log = (message: string, error?: unknown) => {
    throw new Error(`${message} ${String(error)}`)
  }
  texts = new SourceTexts({ dir: join(dir, 'work'), writeFile: atomicWriteFile, log })
  const reader: SourceReader = {
    extractor,
    textOf: async (path) => {
      opened.push(path)
      return { text: readFileSync(path, 'utf8'), version: versionOf(path) }
    },
    indexed: (path) => (indexed.has(path) ? readFileSync(path, 'utf8') : null),
    refresh: () => void refreshed++,
  }
  const rootOf = (id: string) => (id === P ? join(dir, 'project') : null)
  sources = new Sources({
    ...{ texts, reader, rootOf, log, platform: process.platform },
    isDriveFile: () => false,
    changed: () => void told++,
    after: (_ms, call) => {
      timers.push(call)
      return () => void (timers = timers.filter((one) => one !== call))
    },
  })
  changes = new SourceChanges({
    ...{ sources, texts, reader, rootOf },
    isVisible: async () => true,
  })
}
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'work-sources-'))
  mkdirSync(at(''))
  extractor = 1
  ;[indexed, opened, timers, told, refreshed] = [new Set(), [], [], 0, 0]
  start()
  write('doc.md', 'doc')
  write('a.md', 'one\ntwo')
  indexed.add(at('a.md'))
})
afterEach(async () => {
  await sources.idle()
  rmSync(dir, { recursive: true, force: true })
})

const job = { id: 'j', projectId: P }
const made = async (...read: string[]) => {
  for (const path of read) await sources.read(job, path)
  await sources.landed(job, 'doc.md', { without: [], isNew: false })
}
const look = (files = readdirSync(at('')), own = ['doc.md']) =>
  sources.look(P, {
    made: own,
    files: files.map((relPath) => {
      const { mtimeMs, size } = versionOf(at(relPath))
      return { relPath, path: at(relPath), mtimeMs, sizeBytes: size } as never
    }),
  })
const kept = () => {
  const own = join(dir, 'work', P, 'sources')
  return existsSync(own) ? readdirSync(own).filter((name) => name.endsWith('.gz')) : []
}

describe('sources that are watched', () => {
  it('are compared by the text as the run read it, not by the one when it was done', async () => {
    await sources.read(job, 'a.md')
    write('a.md', 'one\nthree')
    // a later part of the same file
    await sources.read(job, 'a.md')
    await sources.landed(job, 'doc.md', { without: [], isNew: false })
    await look()
    expect(sources.stale(P)).toEqual([{ path: 'doc.md', sources: ['a.md'] }])
    expect((await changes.of(P, 'doc.md'))!.changes[0]!.difference).toBe('- two\n+ three')
    expect(told).toBe(1)
    await look()
    expect(told).toBe(1)
  })

  it('are told by nothing that opens a file', async () => {
    await made('a.md')
    opened = []
    write('a.md', 'one\nthree')
    await look()
    write('a.md', 'one\ntwo\n\n')
    await look()
    expect(sources.stale(P)).toEqual([])
    expect(opened).toEqual([])
  })

  it('wait for the index a few times, and no longer', async () => {
    await made('a.md')
    indexed.clear()
    write('a.md', 'one\nthree')
    await look()
    let looks = 0
    while (timers.length > 0) {
      looks++
      timers.shift()!()
      await sources.idle()
    }
    expect(looks).toBe(6)
    expect(sources.stale(P)).toEqual([])
  })

  it('are looked at as they are now, not as the list of the files was a moment ago', async () => {
    await made('a.md')
    const listed = versionOf(at('a.md'))
    write('a.md', 'one\nthree')
    await sources.look(P, {
      made: ['doc.md'],
      files: ['a.md', 'doc.md'].map((relPath) => {
        const sizeBytes = listed.size
        return { relPath, path: at(relPath), mtimeMs: listed.mtimeMs, sizeBytes } as never
      }),
    })
    expect(sources.stale(P)).toEqual([{ path: 'doc.md', sources: ['a.md'] }])
  })

  it('make the index go over the files when it does not have them as they are', async () => {
    await made('a.md')
    await look()
    expect(refreshed).toBe(0)
    indexed.clear()
    write('a.md', 'one\nthree')
    await look()
    expect(refreshed).toBe(1)
    // it was written once more before the index came to it
    write('a.md', 'one\nfour')
    indexed.add(at('a.md'))
    timers.shift()!()
    await sources.idle()
    expect(sources.stale(P)).toHaveLength(1)
    expect((await changes.of(P, 'doc.md'))!.changes[0]!.difference).toBe('- two\n+ four')
    expect(refreshed).toBe(1)
  })

  it('stay told while the index reads the next version', async () => {
    await made('a.md')
    write('a.md', 'one\nthree')
    await look()
    indexed.clear()
    write('a.md', 'one\nfour')
    await look()
    expect(sources.stale(P)).toHaveLength(1)
  })

  it('count as they are now when another reader of files gives another text', async () => {
    await made('a.md')
    extractor = 2
    start()
    write('a.md', 'one\nthree')
    await look()
    expect(sources.stale(P)).toEqual([])
    write('a.md', 'one\nfour')
    await look()
    expect(sources.stale(P)).toHaveLength(1)
    expect((await changes.of(P, 'doc.md'))!.changes[0]!.difference).toBe('- three\n+ four')
  })

  it('that are gone, or hidden from AIs, are not told', async () => {
    await made('a.md')
    write('a.md', 'one\nthree')
    await look(['doc.md'])
    expect(sources.stale(P)).toEqual([])
  })

  it('stay when the document is changed from others, and are replaced when they were read anew', async () => {
    write('b.md', 'b')
    indexed.add(at('b.md'))
    await made('a.md', 'b.md')
    write('a.md', 'one\nthree')
    write('b.md', 'bb')
    await look()
    expect(sources.stale(P)[0]!.sources).toEqual(['a.md', 'b.md'])
    await made('b.md')
    expect(sources.stale(P)[0]!.sources).toEqual(['a.md'])
    await look()
    expect(sources.stale(P)[0]!.sources).toEqual(['a.md'])
    // the text of before is of no use to anybody
    expect(kept()).toHaveLength(2)
  })

  it('go when their document is gone twice in a row, not when a program just saves it', async () => {
    await made('a.md')
    const others = ['a.md']
    rmSync(at('doc.md'))
    await look(others)
    write('doc.md', 'doc')
    await look()
    rmSync(at('doc.md'))
    await look(others)
    expect(kept()).toHaveLength(1)
    await look(others)
    expect(kept()).toHaveLength(0)
    expect(existsSync(join(dir, 'work', P))).toBe(false)
  })

  it('of a run that begins anew are read anew, those of one that goes on stay', async () => {
    await sources.read(job, 'a.md')
    await sources.begins({ ...job, draft: {} })
    write('a.md', 'one\nthree')
    await sources.read(job, 'a.md')
    await sources.begins(job)
    await sources.read(job, 'a.md')
    await made()
    await look()
    expect(sources.stale(P)).toEqual([])
    // work that was taken off leaves nothing
    await sources.read({ ...job, id: 'k' }, 'doc.md')
    expect(kept()).toHaveLength(2)
    await sources.sweep(P, () => false)
    expect(kept()).toHaveLength(1)
  })

  it('keep the beginning of a long text, and are compared by all of it', async () => {
    const long = `${'line\n'.repeat(TEXT_KEPT_CHARS / 5)}`
    write('a.md', `${long}end`)
    await made('a.md')
    write('a.md', `${long}other end`)
    await look()
    expect(sources.stale(P)).toHaveLength(1)
    const [change] = (await changes.of(P, 'doc.md'))!.changes
    expect(change!.difference).toMatch(/cannot say which lines/)
  })

  it('that somebody broke on the disk are none', async () => {
    await made('a.md')
    writeFileSync(
      join(dir, 'work', P, 'sources', 'index.json'),
      JSON.stringify({ version: 1, documents: [{ path: 'doc.md', sources: [{ path: 7 }] }, 3] }),
    )
    start()
    await look()
    expect(sources.stale(P)).toEqual([])
  })
})

describe('an aligned source', () => {
  it('that the person saved in the same moment is a change', async () => {
    await made('a.md')
    const after = await sources.aligning(P, 'a.md')
    write('a.md', 'ONE\ntwo')
    const followed = after()
    await followed
    write('a.md', 'ONE\nthree')
    await look()
    // whichever came first, what the person wrote is told
    expect(sources.stale(P)).toHaveLength(1)
  })
})

describe('the reader of the texts', () => {
  it('gives the words of a page as the index has them, and nothing for what it cannot read', async () => {
    write('page.html', '<p>one <b>two</b></p><script>x</script>')
    const reader = createSourceReader({ index: () => null, refresh: () => undefined })
    const got = await reader.textOf(at('page.html'))
    expect(got!.text.replace(/\s+/g, ' ').trim()).toBe('one two')
    expect(got!.version).toEqual(versionOf(at('page.html')))
    expect((await reader.textOf(at('a.md')))!.text).toBe('one\ntwo')
    expect(await reader.textOf(at('gone.md'))).toBe(null)
    expect(reader.indexed(at('a.md'), versionOf(at('a.md')))).toBe(null)
  })
})
